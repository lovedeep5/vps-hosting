// API contract shared by the web app (apps/web) and the API (apps/api): what the API sends and receives.
// Types only. The price rules (./pricing) and the starting catalog (./seed) are the one runtime exception. Database tables live in @vps/db; the API maps between the two.
export type * from "./instances.ts";
export type * from "./overview.ts";
export type * from "./catalog.ts";
export type * from "./billing.ts";
export type * from "./orders.ts";
export type * from "./account.ts";
export type * from "./admin.ts";
export type * from "./health.ts";
export type * from "./templates.ts";
