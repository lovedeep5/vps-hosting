# Managed Docker app hosting platform

Self-serve marketplace: user picks an app + server size, pays, we provision a dedicated VPS and give a dashboard (updates, backups, env vars, domains, logs). Status: Phase U, building every screen on mock data; real functionality only after all UI is signed off. Full plan, decisions and build order: `PLAN.md` (read it before scoping or speccing any step).

## How we work
- One small step at a time. Short spec first (screens, states, API, DB, "done when"), get sign-off, then build, then sign-off again. Never start the next step unasked.
- Exception, Phase U (UI on mocks): the owner approved working through U.2-U.9 in order without per-step sign-off. Finish a step, verify, tick it in PLAN.md, commit and push, then continue. Stop only for real product decisions. Backend phases still need a go-ahead.
- Show, don't describe: after UI changes, verify with a headless screenshot (see design-system rule) and say what was and wasn't checked.
- Keep replies short and plain. The owner is the only reviewer.

## Hard rules (product)
- One VPS per user instance, no exceptions. Any app is added via a template (data, not code); no app is special-cased in platform code.
- An app can only be enabled when its license allows commercial hosting. **n8n is pending** (needs written approval from n8n); launch without it otherwise.
- Dokploy deploys our control plane only, never customer servers.
- Web data flow: `mocks/` > `api/` (typed promise per endpoint; mock vs real switched in one place) > Zustand stores (data + loading/error) > components. Types come from `@vps/types` (`packages/types`), shared with the API. Components read stores only, never mocks or fetch. Going live must only touch `api/`.
- Stack: Next.js + Tailwind + shadcn/ui + Motion + Zustand, TypeScript modular-monolith API, Postgres + Redis/BullMQ with outbox, Go agent on each VPS, Stripe, Clerk. Repo: https://github.com/lovedeep5/vps-hosting.git

## Hard rules (UI)
- **Maps must show India's official boundary** (all of J&K incl. PoK and Gilgit-Baltistan, Ladakh incl. Aksai Chin, Arunachal Pradesh). Never use a default world map. See `.claude/rules/globe.md`.
- **Everything works offline**: no CDN or Google Fonts at runtime; third-party assets live in `vendor/`. One approved exception: sign-in (Clerk loads from its own servers).
- No "AI slop": no rounded cards, soft gradients, emoji, generic hero copy or template look. Style follows motion.dev (rules in `.claude/rules/`).
- Every screen supports dark and light themes.

## Files
- `apps/web/`: the Next.js app (pnpm + Turborepo monorepo; `pnpm dev` / `build` / `lint` / `typecheck` from the root or the app). Next 16 has breaking changes: read `apps/web/AGENTS.md` and the docs in `node_modules/next/dist/docs/` before using a Next API.
  - `src/mocks` (only api/ imports it), `src/api` (mock vs real in `client.ts`), `src/stores` (Zustand, `createResource`), `src/components/{ui,shell,console,admin,auth,dashboard,apps,globe,motion,dev}`.
  - The customer console lives at `/dashboard` (`app/dashboard`, shell and pages in `components/console`). `/` and `/apps` (top-nav layout in `app/(console)`) are kept as marketing-site drafts; build new screens in the console. The staff admin area lives at `/admin` (`app/admin`, pages in `components/admin`, same shell with `area="admin"`). Auth screens live in `app/(auth)` (`/login`, `/signup`, `/forgot-password`).
  - Mock data: `mocks/db.ts` (in-memory DB with time-based jobs, reset on reload), `mocks/account.ts` (auth + settings), `mocks/data.ts` (catalog, usage, activity), `mocks/admin.ts` (platform users, instances, jobs, app switches, providers, pricing, audit log; the customer catalog and order form read it). Price rules (profit, which server we buy, sold out) live in `@vps/types/pricing`; the starting catalog in `@vps/types/seed` (API seeds an empty database from it, mocks use it). Customers never see providers or costs.
  - Auth and teams run on Clerk when `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` is set (keys in `apps/web/.env.local`, from `clerk env pull`), else on mocks; `NEXT_PUBLIC_AUTH=mock` forces mocks. Clerk is reached only through `api/` (`api/clerk.tsx` bridges the hooks; `auth-clerk.ts`, `team-clerk.ts`), so components still read stores only. Our own screens drive Clerk's custom flows (SDK v7 "future" API); don't add Clerk's prebuilt pages. `src/proxy.ts` protects routes. Endpoints `apps/api` already serves go real when `USE_API` (Clerk on and `NEXT_PUBLIC_API_URL` a full URL; `MOCK_LIVE` in `api/index.ts`); `http()` adds the Clerk token. Clerk CLI: `pnpm dlx clerk@latest` (linked app "VPS Hosting", dev instance).
  - Dev mock panel (bottom left) switches normal / empty / error / slow; every screen must handle all four. Its Billing row switches paid / past due / paused.
