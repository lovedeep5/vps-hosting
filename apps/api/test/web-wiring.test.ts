// The web app picks mock or real data for each call. A call that has a real route on the API must not be left on the
// mock whenever the real API is configured (USE_MOCKS is true on the preview, MOCK_LIVE is not): that is how Overview,
// Logs and the Stop, Start and Restart buttons ended up showing fake data next to real servers. Needs Postgres.
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { buildServer } from "../src/server.ts";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://vps:vps@localhost:55432/vps";
const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:56379";
const { publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const app = buildServer({ databaseUrl: DATABASE_URL, redisUrl: REDIS_URL, logger: false, webOrigins: ["http://localhost:3000"], auth: { jwtKey: publicKey.export({ type: "spki", format: "pem" }).toString(), authorizedParties: ["http://localhost:3000"] } });
after(() => app.close());

/** Calls that are fine on USE_MOCKS because an earlier branch already handled the real API. */
const HANDLED_BEFORE = new Set(["PUT /me/notifications"]);

const shape = (path: string) => path.replace(/\$\{[^}]*\}/g, ":p").replace(/:[a-zA-Z]+/g, ":p").replace(/\?.*$/, "");

test("no call with a real API route is switched by USE_MOCKS alone", async () => {
  const routes = new Set<string>();
  app.addHook("onRoute", (r) => {
    for (const m of [r.method].flat()) routes.add(`${m} ${shape(r.url)}`);
  });
  await app.ready();
  assert.ok(routes.size > 40, `expected the API's routes, found ${routes.size}`);

  const source = readFileSync(new URL("../../web/src/api/index.ts", import.meta.url), "utf8");
  const wrong: string[] = [];
  // `USE_MOCKS ? mock(...) : http(path ...)`: look at the http call that belongs to this switch
  for (const m of source.matchAll(/(?<![!\w])USE_MOCKS\s*\?/g)) {
    const rest = source.slice(m.index!, m.index! + 600);
    const call = rest.match(/:\s*http(?:<[^>]*>)?\(\s*([`"])(.*?)\1\s*(?:,\s*\{([^}]*)\})?/s);
    if (!call) continue;
    const method = call[3]?.match(/method:\s*"(\w+)"/)?.[1] ?? "GET";
    const key = `${method} ${shape(call[2])}`;
    if (routes.has(key) && !HANDLED_BEFORE.has(key)) wrong.push(`${key} (line ${source.slice(0, m.index).split("\n").length})`);
  }
  assert.deepEqual(wrong, [], "these calls stay on the mock even though the API serves them: use MOCK_LIVE");
});
