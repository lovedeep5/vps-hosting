// The templates we ship. They seed an empty catalog; a changed text here becomes a new published version, unless
// staff have published their own since. Only variables the app cannot run without: customers add the rest themselves.
// Memory limits were measured with Docker limits and no swap (2026-12-17): the stack has to fit a 1 GB server.
export const UPTIME_KUMA = `services:
  app:
    image: louislam/uptime-kuma:1.23.17
    volumes:
      - data:/app/data
    mem_limit: 384m
volumes:
  data:
x-app:
  id: uptime-kuma
  name: Uptime Kuma
  category: Monitoring
  tagline: Watch your sites and get told when they go down.
  description: Checks websites, ports and DNS records on a schedule, alerts you and publishes status pages. For email, use port 2525 or an email service's API.
  features:
    - HTTP, TCP, ping and DNS checks
    - Alerts by email, Slack, Telegram and more
    - Public status pages
  website: https://github.com/louislam/uptime-kuma
  glyph: pulse
  color: rind
  license:
    name: MIT
    commercialHosting: "yes"
    url: https://github.com/louislam/uptime-kuma/blob/master/LICENSE
  main: { service: app, port: 3001 }
  health: { path: / }
  minSize: 1gb
  backup: { volumes: [data] }
`;

export const N8N = `services:
  app:
    image: n8nio/n8n:3.6.6
    environment:
      DB_TYPE: postgresdb
      DB_POSTGRESDB_HOST: \${POSTGRES_HOST}
      DB_POSTGRESDB_DATABASE: \${POSTGRES_DB}
      DB_POSTGRESDB_USER: \${POSTGRES_USER}
      DB_POSTGRESDB_PASSWORD: \${POSTGRES_PASSWORD}
      N8N_ENCRYPTION_KEY: \${SECRET:encryption_key}
      WEBHOOK_URL: \${APP_URL}
      N8N_EDITOR_BASE_URL: \${APP_URL}
      GENERIC_TIMEZONE: \${TIMEZONE}
      N8N_PROXY_HOPS: "1"
    volumes:
      - data:/home/node/.n8n
    mem_limit: 640m
volumes:
  data:
x-app:
  id: n8n
  name: n8n
  category: Automation
  tagline: Connect your tools and automate the work between them.
  description: A visual workflow builder with hundreds of integrations, running on its own Postgres database. For email, use port 2525 or an email service's API.
  features:
    - Visual workflow editor
    - Webhooks and schedules
    - Runs on Postgres
  website: https://n8n.io
  glyph: flow
  color: watermelon
  license:
    name: Sustainable Use
    commercialHosting: "yes"
    url: https://docs.n8n.io/sustainable-use-license/
  main: { service: app, port: 5678 }
  health: { path: /healthz/readiness }
  minSize: 1gb
  addons: [postgres]
  backup: { volumes: [data], databases: [postgres] }
`;

export const BUILTIN = [UPTIME_KUMA, N8N];
