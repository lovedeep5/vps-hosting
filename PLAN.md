# Managed Docker App Hosting Platform: Plan

Status: building the UI with mock data (Phase U). Real functionality starts only after every screen is done and signed off. One step at a time; each step is signed off before the next starts.

## 1. Product
Users pick an app from a marketplace and a server size, then pay. We provision a dedicated VPS, deploy the app, and give the user a simple dashboard for updates, backups, env vars, domains, and logs. Marketing says "easy-install apps"; individual apps are not advertised by name beyond the catalog listing.

Rules:
- **One VPS per user instance, no exceptions.**
- **Any Docker app can be added via a template** (data, not code). No app is special-cased in platform code.
- Self-serve only: no done-for-you services.

## 2. Decisions made
| Topic | Decision |
|---|---|
| Domains | `app.<brand>` dashboard; `*.<brand>` for instances; users can connect their own domain from the dashboard |
| Providers | One `ProviderDriver` interface, added one at a time: DigitalOcean first (Premium), then Hetzner and InterServer (Standard), AWS Lightsail later. Customers never see the provider. Decided 2026-12-15 |
| Pricing | Two tiers, Standard (low cost, US and Europe) and Premium (more locations, longer backups, faster support), with plans by RAM. Price set directly per tier, plan and period: monthly, 3 months, 6 months or yearly (2 months free), paid up front. Admin sees cost and profit; no hard minimum markup. Price list: `docs/specs/phase-2-orders.md` |
| Plans | 1, 2, 4, 8, 16 GB (16 GB Standard only for now). Each plan and location has several server offers; we take the cheapest in stock that keeps the plan's minimum profit. No offer: "Sold out". Markets are global |
| Launch apps | 2 apps. n8n is **pending license** (see section 5). Second app: simple, TBD |
| Repo | https://github.com/lovedeep5/vps-hosting.git (monorepo: `web`, `api`, `worker`, `agent` + shared packages) |
| Queue | BullMQ on Redis + Postgres outbox |
| Backup storage | Cloudflare R2 (S3-compatible), encrypted with restic. Decided 2026-12-14 |
| Welcome credit | No free trial. $5 off the first order, expiring 3 days after signup, once per person and card, not on the 1 GB plan (setting: smallest plan). Admin-controlled |
| Coupons | Admin-made promo codes, ready before any advertising |
| Cancellation | At end of billing period |
| Refunds | None, except when we cannot deliver the server |
| Data retention | 30 days after subscription end, then deleted |
| Payments / Auth | Stripe / Clerk. No Stripe account yet: build against a **fake payment driver** that sends the same events, swap later |
| App templates | Stored in the database, edited in the admin area. One Compose file per app with our settings in `x-app` keys |
| Updates | Pinned versions only. Tested by us, rolled out about a week after release, inside the customer's maintenance window |
| n8n size | Smallest plan 1 GB with Postgres (measured: about 470 MB idle, 560 MB peak under light load). Queue mode is a bigger option |
| CI/CD | Dokploy deploys **our control-plane app only**. It never touches customer servers |

## 3. Architecture (summary)
- **Web:** Next.js, Tailwind, shadcn/ui, Motion, Zustand. One app for users and admin (role-gated). Look and motion follow `style-guide-v4.html` (dark and light themes).
- **Web data flow (fixed from day one):** `mocks/` (typed fake data) > `api/` (one function per endpoint, returns typed promises; mock or real chosen in one place) > Zustand stores (call the API, hold data + loading/error) > components (read stores only). Components never import mocks or call fetch. Going live = replace the mock implementation inside `api/`; stores and UI stay unchanged.
- **API:** TypeScript modular monolith. Postgres is the source of truth; Redis for queues and pub/sub.
- **Events:** each state change writes to Postgres and an `outbox` in one transaction; a relay publishes to BullMQ. Idempotent workers, backoff retries, dead-letter queue, admin retry.
- **Schedulers (cron):** backups, update checks, usage, dunning, cleanup, retention deletes.
- **Realtime:** WebSocket/SSE gateway fed by Redis pub/sub (status, progress, logs).
- **Agent (Go binary) on every customer VPS:** connects outbound to the control plane. **Desired state:** the control plane stores what each instance should be (template version, settings, domains, running or not); the agent pulls it and brings the server in line (idempotent, catches up after being offline, random delay between check-ins). Runs `docker compose`, takes snapshots and backups, health checks, streams logs and metrics, manages Caddy. Per-server token.
- **Provisioning:** provider driver creates a VM from our pre-built server image (Docker, agent, Caddy, btrfs data disk, small swap file; built with Packer), Cloudflare DNS record, agent registers, app deploys. One folder (btrfs subvolume) per instance.
- **Resource state machine:** `ordered > provisioning > deploying > running > updating > failed > suspended > deleted`.
- **Every change (update, settings, add-on):** stop briefly > snapshot > apply > health check > automatic rollback of code and data together.
- **Backups:** instant local snapshots before changes; nightly database dumps + restic to R2 (check the dump finished before keeping it); weekly automatic test restore.
- **Observability:** Sentry, Prometheus/Grafana, Loki, Uptime Kuma, PostHog.
- **Security:** envelope-encrypted secrets (never shown again after save), RBAC, audit log, rate limits.

