// The ONLY place that decides mock vs real. Going live: set NEXT_PUBLIC_USE_MOCKS=false and
// NEXT_PUBLIC_API_URL, then make sure each endpoint in api/*.ts has its real `http()` call.

export const USE_MOCKS = process.env.NEXT_PUBLIC_USE_MOCKS !== "false";
/**
 * Sign-in and teams run on Clerk whenever a publishable key is set (NEXT_PUBLIC_AUTH=mock forces the mock),
 * even while the rest of the data is still mocked. Without a key (CI, a fresh clone) everything is mock.
 */
export const USE_CLERK = process.env.NEXT_PUBLIC_AUTH !== "mock" && !!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "/api";
/**
 * Our API (apps/api) is live for the endpoints it already serves (dashboard home, notification settings)
 * once sign-in is real and NEXT_PUBLIC_API_URL points at it. Everything else stays mocked until its phase.
 */
export const USE_API = USE_CLERK && /^https?:\/\//.test(process.env.NEXT_PUBLIC_API_URL ?? "");

/** Supplies the Clerk session token for API calls (set by ClerkBridge; null when signed out). */
type TokenGetter = () => Promise<string | null>;
let tokenReady: (fn: TokenGetter) => void = () => {};
const tokenGetter: Promise<TokenGetter> = USE_CLERK && typeof window !== "undefined"
  ? new Promise((resolve) => {
      tokenReady = resolve;
      setTimeout(() => resolve(async () => null), 15_000); // Clerk never loaded: call without a token (API answers 401)
    })
  : Promise.resolve(async () => null);
export function setTokenGetter(fn: TokenGetter) {
  tokenReady(fn);
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
  }
}

// ---- real ----------------------------------------------------------------

export async function http<T>(path: string, init?: RequestInit): Promise<T> {
  const token = await (await tokenGetter)();
  let res: Response;
  try {
    res = await fetch(API_URL + path, {
      ...init,
      headers: { ...(init?.body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init?.headers },
    });
  } catch {
    throw new ApiError("Could not reach the server.", 503);
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(body?.error ?? `Request failed (${res.status})`, res.status);
  }
  return (await res.json()) as T;
}

// ---- mock ----------------------------------------------------------------

/** Dev-only switch for checking UI states without touching code (see components/dev/mock-panel). */
export type MockScenario = "normal" | "empty" | "error" | "slow";
export const MOCK_SCENARIOS: MockScenario[] = ["normal", "empty", "error", "slow"];
const SCENARIO_KEY = "mock-scenario";

export function getMockScenario(): MockScenario {
  if (typeof window === "undefined") return "normal";
  const s = localStorage.getItem(SCENARIO_KEY) as MockScenario | null;
  return s && MOCK_SCENARIOS.includes(s) ? s : "normal";
}

export function setMockScenario(s: MockScenario) {
  localStorage.setItem(SCENARIO_KEY, s);
}

/** Dev-only: pretend the last charge failed ("past_due") or retries ran out ("suspended"). */
export type MockBilling = "ok" | "past_due" | "suspended";
export const MOCK_BILLING: MockBilling[] = ["ok", "past_due", "suspended"];
const BILLING_KEY = "mock-billing";

export function getMockBilling(): MockBilling {
  if (typeof window === "undefined") return "ok";
  const s = localStorage.getItem(BILLING_KEY) as MockBilling | null;
  return s && MOCK_BILLING.includes(s) ? s : "ok";
}

export function setMockBilling(s: MockBilling) {
  localStorage.setItem(BILLING_KEY, s);
}

/**
 * Resolve fake data like a network call: 300-600 ms (2.5 s when "slow"), throws when "error".
 * `produce` gets the scenario and the request time, so mocks never call Date.now() themselves.
 */
export async function mock<T>(produce: (ctx: { scenario: MockScenario; now: number }) => T): Promise<T> {
  const scenario = getMockScenario();
  await new Promise((r) => setTimeout(r, scenario === "slow" ? 2500 : 300 + Math.random() * 300));
  if (scenario === "error") throw new ApiError("Could not reach the server.", 503);
  return structuredClone(produce({ scenario, now: Date.now() }));
}
