import { join } from "node:path";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import * as schema from "./schema.ts";

export * from "./schema.ts";
export * from "./jobs.ts";
export * from "./billing.ts";
export * from "./backups.ts";
export { schema };
export { and, asc, desc, eq, gt, inArray, isNull, lt, ne, or, sql as sqlTag } from "drizzle-orm";

export function env(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

export function connect(url = env("DATABASE_URL"), max = 10) {
  const sql = postgres(url, { max, onnotice: () => {} });
  return { sql, db: drizzle(sql, { schema }) };
}

export type Db = ReturnType<typeof connect>["db"];
export type Sql = ReturnType<typeof connect>["sql"];

/**
 * Applies pending migrations from packages/db/drizzle. Safe to run on every start, and from several
 * processes at once: an advisory lock (held on this single connection) lets one migrate while the rest wait.
 */
export async function runMigrations(url = env("DATABASE_URL")) {
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`select pg_advisory_lock(727001)`;
    await migrate(drizzle(sql), { migrationsFolder: join(import.meta.dirname, "..", "drizzle") });
  } finally {
    await sql`select pg_advisory_unlock(727001)`.catch(() => {});
    await sql.end();
  }
}

/** Queue a job as part of the caller's transaction: it only runs if the transaction commits. */
export async function enqueue(tx: Pick<Db, "insert">, topic: string, payload: Record<string, unknown> = {}) {
  const [row] = await tx.insert(schema.outbox).values({ topic, payload }).returning({ id: schema.outbox.id });
  return row.id;
}
export { seal, unseal } from "./secrets.ts";
