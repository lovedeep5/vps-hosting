// What an instance's server should be running, worked out from its template and its details. Passwords and keys are
// generated on first use. Both they and the finished file are stored sealed.
import { createHash, randomBytes } from "node:crypto";
import { eq, instances, seal, unseal, type Db } from "@vps/db";
import { deployment, secretNames } from "@vps/templates";

type Instance = typeof instances.$inferSelect;

export async function desiredFor(db: Db, inst: Instance, template: string, host: string, key: string | undefined) {
  const secrets: Record<string, string> = inst.secrets ? JSON.parse(unseal(inst.secrets, key)) : {};
  const missing = secretNames(template).filter((n) => !secrets[n]);
  if (missing.length) {
    for (const n of missing) secrets[n] = randomBytes(24).toString("base64url");
    // saved before any server hears of it: a lost key would lock the app out of its own data
    await db.update(instances).set({ secrets: seal(JSON.stringify(secrets), key) }).where(eq(instances.id, inst.id));
  }
  const compose = deployment(template, { host, timeZone: inst.timeZone, secrets, env: inst.env });
  const stopped = inst.power === "off";
  // anything that changes what the server should do changes the revision
  const revision = createHash("sha256").update(`${compose}|${stopped}|${inst.restartCount}`).digest("hex").slice(0, 16);
  return { revision, compose: seal(compose, key), stopped, restart: inst.restartCount };
}

/** A finished Compose file as the agent is told it: sealed, with its revision. For servers with no instance (tests). */
export async function desiredSealed(compose: string, key: string | undefined) {
  const revision = createHash("sha256").update(`${compose}|false|0`).digest("hex").slice(0, 16);
  return { revision, compose: seal(compose, key), stopped: false, restart: 0 };
}
