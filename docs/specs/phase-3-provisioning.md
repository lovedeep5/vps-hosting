# Phase 3: real servers

Status: approved 2026-12-18. **3.1 to 3.4 are built**; 3.5 and 3.6 are not.

Goal: a paid order becomes a real DigitalOcean server running the app at its own https address. No money is taken (test checkout stays).

## Decided

- DigitalOcean only (both tiers point at it until Hetzner and InterServer are added). Token from the n8nautomation.cloud project's env, copied into our `.env` and Dokploy. That project is read only.
- Addresses: `name.apps.getn8nautomation.com`. We only add and remove records under `apps.`; the domain's website and email records are never touched. The brand domain replaces it later (`BASE_DOMAIN`).
- Server limit: a setting in Admin, empty (no limit) by default.

## How it works

Order > worker creates the droplet with a first-boot script > script sets up swap and Docker and starts our agent > agent registers with the API and fetches what to run > DNS record > Caddy gets the certificate > agent reports healthy > instance is "running".

The agent only connects outwards. Unlike the old control plane, we never SSH in to install.

## Lessons carried over from n8nautomation.cloud

| What happened or is handled there | Here |
|---|---|
| 1.5 GB swap file, swappiness 10, safe to run twice | First-boot script, same |
| Create call timed out but the server existed | Before any retry, look the server up by name. Up to 3 tries |
| Chosen region or size not available | Check the live list first; tell the customer if the location must change (no silent move) |
| Provider down | Fallback to the next provider with the same size or bigger. Built when the second provider arrives |
| Server slow to boot; apt locked at first boot | Wait for cloud-init and the apt lock before installing; long overall timeout (15 min), each step shown to the customer |
| DigitalOcean's Docker image refuses more than 6 SSH connections in 30 s | Does not apply (no SSH). We start from plain Ubuntu 24.04 |
| Certificate takes a while on first boot | Health check retries for at least 2 minutes before failing |
| DNS record already exists | Update it instead of failing; not proxied, short TTL |
| Deleting the server leaves things behind | Delete removes droplet, DNS record and agent token; each safe to repeat |
| Container logs fill the disk | Every container: 10 MB x 3 log files |
| Old images fill the disk | Remove unused images after an update |
| Disk full takes the app down | Agent reports disk and memory; warn at 80% and 90%, email the customer at 85% |
| Backup stopped the app and the script died | Agent always restarts the app, with a time limit on each step (Phase 4) |
| Backups and updates during the customer's day | Store the customer's time zone at order; night window in their time (Phase 4). The server and app get that time zone |
| n8n settings | It sets host, protocol, editor address, time zone and execution pruning. Our template sets less: on the first real server, check the editor, webhook and sign-in addresses and pruning, and add back what is needed |

Later providers (kept for their own specs): InterServer charges on the order call, so it is never retried, never a fallback target, and cancel only ends it at the month's end; a server can be reused. Lightsail needs root SSH setup and port 443 opened. Hetzner needs live stock checks per location.

## New here

- **Firewall:** a DigitalOcean cloud firewall allows only 80 and 443 in. No SSH from outside; an admin-only key of our own can be allowed for debugging.
- **Shared account:** every droplet is tagged `vps-hosting`. We only ever change or delete droplets that carry the tag and are in our database.
- **Email ports:** DigitalOcean is known to block outgoing mail ports on new droplets. Test on the first server; if so, the app page says to send mail through an API or port 2525.
- **Secrets:** each server gets a one-time registration token, swapped for its own token. App passwords and keys are generated once and stored encrypted.

## Screens

- **Customer:** the existing setup progress shows real steps. Instance page: real status, address and IP. Environment changes restart the app. Restart, stop, start work. Backups, domains and logs stay "not available yet" (Phase 4-5).
- **Admin > Providers:** server limit (number or empty), current server count, a switch to pause new servers. Over the limit or paused: the order waits, staff are shown it, the customer sees "setting up is taking longer".
- **Admin > Instances:** provider id, IP, agent last seen, last error, retry and delete.
- States: waiting, each step, failed (retry or refund, as today), agent offline.

## Data and API

- `servers`: instance, provider, provider id, IP, agent token hash, last heartbeat, disk and memory.
- `instances`: time zone, generated secrets (encrypted). `settings`: server limit, paused.
- Agent API (its own token, not Clerk): `POST /agent/register`, `POST /agent/heartbeat` (returns what should be running), `POST /agent/report`.
- Admin API: read and set the limit and pause.
- New env: `DIGITALOCEAN_TOKEN`, `CLOUDFLARE_TOKEN`, `CLOUDFLARE_ZONE_ID` (for the app domain), `BASE_DOMAIN`, `SECRETS_KEY`, `PROVISIONER=digitalocean|fake` (tests keep `fake`).

## Build order (each verified and pushed before the next)

1. **3.1** DigitalOcean driver, first-boot script (swap, Docker), firewall, limit and pause. Done when: an order creates a tagged 1 GB droplet and delete removes it.
2. **3.2** Go agent: register, heartbeat, run what it is told. Done when: a new server appears online in Admin.
3. **3.3** DNS and Caddy certificate. Done when: a test page loads over https at its address.
4. **3.4** Templates on the server: add-ons, secrets, customer variables, health. Done when: Uptime Kuma and n8n run from real orders on 1 GB.
5. **3.5** Real progress, retries, failures, refunds, restart and stop. Done when: a forced failure ends in retry or refund with nothing left running.
6. **3.6** Automatic template test on a throwaway server: install, health, memory with swap (backup and restore join in Phase 4).

Test servers are deleted after each test. A 1 GB droplet is $6 a month, under a cent an hour.
