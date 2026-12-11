/** Queue names and keys shared by the API and the worker. */
export const JOB_QUEUE = "jobs";
export const DEAD_LETTER_QUEUE = "dead-letter";
export const WORKER_HEARTBEAT_KEY = "worker:heartbeat";
/** Default retry policy: 3 attempts, 1s then 2s backoff. */
export const JOB_ATTEMPTS = 3;
export const JOB_BACKOFF_MS = 1000;
