// Reads a template and says what is wrong with it. An allow list: a Compose key we have not thought about is refused,
// because every template runs on a server we are responsible for.
import { isMap, isScalar, isSeq, LineCounter, parseDocument } from "yaml";
import type { TemplateCheck, TemplateInfo, TemplateProblem, TemplateSetting } from "@vps/types";

export const MAX_LENGTH = 64 * 1024;

export const SIZES = ["1gb", "2gb", "4gb", "8gb", "16gb"];
export const GLYPHS = ["pen", "pulse", "chart", "flow", "git", "lock", "cloud", "mail", "database", "box"];
export const COLORS = ["paper", "yellow", "rind", "blueberry", "dragonfruit", "watermelon"];
export const SETTING_TYPES = ["text", "choice", "boolean", "secret", "generated", "domain"];

export const TOP_KEYS = ["name", "version", "services", "volumes", "x-app"];
export const SERVICE_KEYS = ["image", "command", "entrypoint", "environment", "volumes", "expose", "depends_on", "restart", "healthcheck", "user", "working_dir", "mem_limit", "deploy", "stop_grace_period", "shm_size", "init", "read_only", "tmpfs", "hostname"];
export const APP_KEYS = ["id", "name", "category", "tagline", "description", "features", "website", "glyph", "color", "license", "main", "health", "minSize", "settings", "addons", "backup", "actions", "proxy"];
const WHY: Record<string, string> = {
  privileged: "gives the app control of the whole server",
  cap_add: "gives the app extra rights on the server",
  devices: "gives the app the server's devices",
  network_mode: "bypasses the private network",
  pid: "shows the app every process on the server",
  ports: "opens a port to the internet; only our proxy is public, so set x-app.main.port",
  build: "builds an image on the server; use a published image",
  extends: "pulls in a file we have not checked",
  include: "pulls in a file we have not checked",
  env_file: "reads a file from the server",
  labels: "can change how our proxy routes traffic",
};
export const POSTGRES_VARS = ["POSTGRES_HOST", "POSTGRES_DB", "POSTGRES_USER", "POSTGRES_PASSWORD"];

type Obj = Record<string, unknown>;
type Path = (string | number)[];
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

