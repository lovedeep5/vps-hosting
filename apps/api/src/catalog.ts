// Plans, locations, server offers and prices: stored in Postgres, edited by staff, read by the order form.
// The rules (profit, which server we buy, sold out) live in @vps/types/pricing, shared with the web.
import type { FastifyInstance } from "fastify";
import { and, asc, catalogApps, desc, eq, locations, offers, plans, priceHistory, settings, sqlTag, tierPlans, users, type Db } from "@vps/db";
import { orderOptions, PERIODS } from "@vps/types/pricing";
import { seedCatalog } from "@vps/types/seed";
import type { OrderOptions, PricingConfig } from "@vps/types";
import { requireStaff } from "./auth.ts";
import { paymentDriver } from "./payments.ts";

const FEES_KEY = "fees";

/** The apps customers can order, as the web mock catalog has them. n8n and Plausible wait for licence approval. */
const STARTING_APPS = [
  { id: "ghost", name: "Ghost", version: "6.0", minSize: "1gb", enabled: true },
  { id: "uptime-kuma", name: "Uptime Kuma", version: "1.23.13", minSize: "1gb", enabled: true },
  { id: "umami", name: "Umami", version: "2.13", minSize: "1gb", enabled: true },
  { id: "gitea", name: "Gitea", version: "1.22", minSize: "1gb", enabled: true },
  { id: "vaultwarden", name: "Vaultwarden", version: "1.32", minSize: "1gb", enabled: true },
  { id: "nextcloud", name: "Nextcloud", version: "30.0", minSize: "4gb", enabled: true },
  { id: "listmonk", name: "Listmonk", version: "4.1", minSize: "1gb", enabled: true },
  { id: "metabase", name: "Metabase", version: "0.51", minSize: "4gb", enabled: false },
  { id: "plausible", name: "Plausible", version: "2.1", minSize: "1gb", enabled: false },
  { id: "n8n", name: "n8n", version: "1.70", minSize: "2gb", enabled: false },
];

/** Adds any starting app that is missing; never changes one that exists (admin may have switched it). */
export async function seedApps(db: Db) {
  await db.insert(catalogApps).values(STARTING_APPS).onConflictDoNothing();
}

/** Writes the starting catalog into an empty database. Never touches a catalog that already exists. */
export async function seedDatabase(db: Db) {
  await db.transaction(async (tx) => {
    // several processes may start at once: one seeds, the others wait and then see the rows
    await tx.execute(sqlTag`select pg_advisory_xact_lock(727002)`);
    if ((await tx.select({ size: tierPlans.size }).from(tierPlans).limit(1)).length) return;
    const c = seedCatalog();
    await tx.insert(plans).values(c.sizes.map(({ id, ...s }) => ({ size: id, ...s })));
    await tx.insert(locations).values(c.regions.map((r, sort) => ({ ...r, sort })));
    await tx.insert(tierPlans).values(
      c.plans.map((p) => ({ tier: p.tier, size: p.size, onSale: p.onSale, minProfit: p.minProfit, price1: p.prices[1], price3: p.prices[3], price6: p.prices[6], price12: p.prices[12] })),
    );
    await tx.insert(offers).values(c.offers);
    await tx.insert(settings).values({ key: FEES_KEY, value: { ...c.fees } }).onConflictDoNothing();
  });
}

export async function loadPricing(db: Db): Promise<PricingConfig> {
  const [sizeRows, regionRows, planRows, offerRows, feeRows, historyRows] = await Promise.all([
    db.select().from(plans).orderBy(asc(plans.memoryGb)),
    db.select().from(locations).orderBy(asc(locations.sort)),
    db.select().from(tierPlans),
    db.select().from(offers).orderBy(asc(offers.id)),
    db.select().from(settings).where(eq(settings.key, FEES_KEY)),
    db
      .select({ h: priceHistory, name: users.name, email: users.email })
      .from(priceHistory)
      .leftJoin(users, eq(users.id, priceHistory.byUserId))
      .orderBy(desc(priceHistory.id))
      .limit(50),
  ]);
  const order = sizeRows.map((s) => s.size);
  const fees = feeRows[0]?.value;
  return {
    currency: "USD",
    fees: { percent: fees?.percent ?? 5, fixed: fees?.fixed ?? 30, storage: fees?.storage ?? 30 },
    sizes: sizeRows.map(({ size, ...s }) => ({ id: size as PricingConfig["sizes"][number]["id"], ...s })),
    regions: regionRows.map((r) => ({ code: r.code, name: r.name, city: r.city ?? undefined })),
    plans: planRows
      .sort((a, b) => b.tier.localeCompare(a.tier) || order.indexOf(a.size) - order.indexOf(b.size)) // standard first
      .map((p) => ({
        tier: p.tier,
        size: p.size as PricingConfig["plans"][number]["size"],
        onSale: p.onSale,
        minProfit: p.minProfit,
        prices: { 1: p.price1, 3: p.price3, 6: p.price6, 12: p.price12 },
      })),
    offers: offerRows.map((o) => ({
      id: o.id,
      tier: o.tier,
      size: o.size as PricingConfig["offers"][number]["size"],
      region: o.region,
      provider: o.provider,
      sku: o.sku,
      cpu: o.cpu,
      memoryGb: o.memoryGb,
      diskGb: o.diskGb,
      arch: o.arch,
      cost: o.cost,
      priority: o.priority,
      enabled: o.enabled,
      inStock: o.inStock,
    })),
    history: historyRows.map(({ h, name, email }) => ({
      id: String(h.id),
      at: h.at.toISOString(),
      by: name || email || h.byUserId,
      tier: h.tier,
      size: h.size as PricingConfig["plans"][number]["size"],
      months: h.months as 1 | 3 | 6 | 12,
      from: h.from,
      to: h.to,
    })),
  };
}

