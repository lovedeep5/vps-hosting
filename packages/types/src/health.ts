// API /health response.
export type ServiceState = "ok" | "down";

export interface HealthStatus {
  status: ServiceState;
  db: ServiceState;
  queue: ServiceState;
  /** From the worker heartbeat; never fails the check on its own. */
  worker: "ok" | "stale" | "unknown";
}
