// Console and admin endpoints that are real today. The catalog and pricing ones are in catalog.ts. Instances, usage, billing and activity are empty
// until provisioning (Phase 3-4) and Stripe (Phase 6) fill them; the shapes already match @vps/types.
import type { FastifyInstance } from "fastify";
import { eq, notificationPrefs, sqlTag, type Db } from "@vps/db";
import type { ActivityEvent, AppNotification, NotificationKey, NotificationPrefs, UsagePoint, UsageSummary } from "@vps/types";
import { authenticate, requireTeamAdmin, type AuthOptions } from "./auth.ts";
import { appRoutes } from "./apps.ts";
import { catalogRoutes } from "./catalog.ts";
import { envRoutes } from "./env.ts";
import { backupRoutes } from "./backups.ts";
import { observeRoutes } from "./observe.ts";
import { ordersRoutes } from "./orders.ts";
import { salesRoutes } from "./sales.ts";
import { serverRoutes } from "./servers.ts";

const HOUR = 3_600_000;
export const NOTIFICATION_DEFAULTS: NotificationPrefs = { instanceDown: true, updateAvailable: true, backupFailed: true, billing: true, product: false };
const KEYS = Object.keys(NOTIFICATION_DEFAULTS) as NotificationKey[];

/** 13 flat points over a day, oldest first (`daysBack` = 1 for the comparison line). */
function flatDay(now: number, daysBack: number): UsagePoint[] {
  const start = now - 24 * HOUR - daysBack * 24 * HOUR;
  return Array.from({ length: 13 }, (_, i) => ({ at: new Date(start + i * 2 * HOUR).toISOString(), cpu: 0, memory: 0 }));
}

export function consoleRoutes(app: FastifyInstance, db: Db, auth: AuthOptions) {
  app.register(async (api) => {
    api.decorateRequest("caller");
    api.addHook("preHandler", authenticate(db, auth));

    catalogRoutes(api, db, process.env.BASE_DOMAIN ?? "yourbrand.com");
    appRoutes(api, db);

    const baseDomain = process.env.BASE_DOMAIN ?? "yourbrand.com";
    salesRoutes(api, db);
    serverRoutes(api, db);
    ordersRoutes(api, db, baseDomain);
    observeRoutes(api, db);
    backupRoutes(api, db);
    envRoutes(api, db, baseDomain);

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