const int = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;

/** What an admin save must satisfy; returns the first problem. Low profit is only a warning in the UI, not an error. */
function problem(body: PricingConfig | undefined, current: PricingConfig): string | null {
  if (!body?.fees || !Array.isArray(body.plans) || !Array.isArray(body.offers)) return "Nothing to save.";
  const { percent, fixed, storage } = body.fees;
  if (typeof percent !== "number" || !(percent >= 0 && percent <= 20)) return "The payment fee must be 0 to 20%.";
  if (!int(fixed, 0, 1000) || !int(storage, 0, 10_000)) return "Fees must be whole amounts that are not negative.";
  for (const p of body.plans) {
    if (!current.plans.some((x) => x.tier === p?.tier && x.size === p.size)) return "Unknown plan.";
    if (typeof p.onSale !== "boolean" || !int(p.minProfit, 0, 1_000_000)) return `Check the ${p.tier} ${p.size} plan settings.`;
    if (PERIODS.some((m) => !int(p.prices?.[m], 100, 10_000_000))) return `Every price of the ${p.tier} ${p.size} plan must be at least 1.`;
  }
  for (const o of body.offers) {
    if (!current.offers.some((x) => x.id === o?.id)) return "Unknown server option.";
    if (typeof o.enabled !== "boolean" || typeof o.inStock !== "boolean" || !int(o.cost, 0, 10_000_000)) return `Check the server option ${o.id}.`;
  }
  const onSale = current.plans.filter((x) => (body.plans.find((p) => p.tier === x.tier && p.size === x.size) ?? x).onSale);
  return onSale.length ? null : "Keep at least one plan on sale.";
}

/** Register inside the authenticated scope. */
export function catalogRoutes(api: FastifyInstance, db: Db, baseDomain: string) {
  api.get("/order/options", async (): Promise<OrderOptions> => ({ ...orderOptions(await loadPricing(db), baseDomain), testPayments: paymentDriver().name === "fake" }));

  api.get("/admin/pricing", { preHandler: requireStaff }, async (): Promise<PricingConfig> => loadPricing(db));

  api.put<{ Body: PricingConfig }>("/admin/pricing", { preHandler: requireStaff }, async (req, reply) => {
    const current = await loadPricing(db);
    const error = problem(req.body, current);
    if (error) return reply.code(400).send({ error });
    const body = req.body;

    await db.transaction(async (tx) => {
      await tx
        .insert(settings)
        .values({ key: FEES_KEY, value: { ...body.fees } })
        .onConflictDoUpdate({ target: settings.key, set: { value: { percent: body.fees.percent, fixed: body.fees.fixed, storage: body.fees.storage } } });

      for (const p of body.plans) {
        const was = current.plans.find((x) => x.tier === p.tier && x.size === p.size)!;
        await tx
          .update(tierPlans)
          .set({ onSale: p.onSale, minProfit: p.minProfit, price1: p.prices[1], price3: p.prices[3], price6: p.prices[6], price12: p.prices[12] })
          .where(and(eq(tierPlans.tier, p.tier), eq(tierPlans.size, p.size)));
        for (const months of PERIODS)
          if (was.prices[months] !== p.prices[months])
            await tx.insert(priceHistory).values({ byUserId: req.caller.userId, tier: p.tier, size: p.size, months, from: was.prices[months], to: p.prices[months] });
      }

      for (const o of body.offers) {
        const was = current.offers.find((x) => x.id === o.id)!;
        if (was.cost === o.cost && was.enabled === o.enabled && was.inStock === o.inStock) continue;
        await tx.update(offers).set({ cost: o.cost, enabled: o.enabled, inStock: o.inStock, updatedAt: sqlTag`now()` }).where(eq(offers.id, o.id));
      }
    });
    return loadPricing(db);
  });
}
