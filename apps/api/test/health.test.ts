// Integration test: needs Postgres and Redis (docker compose up -d, or CI services).
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildServer } from "../src/server.ts";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://vps:vps@localhost:55432/vps";
const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:56379";

test("/health reports db and queue", async () => {
  const app = buildServer({ databaseUrl: DATABASE_URL, redisUrl: REDIS_URL, logger: false });
  const res = await app.inject({ method: "GET", url: "/health" });
  await app.close();
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.db, "ok");
  assert.equal(body.queue, "ok");
});

test("/health is 503 when Postgres is unreachable", async () => {
  const app = buildServer({ databaseUrl: "postgres://x:x@127.0.0.1:1/x", redisUrl: REDIS_URL, logger: false });
  const res = await app.inject({ method: "GET", url: "/health" });
  await app.close();
  assert.equal(res.statusCode, 503);
  assert.equal(res.json().db, "down");
});