## 4. Build plan (one slice at a time)
Order: **Phase U (all UI on mock data) first**, then Phases 0-9 wire each screen to real functionality. In Phases 1-7 the UI already exists, so each step becomes "replace the mock API functions + build the backend for that screen".

Each step: short spec (screens, states, data/API shape, "done when" checklist) approved first, then build + tests, then sign-off.

**Phase U: UI with mock data**
- [x] U.0 Web app scaffold: Next.js + Tailwind + shadcn/ui themed to the style guide (tokens, dark/light, fonts, Motion), data layer skeleton (types, mocks, api, stores)
- [x] U.1 App shell (top nav, theme toggle, account menu) + Dashboard home (globe hero, stats, usage chart, storage, instances table; loading, empty, error states)
- [x] U.2 App catalog + app detail
- [x] U.2b Console at `/dashboard` (owner feedback: the U.1/U.2 pages read as web pages, not a dashboard). Own shell: sidebar, top bar, mobile drawer. Overview (alerts, key numbers, usage, health, instances, activity, billing) and Instances list (filters, search). The pages at `/` and `/apps` stay as drafts for the marketing site. Every later U step is built inside `/dashboard`.
- [x] U.3 New instance: console catalog (categories, search) + order page (size, region, name, summary, trial). Mock data layer for everything after it: in-memory mock DB with jobs (setup, update, restore, backup) that progress over time
- [x] U.4 Instance detail: overview (meters, requests, details), backups (back up now, restore with safety backup), environment (managed + user vars, secrets, save and restart), domains (add, DNS record, check, remove), logs (level filter, search), settings (delete with type-to-confirm); update flow and live job progress (setup, update, restore, backup)
- [x] U.5 Billing: per month, next invoice, payment method, trial notices, per-instance lines, invoices (paid / due / failed); payment portal is a stub until Stripe
- [x] U.6 Auth screens (`/login`, `/signup`, `/forgot-password`): Google, email + password, emailed 6-digit code for sign-up and two-step sign-in, code-based reset. Mock flows mirror Clerk custom flows. Mock rules: password `wrongpass` fails, code `000000` is rejected, `taken@example.com` is already registered
- [x] U.7 Account settings (`/dashboard/settings`): profile and time zone, password, two-step sign-in setup, signed-in devices, email notifications, delete account (blocked while instances exist); sign out in the sidebar
- [x] U.8 Admin screens at `/admin` (staff only, own sidebar, "Admin" in the console nav for admins): overview (MRR, signups, instances by app and region, failed jobs), users (filter, search, suspend/unsuspend, "view as" stub), instances (filter by state and app, agent version and heartbeat), jobs (retry failed, cancel queued), catalog (on/off, only when the license allows hosting), pricing (size prices, regions, trial days; customer catalog and order form follow it)
- [x] U.9 UI review pass: axe (WCAG 2.1 AA) clean on every route in both themes and with dialogs open; light-theme green/amber darkened to pass contrast; log viewer keyboard-scrollable; unavailable catalog apps no longer faded; skip-to-content link; mobile menu is a proper modal (focus in, Tab trapped, Escape, focus returns); no horizontal overflow at 390px on any route in normal/empty/error
- [x] U.10 Missing pieces: stop/start, resize (size, price and IP change), cancel at period end and resume, backup schedule and download, data export, past-due and paused-for-payment states (banner, billing panel, retry), notifications bell, search palette ("/" or Ctrl+K), 404 and error pages. Admin: pricing as provider cost x markup per tier and provider (server types per region, price history), providers page (regions on/off, pause), audit log, user/instance/job detail pages. Trial needs a card upfront (answers open question 3)

