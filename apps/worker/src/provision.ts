// Simulated server provider (until Phase 3): walks a paid order through its setup steps with delays, writing the
// same instance and job records a real provider will. Safe to run twice: finished steps are skipped, a step left
// "running" by a crashed run is redone, and a finished job is left alone.
import { and, eq, instanceJobs, instances, type Db } from "@vps/db";

/** Seconds each step takes (the first, "Payment confirmed", is already done when the order is placed). About a minute in all. */
const STEP_SECONDS = [0, 10, 12, 14, 9, 6];
/** The step at which the app is being installed: status "deploying" from here. */
const DEPLOY_FROM = 3;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** FAKE_STEP_SCALE=0.01 makes tests fast; 1 is about a minute. */
const scale = () => Number(process.env.FAKE_STEP_SCALE ?? "1");

export async function provisionFake(db: Db, instanceId: string) {
  const [job] = await db.select().from(instanceJobs).where(and(eq(instanceJobs.instanceId, instanceId), eq(instanceJobs.kind, "provision")));
  if (!job || job.status === "done") return { skipped: true };
  const [inst] = await db.select().from(instances).where(eq(instances.id, instanceId));
  if (!inst || inst.deletedAt) return { skipped: true };

  const steps: typeof job.steps = job.steps.map((s) => ({ ...s, state: s.state === "running" ? ("pending" as const) : s.state }));
  const save = (status: "running" | "done" | "failed" = "running") =>
    db
      .update(instanceJobs)
      .set({ steps, status, finishedAt: status === "running" ? null : new Date() })
      .where(eq(instanceJobs.id, job.id));

  for (let n = 0; n < steps.length; n++) {
    if (steps[n].state === "done") continue;
    steps[n].state = "running";
    await save();
    await db.update(instances).set({ status: n >= DEPLOY_FROM ? "deploying" : "provisioning" }).where(eq(instances.id, instanceId));
    await sleep((STEP_SECONDS[n] ?? 5) * 1000 * scale());
    steps[n].state = "done";
    await save();
  }

  const last = Number.parseInt(instanceId.replace(/\D/g, "").slice(-3) || "0", 10);
  await db.update(instances).set({ status: "running", health: "healthy", ipv4: `203.0.113.${(last % 200) + 20}` }).where(eq(instances.id, instanceId));
  await save("done");
  return { running: true };
}
