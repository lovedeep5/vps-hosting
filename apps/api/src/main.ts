import { runMigrations } from "@vps/db";
import { buildServer } from "./server.ts";

if (process.env.SKIP_MIGRATIONS !== "1") {
  await runMigrations();
  console.log("[api] migrations applied");
}
const app = buildServer();
await app.listen({ port: Number(process.env.PORT ?? 4000), host: "0.0.0.0" });
for (const sig of ["SIGTERM", "SIGINT"] as const) {
  process.once(sig, async () => {
    await app.close();
    process.exit(0);
  });
}
