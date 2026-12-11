import { startWorker } from "./worker.ts";

const w = await startWorker();
for (const sig of ["SIGTERM", "SIGINT"] as const) {
  process.once(sig, async () => {
    console.log(`[worker] ${sig}, stopping`);
    await w.stop();
    process.exit(0);
  });
}