export function checkTemplate(text: string): TemplateCheck {
  const problems: TemplateProblem[] = [];
  if (text.length > MAX_LENGTH) return { problems: [{ level: "error", message: "The file is larger than 64 KB." }] };

  const lines = new LineCounter();
  const doc = parseDocument(text, { lineCounter: lines, merge: true });
  if (doc.errors.length) {
    return { problems: doc.errors.slice(0, 5).map((e) => ({ level: "error", line: lines.linePos(e.pos[0]).line, message: `Not valid YAML: ${e.message.split("\n")[0].replace(/ at line \d+.*$/, "")}` })) };
  }
  let root: unknown;
  try {
    root = doc.toJS({ maxAliasCount: 50 });
  } catch {
    return { problems: [{ level: "error", message: "Too many YAML aliases." }] };
  }

  /** Line of the key or item at `path`, else of the nearest parent that exists. */
  const lineOf = (path: Path): number | undefined => {
    let node: unknown = doc.contents;
    let at: number | undefined;
    for (const part of path) {
      if (isMap(node)) {
        const pair = node.items.find((p) => isScalar(p.key) && String(p.key.value) === String(part));
        if (!pair) break;
        at = (pair.key as { range?: [number] }).range?.[0] ?? at;
        node = pair.value;
      } else if (isSeq(node)) {
        node = node.items[Number(part)];
        at = (node as { range?: [number] } | undefined)?.range?.[0] ?? at;
      } else break;
    }
    return at === undefined ? undefined : lines.linePos(at).line;
  };
  const error = (path: Path, message: string) => void problems.push({ level: "error", line: lineOf(path), message });
  const warn = (path: Path, message: string) => void problems.push({ level: "warn", line: lineOf(path), message });

  if (!isObj(root)) return { problems: [{ level: "error", message: "The file is empty. Paste a Compose file." }] };
  for (const k of Object.keys(root)) if (!TOP_KEYS.includes(k)) error([k], WHY[k] ? `"${k}" ${WHY[k]}.` : `"${k}" is not allowed at the top level.`);

  const x: Obj = isObj(root["x-app"]) ? root["x-app"] : {};
  if (!isObj(root["x-app"])) error([], "Add an x-app section with the app's name, license, main port and smallest plan.");
  const services: Obj = isObj(root.services) ? root.services : {};
  if (!Object.keys(services).length) error(["services"], "Add at least one service.");

  const volumes: Obj = isObj(root.volumes) ? root.volumes : {};
  // what we add beside the app (web front, database) is named vps-...
  for (const [part, list] of [["services", services], ["volumes", volumes]] as const) {
    for (const name of Object.keys(list)) if (name.startsWith("vps-")) error([part, name], `"${name}": names starting with vps- are ours.`);
  }
  for (const [name, v] of Object.entries(volumes)) {
    // a volume with options can point anywhere on the server, so only plain named volumes pass
    if (v !== null && !(isObj(v) && !Object.keys(v).length)) error(["volumes", name], `Volume "${name}" must have no options.`);
  }

  const addons = Array.isArray(x.addons) ? x.addons : [];
  if (x.addons !== undefined && (!Array.isArray(x.addons) || addons.some((a) => a !== "postgres"))) error(["x-app", "addons"], 'The only add-on is "postgres".');
  const hasPostgres = addons.includes("postgres");

  // every ${...} in the file must be one of ours: Compose would otherwise fill it from the server's environment
  const variables = (value: unknown, path: Path) => {
    if (typeof value === "string") {
      for (const m of value.replaceAll("$$", "").matchAll(/\$(?:\{([^}]*)\}?|([A-Za-z_]\w*))/g)) {
        const name = m[1] ?? m[2];
        const ours = m[1] !== undefined && m[0].endsWith("}") && (name === "APP_URL" || name === "APP_DOMAIN" || name === "TIMEZONE" || /^SECRET:\w+$/.test(name) || (hasPostgres && POSTGRES_VARS.includes(name)));
        if (!ours) error(path, POSTGRES_VARS.includes(name) ? `\${${name}} needs addons: [postgres].` : `"${m[0]}" is not a variable we provide. Write $$ for a plain dollar sign.`);
      }
    } else if (Array.isArray(value)) value.forEach((v, n) => variables(v, [...path, n]));
    else if (isObj(value)) for (const [k, v] of Object.entries(value)) variables(v, [...path, k]);
  };
  variables(services, ["services"]);

  const images: string[] = [];
  const tags: Record<string, string> = {};
  const used = new Set<string>();
  for (const [name, s] of Object.entries(services)) {
    const at = (key: string): Path => ["services", name, key];
    if (!/^[a-z0-9][a-z0-9_-]*$/i.test(name)) error(["services", name], `"${name}" is not a usable service name.`);
    if (!isObj(s)) {
      error(["services", name], `Service "${name}" is empty.`);
      continue;
    }
    for (const k of Object.keys(s)) if (!SERVICE_KEYS.includes(k)) error(at(k), WHY[k] ? `"${k}" ${WHY[k]}.` : `"${k}" is not allowed.`);

    const image = typeof s.image === "string" ? s.image.trim() : "";
    if (!image || !/^[a-z0-9][\w./:@-]*$/i.test(image)) error(at("image"), `Service "${name}" needs an image.`);
    else {
      const [ref, digest] = image.split("@");
      const last = ref.slice(ref.lastIndexOf("/") + 1);
      const tag = last.includes(":") ? last.slice(last.indexOf(":") + 1) : "";
      if (!digest && (!tag || tag === "latest")) error(at("image"), `Pin "${image}" to an exact version, not ${tag ? '"latest"' : "an image with no tag"}.`);
      images.push(image);
      tags[name] = tag || digest?.slice(0, 19) || "";
    }

    const mounts = s.volumes === undefined ? [] : Array.isArray(s.volumes) ? s.volumes : [null];
    mounts.forEach((m, n) => {
      const path: Path = [...at("volumes"), n];
      let source: unknown;
      if (typeof m === "string") {
        const parts = m.split(":");
        if (parts.length < 2) return error(path, `"${m}" has no name, so its data would be lost on update. Use name:${m}.`);
        source = parts[0];
        if (parts.length > 3 || !parts[1].startsWith("/")) return error(path, `"${m}" is not a volume we understand.`);
      } else if (isObj(m) && m.type === "tmpfs") return;
      else if (isObj(m) && m.type === "volume" && Object.keys(m).every((k) => ["type", "source", "target", "read_only"].includes(k))) source = m.source;
      else return error(path, "Only named volumes are allowed here.");
      if (typeof source !== "string" || !/^[a-z0-9][\w.-]*$/i.test(source)) return error(path, `"${String(source)}" is a folder on the server. Use a named volume.`);
      if (!Object.hasOwn(volumes, source)) return error(path, `Volume "${source}" is not listed under the top-level volumes.`);
      used.add(source);
    });

    const deploy = s.deploy;
    const resources = isObj(deploy) && isObj(deploy.resources) ? deploy.resources : undefined;
    if (deploy !== undefined && !(isObj(deploy) && Object.keys(deploy).every((k) => k === "resources"))) error(at("deploy"), "Only deploy.resources is allowed.");
    else if (resources && JSON.stringify(resources).includes('"devices"')) error(at("deploy"), "Reserving devices gives the app the server's devices.");
    const limited = s.mem_limit !== undefined || (resources && isObj(resources.limits) && resources.limits.memory !== undefined);
    if (!limited) warn(["services", name], `Service "${name}" has no memory limit.`);
  }

  // ---- x-app --------------------------------------------------------------------------------

  for (const k of Object.keys(x)) if (!APP_KEYS.includes(k)) error(["x-app", k], `"x-app.${k}" is not a setting we know.`);

  const str = (key: string, max: number, required = false) => {
    const v = x[key];
    if (v === undefined || v === null || v === "") {
      if (required) error(["x-app", key], `x-app.${key} is missing.`);
      return "";
    }
    if (typeof v !== "string" || v.length > max) {
      error(["x-app", key], `x-app.${key} must be text of up to ${max} characters.`);
      return "";
    }
    return v.trim();
  };
  const link = (v: unknown, path: Path, what: string) => {
    if (typeof v === "string" && /^https?:\/\/[^\s]+$/i.test(v)) return v;
    error(path, `${what} must be a web address starting with https://.`);
    return "";
  };

  const id = str("id", 32, true);
  if (id && !/^[a-z][a-z0-9-]{1,31}$/.test(id)) error(["x-app", "id"], "x-app.id is 2-32 lowercase letters, numbers and dashes.");
  const appName = str("name", 40, true);
  const category = str("category", 30, true);
  const tagline = str("tagline", 90, true);
  const description = str("description", 600);
  const website = x.website ? link(x.website, ["x-app", "website"], "x-app.website") : "";
  const features = Array.isArray(x.features) ? x.features.filter((f): f is string => typeof f === "string" && f.length <= 120) : [];
  if (x.features !== undefined && (!Array.isArray(x.features) || features.length !== x.features.length || features.length > 10)) error(["x-app", "features"], "x-app.features is a list of up to 10 short lines.");
  const glyph = str("glyph", 20) || "box";
  if (!GLYPHS.includes(glyph)) error(["x-app", "glyph"], `x-app.glyph is one of: ${GLYPHS.join(", ")}.`);
  const color = str("color", 20) || "paper";
  if (!COLORS.includes(color)) error(["x-app", "color"], `x-app.color is one of: ${COLORS.join(", ")}.`);

  const lic: Obj = isObj(x.license) ? x.license : {};
  const licName = typeof lic.name === "string" ? lic.name.slice(0, 60) : "";
  const hosting = lic.commercialHosting === true ? "yes" : lic.commercialHosting === false ? "no" : lic.commercialHosting;
  if (!licName || !["yes", "no", "pending"].includes(String(hosting))) error(["x-app", "license"], 'x-app.license needs a name and commercialHosting: "yes", "no" or "pending".');
  else if (hosting !== "yes") warn(["x-app", "license"], "The license does not allow selling this yet, so it cannot go on sale.");
  const licUrl = isObj(x.license) ? link(lic.url, ["x-app", "license"], "x-app.license.url") : "";

  const minSize = str("minSize", 4, true);
  if (minSize && !SIZES.includes(minSize)) error(["x-app", "minSize"], `x-app.minSize is one of: ${SIZES.join(", ")}.`);

  const main: Obj = isObj(x.main) ? x.main : {};
  const service = typeof main.service === "string" ? main.service : "";
  const port = main.port;
  if (!Object.hasOwn(services, service)) error(["x-app", "main"], service ? `x-app.main.service "${service}" is not one of the services.` : "x-app.main needs the service and port that visitors reach.");
  if (!Number.isInteger(port) || (port as number) < 1 || (port as number) > 65535) error(["x-app", "main"], "x-app.main.port is a number from 1 to 65535.");

  let healthPath: string | undefined;
  if (x.health === undefined) warn(["x-app"], "No health check, so we cannot tell whether the app started.");
  else if (isObj(x.health) && typeof x.health.path === "string" && x.health.path.startsWith("/")) healthPath = x.health.path;
  else error(["x-app", "health"], "x-app.health needs a path starting with /.");

  const settings: TemplateSetting[] = [];
  if (x.settings !== undefined && !Array.isArray(x.settings)) error(["x-app", "settings"], "x-app.settings is a list.");
  (Array.isArray(x.settings) ? x.settings : []).forEach((s: unknown, n) => {
    const path: Path = ["x-app", "settings", n];
    if (!isObj(s) || typeof s.key !== "string" || !/^[A-Za-z_]\w{0,60}$/.test(s.key)) return error(path, "Each setting needs a key: the variable name the app reads.");
    if (settings.some((o) => o.key === s.key)) return error(path, `Setting "${s.key}" is listed twice.`);
    if (!SETTING_TYPES.includes(String(s.type))) return error(path, `Setting "${s.key}" needs a type: ${SETTING_TYPES.join(", ")}.`);
    const options = Array.isArray(s.options) ? s.options.map(String) : undefined;
    if (s.type === "choice" && !options?.length) return error(path, `Setting "${s.key}" needs a list of options.`);
    if (s.change !== undefined && s.change !== "restart" && s.change !== "migration") return error(path, `Setting "${s.key}": change is "restart" or "migration".`);
    settings.push({
      key: s.key,
      label: typeof s.label === "string" ? s.label.slice(0, 60) : s.key,
      type: s.type as TemplateSetting["type"],
      options,
      default: s.default === undefined ? undefined : String(s.default),
      required: s.required === true,
      change: s.change === "migration" ? "migration" : "restart",
    });
  });

  const backup: Obj = isObj(x.backup) ? x.backup : {};
  const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
  const backupVolumes = list(backup.volumes);
  const databases = list(backup.databases);
  for (const v of backupVolumes) if (!Object.hasOwn(volumes, v)) error(["x-app", "backup"], `x-app.backup names a volume "${v}" that does not exist.`);
  for (const d of databases) if (d !== "postgres" || !hasPostgres) error(["x-app", "backup"], 'x-app.backup can only list the database "postgres", with addons: [postgres].');
  if (hasPostgres && !databases.includes("postgres")) warn(["x-app", "backup"], "The database is not listed under x-app.backup.");
  for (const v of used) if (!backupVolumes.includes(v)) warn(["x-app", "backup"], `Volume "${v}" is not backed up.`);
  if (!backupVolumes.length && !databases.length) warn(["x-app"], "Nothing is backed up.");

  if (problems.some((p) => p.level === "error")) return { problems };
  const info: TemplateInfo = {
    id,
    name: appName,
    category,
    tagline,
    description,
    features,
    website,
    glyph: glyph as TemplateInfo["glyph"],
    color: color as TemplateInfo["color"],
    license: { name: licName, commercialHosting: hosting as TemplateInfo["license"]["commercialHosting"], url: licUrl },
    version: tags[service],
    minSize: minSize as TemplateInfo["minSize"],
    main: { service, port: port as number },
    healthPath,
    settings,
    addons: hasPostgres ? ["postgres"] : [],
    backup: { volumes: backupVolumes, databases: databases as "postgres"[] },
    images,
  };
  return { problems, info };
}

/** The variable names a template sets on the service visitors reach. Customers cannot override these. */
export function templateEnvKeys(text: string): string[] {
  const service = checkTemplate(text).info?.main.service;
  if (!service) return [];
  const env = (parseDocument(text, { merge: true }).toJS() as { services: Record<string, { environment?: unknown }> }).services[service].environment;
  if (Array.isArray(env)) return env.map((e) => String(e).split("=")[0]);
  return isObj(env) ? Object.keys(env) : [];
}
