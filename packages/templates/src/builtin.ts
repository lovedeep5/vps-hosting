// The templates we ship. They seed an empty catalog; after that the admin area owns them.
export const UPTIME_KUMA = `services:
  app:
    image: louislam/uptime-kuma:1.23.16
    volumes:
      - data:/app/data
    mem_limit: 768m
volumes:
  data:
x-app:
  id: uptime-kuma
  name: Uptime Kuma
  category: Monitoring
  tagline: Watch your sites and get told when they go down.
  description: Checks websites, ports and DNS records on a schedule, alerts you and publishes status pages.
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
    image: n8nio/n8n:1.70.3
    environment:
      DB_TYPE: postgresdb
      DB_POSTGRESDB_HOST: \${POSTGRES_HOST}
      DB_POSTGRESDB_DATABASE: \${POSTGRES_DB}
      DB_POSTGRESDB_USER: \${POSTGRES_USER}
      DB_POSTGRESDB_PASSWORD: \${POSTGRES_PASSWORD}
      N8N_ENCRYPTION_KEY: \${SECRET:encryption_key}
      N8N_HOST: \${APP_DOMAIN}
      WEBHOOK_URL: \${APP_URL}
      N8N_PROTOCOL: https
    volumes:
      - data:/home/node/.n8n
    mem_limit: 1536m
volumes:
  data:
x-app:
  id: n8n
  name: n8n
  category: Automation
  tagline: Connect your tools and automate the work between them.
  description: A visual workflow builder with hundreds of integrations, running on its own Postgres database.
  features:
    - Visual workflow editor
    - Webhooks and schedules
    - Runs on Postgres
  website: https://n8n.io
  glyph: flow
  color: watermelon
  license:
    name: Sustainable Use
    commercialHosting: pending
    url: https://docs.n8n.io/sustainable-use-license/
  main: { service: app, port: 5678 }
  health: { path: /healthz }
  minSize: 2gb
  addons: [postgres]
  settings:
    - key: GENERIC_TIMEZONE
      label: Time zone for schedules
      type: text
      default: UTC
  backup: { volumes: [data], databases: [postgres] }
`;

export const BUILTIN = [UPTIME_KUMA, N8N];