**Phase 0: Foundations**
- [x] 0.1 Repo, environments, CI/CD through Dokploy: Dockerfile (standalone Next), `/api/health`, GitHub Actions (lint, typecheck, build). Dokploy project `vps-hosting`, app `web` builds from `main` on push; live at https://preview.n8nautomation.cloud behind a basic-auth login (credentials in root `.env`)
- [x] 0.2 Postgres and migrations, Redis/BullMQ skeleton: `packages/db` (Drizzle, `outbox` + `job_runs`), `apps/api` (Fastify, `/health`, migrates on start), `apps/worker` (outbox relay with SKIP LOCKED and idempotent job ids, 3 retries with backoff, dead-letter queue, heartbeat). Integration tests in CI. On Dokploy: Postgres 17 and Redis 7 (internal only), api at https://preview-api.n8nautomation.cloud, worker
- [x] 0.3 Shared types package (move web types so API and web use the same ones): `packages/types` (`@vps/types`), 55 types split by area plus `HealthStatus`; web imports it (old `src/types` removed), API `/health` uses it

**Phase 1: Accounts and shell**
- [x] 1.1 Signup page: our own screen on Clerk custom flows (email + password, emailed code, Google), invitation links
- [x] 1.2 Login page and forgot password: Clerk custom flows; new-device and two-step codes; route protection in `proxy.ts` (signed out -> /login, no team -> /onboarding, /admin needs Clerk `public_metadata.staff`)
- 1.3 Clerk webhook (sync users into DB): built and tested (`POST /webhooks/clerk` -> `users`, `organizations`, `memberships`, deduped by svix-id, ordered by Clerk's updated_at). Live once the Clerk webhook endpoint and its signing secret are set up
- [x] 1.3b Teams (multi-tenant, Clerk Organizations): name your team after sign-up, team switcher, Team page (invite by email, admin/member roles, remove, cancel invitations, leave). Instances and billing will belong to the team; members cannot see Billing or buy
- [x] 1.4 App shell (sidebar, header, empty states): real name, team and role from Clerk; API checks the Clerk session on every console call (401 signed out, 403 no team / members on admin-only routes)
- [x] 1.5 Dashboard home: served by `apps/api` (instances, usage, billing total, activity, notifications), empty until Phases 3-6 fill them
- [x] 1.6 Account and profile settings: name, password, devices and two-step sign-in (authenticator app + backup codes) on Clerk; email preferences saved by the API (`notification_prefs`)

**Phase 2: Ordering with fake payments** (spec: `docs/specs/phase-2-orders.md`)
- [x] 2.1 Plans, locations, offers, prices and stock served by the API (`/order/options`, `/admin/pricing`); admin Plans and pricing and the order form (tier, plan, location, period, sold out) on real data (pulled from 7.5). Stock and costs are set by hand until the provider drivers; adding new offers or plans comes with those drivers
- [x] 2.2 Order and test checkout (fake payment driver) with welcome credit and coupons; instance, subscription and invoice saved (`apps/api/src/orders.ts`, `payments.ts`, `sales.ts`; admin Coupons and Credit). Servers are not created: the worker only records the order, and instance tabs that need a server say so
- [x] 2.3 Simulated provisioning and order status: the worker's fake provider (`apps/worker/src/provision.ts`) walks a paid order through ordered > provisioning > deploying > running in about a minute, writing `instance_jobs` steps the console polls (`GET /jobs/:id`). Resumable and safe to run twice
- [x] 2.4 Billing lifecycle: renewal at the ordered price, failed payment (retries on days 1, 3, 5; paused after 7), cancel to the end of the paid period with data kept 30 days, and "server could not be created" (another offer, then another location or a refund). Rules in `packages/db/src/billing.ts`, run by the worker every minute

**Phase 2.5: Template system** (design in section 6; spec: `docs/specs/phase-2-5-templates.md`)
- [x] 2.5.1 Template format and validation: `packages/templates` reads a Compose file with `x-app`, allows only listed keys, and turns a `docker run` command into a draft
- [x] 2.5.2 Admin editor: paste a Compose file or `docker run` command, checks beside the text, versions (draft, tested, published, retired). Only apps with a published template and a cleared license can be ordered (`apps/api/src/apps.ts`)
- [x] 2.5.3 First two templates: Uptime Kuma and n8n on Postgres, both from 1 GB, memory measured in Docker. n8n is on sale **for development only** (owner, 2026-12-17). Images are not yet run on a real server (Phase 3)

**Phase 3: Provisioning pipeline (the core)**
- [x] 3.1 DigitalOcean driver and pre-built server image (Premium can launch on this alone). Every server gets a 1.5 GB swap file, created at first boot, as headroom for short memory spikes (owner, 2026-12-17). Containers keep their memory limit and must not set `memswap_limit`, so Docker lets them spill into swap. Done 2026-12-18 and checked on a real 1 GB droplet (swap, Docker, firewall, delete). Starts from plain Ubuntu 24.04; a pre-built image can come later. Spec: `docs/specs/phase-3-provisioning.md`. The preview stays on simulated setup until 3.4
- [x] 3.2 Agent (`agent/`, Go): registration, heartbeat, desired state. Done 2026-12-18 and checked on a real 1 GB droplet (online in Admin, ran a test container, came back after a reboot)
- [ ] Before real customers: the agent can update itself (today a server keeps the version it was created with)
- [x] 3.3 DNS and SSL (Caddy): `name.apps.getn8nautomation.com`. Done 2026-12-18 and checked on a real 1 GB droplet (test page over https, after a reboot too, record removed on delete)
- [ ] Before real customers: ask Let's Encrypt to raise the limit (50 new certificates a week for one domain)
- [x] 3.4 Template engine and first deploy. Done 2026-12-18: Uptime Kuma and n8n installed from orders on real 1 GB droplets (https, healthy, customer variables, reboot, delete). The preview now creates real servers
- [ ] Before real customers: a new app's setup page is open to whoever reaches the address first (and new certificates are public), so protect first sign-up
- [ ] Before real customers: ports 25, 465 and 587 are blocked on DigitalOcean (2525 works); explain this where apps ask for email settings
- [x] 3.5 Real servers: restart, stop and start, pause and resume for an unpaid bill, and failure handling. Done 2026-12-21 and checked on real 1 GB droplets (stop 36 s, start 32 s, restart 24 s, unpaid-bill pause and payment, a forced failure ending in a retry and in a refund with the server and DNS name removed). Health after the app is running is not watched yet (Phase 4)
- [ ] Admin > Instances is still on mock data: staff cannot yet retry, delete or see the agent's last error per instance (Servers on the Providers page shows it)
- [x] 3.6 Automatic template test: throwaway server, install, https health, memory measurement with swap; a pass marks a draft tested, "Mark tested" is gone. Backup, restore and upgrade tests join in Phase 4. Done 2026-12-22. Real runs on 1 GB: Uptime Kuma passed (answered in 42 s, 453 MB free), n8n passed (218 s, 197 MB free, 152 MB swap); servers and names removed each time. A test server whose agent never checks in fails and is removed

**Phase 4: Instances** (spec: `docs/specs/phase-4-instances.md`)
- [x] 4.1 Instances list page (real since Phase 2)
- [x] 4.2 Instance overview: health watcher (3 misses = down, one answer = healthy) and metrics samples, built 2026-12-23
- [x] 4.3 Start, stop, restart (real since 3.5)
- [x] 4.4 Logs (pulled through the agent) and metrics tabs on real data. The overview shows availability per hour, not requests (we do not see the app's traffic). No activity feed entry for down/up yet (the feed is not real)

**Phase 5: Operations**
- [x] 5.0 Hardening before backups (2026-12-23): agent self-update (built, unit-tested; not yet seen on a real server), and `apps/api/test/web-wiring.test.ts` fails when a web call with a real API route is left on the mock. Still open: Admin > Users / Instances / Jobs on real data
- 5.1 Environment variables
- [x] 5.2 Manual and daily backups (restic from the agent straight to S3-compatible storage, set in Admin > Backups; one backup a day). Built 2026-12-24. Real run 2026-12-26 on two 1 GB servers against R2: 6 GB backed up in 294 s with free disk and memory unchanged (nothing staged), automatic backup picked up by the worker, a second same-day backup replaced the first (rows and snapshots), the database dump read back. Servers, DNS and test objects removed. Restore is 5.3
- 5.3 Restore (with preview of what gets overwritten)
- 5.4 Update with snapshot and rollback, maintenance windows, gradual rollout, new-version watcher
- 5.5 Custom domain connect
- 5.6 Resize and delete (30-day retention)

**Phase 6: Billing**
- 6.1 Stripe driver replaces the fake one; Stripe portal
- 6.2 Stripe webhooks mapped to the same payment events; dunning emails
- 6.3 Cancellation and data export

**Phase 7: Admin**
- 7.1 Admin shell and role gating
- 7.2 Users and instances views, impersonation
- 7.3 Job queue, failures, manual retry
- 7.4 Catalog editor (enable/disable apps) and audit log
- 7.5 Pricing and markup control
- 7.6 Analytics (MRR, churn, usage)

**Phase 8: More providers**
- Hetzner and InterServer (both needed before Standard can be sold), then Lightsail: one at a time, verifying API coverage first
- Custom image (any Docker Hub image as a private one-container template): after Phase 5, on the same pipeline

**Phase 9: Hardening and launch**
- [ ] Before real customers: switch n8n off sale (Admin > Catalog) unless n8n's written approval has arrived
- [ ] Before real customers: encrypt customers' environment variable values in the database
- 9.1 Email notifications
- 9.2 Alerts, monitoring, status page
- 9.3 Security pass (rate limits, secrets, abuse handling, credit and coupon abuse)
- 9.4 Docs, legal pages (terms with no-refund policy), private beta

Cross-cutting for every step: audit logging, error handling, tests.

## 5. Licensing (check per app before enabling)
- **n8n: PENDING.** The Sustainable Use License does not allow hosting n8n as a paid service where customers build their own workflows. Not advertising it by name does not change that. A commercial agreement (n8n Embed) is needed. Contact license@n8n.io, ideally with the exact model (separate VPS per customer) and get the answer in writing. The existing n8nautomation.cloud business should be checked at the same time. Launch without n8n if no written approval.
- Every catalog template has a license field (`commercial_hosting: yes | no | pending` plus a link). Apps without `yes` cannot be enabled.
- Candidate second app (verify each license first): Ghost (MIT), Uptime Kuma, Plausible, Umami.

## 6. App template system
Goal: adding, testing, changing and retiring an app is easy, and every app behaves the same way.

- **One file per app:** a Compose file with images pinned to exact versions, plus our settings in `x-app` keys.
- **`x-app` holds:** name, logo, category, licence status, main service and port, health check, smallest size, typed settings (text, choice, yes/no, secret, generated once, domain) and what changing each needs (restart or migration), data to back up and how, add-ons, actions (for example reset admin password), extra proxy settings (long-lived connections).
- **Magic variables** (generated passwords, the app's address) so most Compose files need no extra form.
- **Add-ons** (Postgres first): declared in one line; the platform runs and backs them up. Switching one on an existing instance only when the template ships a tested migration.
- **Hooks** are declarative ("when healthy, run this in container X"), with a script only when unavoidable.
- **Versions:** draft > tested > published > retired. A published version never changes. Saving never touches running instances; they update on request or in their maintenance window.
- **Checks on save:** no `privileged`, host network, host folder mounts or public ports.
- **Retire and delete:** a retired app is hidden from new orders and keeps running for existing customers; it cannot be deleted while in use.
- **Custom images** (later): a private one-container template. Start, stop, logs, env, domain, update, file backups and rollback; database-safe backups and actions are only promised for our tested templates.
- **Reuse:** other catalogs as reference only; verify their licences first and write our own templates.

## 7. Open questions
1. Brand name and domain
2. Country, legal entity, currencies (decides Stripe account, tax: GST/VAT). Research needed
3. ~~Trial: card required upfront?~~ Replaced by welcome credit on a paid order (2026-12-15)
4. ~~Choose region?~~ Yes, the order screen has a location choice. Markets are global, no India-first (2026-12-15)
10. Bring your own backup bucket (optional, later)?
11. ~~Real provider costs~~ Read 2026-12-14; recorded in the Phase 2 spec. Check again before launch
5. ~~Second launch app~~ Uptime Kuma (verify its licence before enabling)
6. ~~Single login per account, or team members per instance?~~ Teams, decided in Phase 1: Clerk Organizations; admins and members
7. Solo or team (affects step scoping)
8. Margin check: the small Standard plans earn $1 to $3 a month on yearly or Europe orders; profit comes from 4 GB up. Fees and storage are assumed. Revisit once real costs are known
9. Provider API research per provider before its phase (InterServer in particular is unverified and Standard US depends on it). Also: log Hetzner stock, and find a second low-cost provider for Europe
