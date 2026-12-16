import { connect, runMigrations } from "@vps/db";
import { seedApps } from "./apps.ts";
import { seedDatabase } from "./catalog.ts";
import { buildServer } from "./server.ts";

if (process.env.SKIP_MIGRATIONS !== "1") {
  await runMigrations();
  console.log("[api] migrations applied");
}
const setup = connect(undefined, 1);
await seedDatabase(setup.db);
await seedApps(setup.db);
await setup.sql.end();
const app = buildServer();
await app.listen({ port: Number(process.env.PORT ?? 4000), host: "0.0.0.0" });
for (const sig of ["SIGTERM", "SIGINT"] as const) {
  process.once(sig, async () => {
    await app.close();
    process.exit(0);
  });
}
