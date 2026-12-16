# Phase 2.5: app templates

Status: approved 2026-12-17. All three steps are built.

## Goal
An admin can add an app by pasting a Compose file or a `docker run` command, fix what the checks flag, and publish a
version. Customers order only published versions. No app is special-cased in code. Nothing is deployed to a server
until Phase 3.

## The template file
One Compose file per app, with our settings under `x-app`:

```yaml
services:
  app:
    image: louislam/uptime-kuma:1.23.13
    volumes: [data:/app/data]
volumes:
  data:
x-app:
  id: uptime-kuma
  name: Uptime Kuma
  category: Monitoring
  tagline: Know when your sites go down.
  license: { name: MIT, commercialHosting: "yes", url: "https://github.com/louislam/uptime-kuma/blob/master/LICENSE" }
  main: { service: app, port: 3001 }
  health: { path: / }
  minSize: 1gb
  backup: { volumes: [data] }
  settings: []
```

| `x-app` key | What it says |
|---|---|
| `id`, `name`, `category`, `tagline`, `description`, `features`, `website`, `glyph`, `color` | the catalog entry |
| `license` | name, link, commercial hosting: yes / no / pending |
| `main` | the service and port that visitors reach |
| `health` | the path that must answer before the app counts as running |
| `minSize` | smallest plan |
| `settings` | typed: text, choice, yes/no, secret, generated once, domain; and whether a change needs a restart or a migration |
| `addons` | `postgres` for now; the platform runs and backs it up |
| `backup` | which volumes and databases to keep |
| `actions`, `proxy` | optional: for example reset admin password; long-lived connections |

**Magic variables:** `${APP_URL}`, `${APP_DOMAIN}`, `${SECRET:name}` (generated once per instance) and, with the
add-on, `${POSTGRES_HOST}`, `${POSTGRES_DB}`, `${POSTGRES_USER}`, `${POSTGRES_PASSWORD}`.

## Checks on save
**Block publishing:**
- an image with no tag or with `latest`
- `privileged`, `cap_add`, `devices`, host network or host process space
- folders mounted from the server, including the Docker socket
- public `ports` (only our proxy is public)
- `build`, `include`, `extends` or `env_file`
- a main service, port or volume that does not exist
- an unknown `x-app` key or magic variable

**Warn only:** no memory limit, no health path, no backup declared, licence not "yes".

## Versions
`draft > tested > published > retired`

- Only a draft can be edited. Editing anything else starts a new draft.
- "Tested" is marked by hand until Phase 3.6 adds the automatic test.
- One published version per app. Publishing a newer one retires the older one for new orders.
- An instance records the version it was ordered with and keeps it.
- An app can be on sale only with a published version and commercial hosting "yes".
- An app with instances cannot be deleted.

## Screens
| Screen | Change |
|---|---|
| Admin > Catalog | Real data: apps, licence, published version, instances, on/off. "New app" button |
| Admin > App (new) | Versions with their status; buttons to test, publish, retire; new draft |
| Admin > Template editor (new) | Paste Compose or `docker run`, checks beside the text with line numbers, preview of the catalog card and settings |
| Customer catalog and app page | Read from the API. Apps without a published version say "Not available yet" |

The editor is a plain monospace text box (no code editor library). A `docker run` command becomes a draft from its
image, variables, named volumes and port; anything we cannot carry over is listed. Every screen handles loading,
empty and error, in dark and light.

## API
| Route | What |
|---|---|
| `GET /apps` | catalog entries for customers |
| `GET /admin/apps`, `GET /admin/apps/:id` | list, detail with versions |
| `POST /admin/apps`, `PATCH /admin/apps/:id` | new app; on/off |
| `POST /admin/templates/check` | problems and warnings for a text |
| `POST /admin/templates/from-command` | `docker run` to draft |
| `POST /admin/apps/:id/versions`, `PUT /admin/versions/:id` | new draft; edit a draft |
| `POST /admin/versions/:id/status` | tested, published, retired |

Platform staff only, except `GET /apps`. Every change goes to the audit log.

## Database
`apps` gains the catalog and licence fields. New `template_versions` (app, number, text, status, who, when).
`instances` gains `template_version_id`.

Reading and checking templates lives in one new package, `packages/templates`, used by the API and the web mocks.
It adds one dependency, a YAML parser.

## Build order (each one verified and pushed)
1. **2.5.1** Format, reading and checks, with tests.
2. **2.5.2** API, database, admin catalog, app page and editor; customer catalog from the API.
3. **2.5.3** Templates for Uptime Kuma, and n8n on Postgres (stays off sale until n8n's written approval).

## Done when
- On the deployed site, staff can paste a Compose file, fix the flagged problems and publish it, and the app
  appears in the customer catalog with no code change.
- Every blocked item above has a test that shows it is refused.
- A published version cannot be changed. A new one does not touch existing instances.
- An app that is not licensed, or has no published version, cannot be ordered, also by calling the API directly.
- Uptime Kuma can be ordered and reaches "running" (simulated). n8n is visible as not available.
- Customers cannot reach any admin template route.

## Not included
Running containers or testing them automatically (Phase 3), asking customers for app settings on the order form
(with the first real deploy, 3.4), logo uploads, actions that actually run, and customers' own custom images.
