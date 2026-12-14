// Console and admin endpoints that are real today. The catalog and pricing ones are in catalog.ts. Instances, usage, billing and activity are empty
// until provisioning (Phase 3-4) and Stripe (Phase 6) fill them; the shapes already match @vps/types.
import type { FastifyInstance } from "fastify";
import { eq, notificationPrefs, sqlTag, type Db } from "@vps/db";
import type { ActivityEvent, AppNotification, BillingDetails, BillingSummary, Instance, NotificationKey, NotificationPrefs, UsagePoint, UsageSummary } from "@vps/types";
import { authenticate, requireTeamAdmin, type AuthOptions } from "./auth.ts";
import { catalogRoutes } from "./catalog.ts";

const HOUR = 3_600_000;
export const NOTIFICATION_DEFAULTS: NotificationPrefs = { instanceDown: true, updateAvailable: true, backupFailed: true, billing: true, product: false };
const KEYS = Object.keys(NOTIFICATION_DEFAULTS) as NotificationKey[];

/** 13 flat points over a day, oldest first (`daysBack` = 1 for the comparison line). */
function flatDay(now: number, daysBack: number): UsagePoint[] {
  const start = now - 24 * HOUR - daysBack * 24 * HOUR;
  return Array.from({ length: 13 }, (_, i) => ({ at: new Date(start + i * 2 * HOUR).toISOString(), cpu: 0, memory: 0 }));
}

/** First day of next month, UTC, as an ISO date. */
const nextFirst = (now: number) => {
  const d = new Date(now);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
};

export function consoleRoutes(app: FastifyInstance, db: Db, auth: AuthOptions) {
  app.register(async (api) => {
    api.decorateRequest("caller");
    api.addHook("preHandler", authenticate(db, auth));

    catalogRoutes(api, db, process.env.BASE_DOMAIN ?? "yourbrand.com");

    api.get("/instances", async (): Promise<Instance[]> => []);

    api.get("/usage/summary", async (): Promise<UsageSummary> => {
      const now = Date.now();
      return {
        today: flatDay(now, 0),
        yesterday: flatDay(now, 1),
        storage: [],
        storageTotalGb: 0,
        uptime30d: 100,
        downtimeMinutes30d: 0,
        backupsKept: 0,
        backupRetentionDays: 21,
      };
    });

    // The total is shown on everyone's dashboard; the full billing page is for team admins.
    api.get("/billing/summary", async (): Promise<BillingSummary> => ({ currency: "USD", monthlyTotal: 0, nextInvoiceAt: nextFirst(Date.now()) }));
    api.get("/billing", { preHandler: requireTeamAdmin }, async (): Promise<BillingDetails> => ({
      state: "ok",
      currency: "USD",
      paymentMethod: null,
      lines: [],
      invoices: [],
    }));

    api.get("/activity", async (): Promise<ActivityEvent[]> => []);
    api.get("/notifications", async (): Promise<AppNotification[]> => []);
    api.post("/notifications/read", async (): Promise<AppNotification[]> => []);

    api.get("/me/notifications", async (req): Promise<NotificationPrefs> => {
      const [row] = await db.select().from(notificationPrefs).where(eq(notificationPrefs.userId, req.caller.userId));
      return { ...NOTIFICATION_DEFAULTS, ...(row?.prefs ?? {}) };
    });

    api.put<{ Body: Partial<NotificationPrefs> }>("/me/notifications", async (req, reply) => {
      const body = req.body;
      if (!body || typeof body !== "object" || Object.entries(body).some(([k, v]) => !KEYS.includes(k as NotificationKey) || typeof v !== "boolean")) {
        return reply.code(400).send({ error: "Unknown setting." });
      }
      const prefs: NotificationPrefs = { ...NOTIFICATION_DEFAULTS };
      const [row] = await db.select().from(notificationPrefs).where(eq(notificationPrefs.userId, req.caller.userId));
      Object.assign(prefs, row?.prefs ?? {}, body);
      await db
        .insert(notificationPrefs)
        .values({ userId: req.caller.userId, prefs })
        .onConflictDoUpdate({ target: notificationPrefs.userId, set: { prefs, updatedAt: sqlTag`now()` } });
      return prefs;
    });
  });
}
