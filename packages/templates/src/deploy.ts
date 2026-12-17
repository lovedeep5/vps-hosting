// Turns a template and one customer's details into the Compose file their server runs: variables filled in, the
// customer's own variables added, and beside the app our web front (https) and, if asked for, Postgres.
import { parseDocument } from "yaml";
import { checkTemplate } from "./check.ts";

const CADDY = "caddy:2.10.2-alpine";
const POSTGRES = "postgres:17-alpine";
const DB_HOST = "vps-postgres";

export interface DeployInput {
  /** the instance's address, e.g. "name.apps.example.com" */
  host: string;
  timeZone: string;
  /** one value for each of `secretNames` */
  secrets: Record<string, string>;
  /** the customer's own variables, for the service visitors reach */
  env: { key: string; value: string }[];
}

/** The passwords and keys a template needs generated. */
export function secretNames(text: string): string[] {
  const names = new Set([...text.matchAll(/\$\{SECRET:(\w+)\}/g)].map((m) => m[1]));
  if (checkTemplate(text).info?.addons.includes("postgres")) names.add("postgres");
  return [...names];
}

type Service = Record<string, unknown> & { environment?: unknown; depends_on?: unknown };
/** Compose reads "$$" as one dollar sign; our values must not be read as variables. */
const literal = (value: string) => value.replaceAll("$", () => "$$");

const envMap = (env: unknown): Record<string, unknown> =>
  Array.isArray(env)
    ? // an entry without "=" would be filled in from the server's own environment: left out
      Object.fromEntries(env.map(String).filter((e) => e.includes("=")).map((e) => [e.slice(0, e.indexOf("=")), e.slice(e.indexOf("=") + 1)]))
    : { ...(env as Record<string, unknown> | undefined) };

export function deployment(text: string, input: DeployInput): string {
  const info = checkTemplate(text).info;
  if (!info) throw new Error("The template does not pass the checks.");
  const doc = parseDocument(text, { merge: true }).toJS({ maxAliasCount: 50 }) as { services: Record<string, Service>; volumes?: Record<string, unknown> };

  const values: Record<string, string> = {
    APP_URL: `https://${input.host}`,
    APP_DOMAIN: input.host,
    TIMEZONE: input.timeZone,
    POSTGRES_HOST: DB_HOST,
    POSTGRES_DB: "app",
    POSTGRES_USER: "app",
    POSTGRES_PASSWORD: input.secrets.postgres ?? "",
  };
  const fill = (value: unknown): unknown => {
    if (typeof value === "string") {
      return value.replace(/\$\$|\$\{([^}]*)\}/g, (all, name: string | undefined) => {
        if (all === "$$") return all;
        const found = name!.startsWith("SECRET:") ? input.secrets[name!.slice(7)] : values[name!];
        if (!found) throw new Error(`No value for \${${name}}.`);
        return literal(found);
      });
    }
    if (Array.isArray(value)) return value.map(fill);
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fill(v)]));
    return value;
  };

  const services = fill(doc.services) as Record<string, Service>;
  for (const [name, service] of Object.entries(services)) {
    const own = name === info.main.service ? Object.fromEntries(input.env.map((v) => [v.key, literal(v.value)])) : {};
    const set = envMap(service.environment);
    // the template's variables win over the customer's
    services[name] = { restart: "unless-stopped", ...service, environment: { TZ: input.timeZone, ...own, ...set } };
  }

  const volumes: Record<string, unknown> = { ...doc.volumes, "vps-caddy": {} };
  if (info.addons.includes("postgres")) {
    volumes["vps-postgres"] = {};
    services[DB_HOST] = {
      image: POSTGRES,
      environment: { TZ: input.timeZone, POSTGRES_DB: "app", POSTGRES_USER: "app", POSTGRES_PASSWORD: literal(input.secrets.postgres) },
      volumes: ["vps-postgres:/var/lib/postgresql/data"],
      healthcheck: { test: ["CMD-SHELL", "pg_isready -U app -d app"], interval: "5s", retries: 30 },
      restart: "unless-stopped",
      mem_limit: "192m",
    };
    const main = services[info.main.service];
    const before = main.depends_on;
    const depends = Array.isArray(before) ? Object.fromEntries(before.map((s) => [String(s), { condition: "service_started" }])) : (before as object | undefined);
    main.depends_on = { ...depends, [DB_HOST]: { condition: "service_healthy" } };
  }
  services["vps-caddy"] = {
    image: CADDY,
    command: ["caddy", "reverse-proxy", "--from", input.host, "--to", `${info.main.service}:${info.main.port}`],
    ports: ["80:80", "443:443"],
    // certificates are kept, so a restart does not ask for new ones
    volumes: ["vps-caddy:/data"],
    restart: "unless-stopped",
    mem_limit: "128m",
  };
  // JSON is valid YAML, so no quoting to get wrong
  return JSON.stringify({ services, volumes }, null, 2);
}
