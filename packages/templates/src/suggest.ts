// What the template editor offers while typing. The lists are the checker's own, so it only suggests what would pass.
import { APP_KEYS, COLORS, GLYPHS, POSTGRES_VARS, SERVICE_KEYS, SETTING_TYPES, SIZES, TOP_KEYS } from "./check.ts";

export interface Suggestion {
  label: string;
  /** what is typed in; defaults to the label */
  insert?: string;
  detail?: string;
}

/** Keys that open a block: completing one moves to the next line, indented. */
const BLOCKS = ["services", "volumes", "x-app", "environment", "healthcheck", "deploy", "license", "settings", "backup", "features", "depends_on"];

const NESTED: Record<string, string[]> = {
  license: ["name", "commercialHosting", "url"],
  main: ["service", "port"],
  health: ["path"],
  backup: ["volumes", "databases"],
  settings: ["key", "label", "type", "options", "default", "required", "change"],
  healthcheck: ["test", "interval", "timeout", "retries", "start_period"],
  deploy: ["resources"],
};

const VALUES: Record<string, string[]> = {
  color: COLORS,
  glyph: GLYPHS,
  minSize: SIZES,
  commercialHosting: ['"yes"', "pending", '"no"'],
  type: SETTING_TYPES,
  change: ["restart", "migration"],
  restart: ["unless-stopped", "always", "on-failure", '"no"'],
  required: ["true", "false"],
  addons: ["[postgres]"],
  databases: ["[postgres]"],
};

const indentOf = (line: string) => line.length - line.replace(/^[\s-]+/, "").length;

/** The keys above the last line that it sits inside, outermost first. */
function parents(lines: string[]) {
  const path: string[] = [];
  let indent = indentOf(lines[lines.length - 1]);
  for (let n = lines.length - 2; n >= 0 && indent > 0; n--) {
    const m = /^[\s-]*([\w.-]+):/.exec(lines[n]);
    if (!m || indentOf(lines[n]) >= indent) continue;
    path.unshift(m[1]);
    indent = indentOf(lines[n]);
  }
  return path;
}

/** `before` is the file up to the cursor. `length` is how many characters before the cursor the choice replaces. */
export function suggest(before: string): { length: number; options: Suggestion[] } {
  const none = { length: 0, options: [] };
  const lines = before.split("\n");
  const line = lines[lines.length - 1];
  if (/^\s*#/.test(line)) return none;

  const variable = /\$(\{[\w:]*)?$/.exec(line);
  if (variable) {
    const names = ["APP_URL", "APP_DOMAIN", "TIMEZONE", "SECRET:name", ...POSTGRES_VARS];
    return { length: variable[0].length, options: names.map((n) => ({ label: `\${${n}}`, detail: n.startsWith("POSTGRES") ? "needs addons: [postgres]" : "filled in by us" })) };
  }

  const value = /^[\s-]*([\w.-]+):\s+([^\s#]*)$/.exec(line);
  if (value) return { length: value[2].length, options: (VALUES[value[1]] ?? []).map((label) => ({ label })) };

  const key = /^([\s-]*)([\w-]*)$/.exec(line);
  if (!key) return none;
  const path = parents(lines);
  const last = path[path.length - 1];
  const keys =
    path.length === 0 ? TOP_KEYS
    : path[0] === "services" && path.length === 2 ? SERVICE_KEYS
    : path[0] === "x-app" && path.length === 1 ? APP_KEYS
    : (NESTED[last] ?? []);
  const inner = `\n${" ".repeat(key[1].length + 2)}`;
  return { length: key[2].length, options: keys.map((label) => ({ label, insert: BLOCKS.includes(label) ? `${label}:${inner}` : `${label}: ` })) };
}