- Backend (Node 24 runs the TypeScript directly, no build step; `import ... from "./x.ts"` with the extension):
  - `packages/types` (`@vps/types`): the API contract (what the API sends and receives), types only (except `./pricing` and `./seed`, shared runtime code), split by area (instances, overview, catalog, billing, account, admin, health). Web and API both import it; DB rows stay in `@vps/db` and the API maps between them. Imports inside it use the `.ts` extension.
  - `packages/db` (`@vps/db`): Drizzle schema, migrations in `drizzle/` (`pnpm --filter @vps/db generate` after a schema change), `connect()`, `runMigrations()`, `enqueue(tx, topic, payload)` for the outbox, queue names. Other packages import drizzle helpers from here, never `drizzle-orm` directly (two copies break types).
  - `apps/api` (`@vps/api`): Fastify; applies migrations on start; `/health`; `POST /webhooks/clerk` (Svix-verified, `CLERK_WEBHOOK_SIGNING_SECRET`) mirrors users, teams and memberships. Console routes (`src/console.ts`) sit behind `src/auth.ts`: verifies the Clerk session token (`Authorization: Bearer`, needs `CLERK_SECRET_KEY` or `CLERK_JWT_KEY`), sets `req.caller` (user, active team, role); `requireTeamAdmin` for admin-only routes. CORS and token `azp` from `WEB_ORIGINS`.
    - Ordering (`orders.ts`, `payments.ts`, `sales.ts`): `POST /order/quote` and `POST /instances` (team admins only) return `{next:"checkout"}` or `{next:"done"}`; payments go through one driver chosen by `PAYMENTS_DRIVER` (only `fake` exists: our own test checkout at `/dashboard/checkout/:id`, `/test-pay/*` routes, no money moves). A paid checkout becomes instance + subscription + invoice in one transaction, handled once per payment event id. Welcome credit (once per person and card, not on 1 GB) and coupons are worked out by the pure rules in `@vps/types/pricing`, shared with the web mocks. Setup is simulated by the worker (`provision.ts`, `FAKE_STEP_SCALE` speeds it up in tests; the job and its steps live in `instance_jobs`). No real servers exist yet: the web shows "available when real servers are connected" on instance tabs (`ORDERS_ONLY`).
  - `apps/worker` (`@vps/worker`): outbox relay, BullMQ job handlers (`src/handlers.ts`, must be idempotent), retries, dead-letter queue, heartbeat.
  - Local: `docker compose up -d` (Postgres :55432, Redis :56379), copy `.env.example` to `.env.local`, then `pnpm test` / `pnpm --filter @vps/api dev`. New env vars used by tests must be listed in `turbo.json` `passThroughEnv`.
- Deploy: Dokploy project `vps-hosting` (apps `web`, `api`, `worker`, plus `postgres` and `redis`, internal only). Each app redeploys on push to `main` when its paths change. Web: https://preview.n8nautomation.cloud (basic auth), API: https://preview-api.n8nautomation.cloud. Secrets and Dokploy/Cloudflare keys live in root `.env` (gitignored). The Dokploy server also hosts the owner's other sites: never touch anything outside `vps-hosting`.
- `style-guide-v4.html`: the approved style guide (single file, hash routes). Design reference for screens not yet built in the app.
- `vendor/`: motion.js (Motion 12), fonts (TASA Orbiter, Geist Mono), world.js (map data).
- `tools/build-world.py`: rebuilds `vendor/world.js` from Natural Earth.
- `.claude/skills/motion`, `.mcp.json` (Motion AI Kit): use for Motion API questions and components.
