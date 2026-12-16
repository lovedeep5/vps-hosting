// Turns a `docker run` command into a template draft. What cannot be carried over safely is listed, not guessed.
import { stringify } from "yaml";

/** Splits like a shell does: quotes, backslash escapes and line continuations. */
function words(command: string): string[] {
  const out: string[] = [];
  let word = "";
  let open = false;
  let quote = "";
  const s = command.replace(/[\\`^]\r?\n/g, " ");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      if (c === quote) quote = "";
      else if (c === "\\" && quote === '"' && '"\\$`'.includes(s[i + 1] ?? " ")) word += s[++i];
      else word += c;
    } else if (c === '"' || c === "'") {
      quote = c;
      open = true;
    } else if (c === "\\" && i + 1 < s.length) {
      word += s[++i];
      open = true;
    } else if (/\s/.test(c)) {
      if (open) out.push(word);
      word = "";
      open = false;
    } else {
      word += c;
      open = true;
    }
  }
  if (quote) throw new Error("A quote is not closed.");
  if (open) out.push(word);
  return out;
}

const SILENT = new Set(["-d", "--detach", "--rm", "-i", "-t", "-it", "-ti", "--interactive", "--tty", "--init", "--read-only"]);
/** Flags that take a value, so their value is not mistaken for the image. */
const TAKES_VALUE = new Set(
  "--name -e --env -v --volume -p --publish -m --memory --restart --network --net -u --user -w --workdir -h --hostname --entrypoint --cap-add --cap-drop --device --env-file -l --label --security-opt --shm-size --mount --add-host --cpus --health-cmd --health-interval --health-retries --health-timeout --platform --pull --log-driver --log-opt --ulimit --sysctl --pid --ipc --gpus --expose --stop-timeout --dns --link --volumes-from".split(" "),
);
const SHORT = new Set(["-e", "-v", "-p", "-m", "-u", "-w", "-h", "-l"]);

/** "$$" is a plain dollar sign in Compose. */
const literal = (v: string) => v.replaceAll("$", () => "$$");

export function templateFromCommand(command: string): { text: string; ignored: string[] } {
  const all = words(command.trim().replace(/^\$\s+/, ""));
  let i = 0;
  if (all[i] === "sudo") i++;
  if (all[i++] !== "docker") throw new Error('Paste a command that starts with "docker run".');
  if (all[i] === "container") i++;
  if (all[i++] !== "run") throw new Error('Paste a command that starts with "docker run".');

  const ignored: string[] = [];
  const env: string[] = [];
  const mounts: { name: string; path: string; mode: string }[] = [];
  const service: Record<string, unknown> = {};
  let port: number | undefined;

  for (; i < all.length && all[i].startsWith("-"); i++) {
    let flag = all[i];
    let value: string | undefined;
    if (flag.startsWith("--") && flag.includes("=")) [flag, value] = [flag.slice(0, flag.indexOf("=")), flag.slice(flag.indexOf("=") + 1)];
    else if (!flag.startsWith("--") && flag.length > 2 && SHORT.has(flag.slice(0, 2))) [flag, value] = [flag.slice(0, 2), flag.slice(2)];
    if (value === undefined && TAKES_VALUE.has(flag)) value = all[++i];
    if (SILENT.has(flag) || flag === "--name" || flag === "--restart") continue;

    if (flag === "-e" || flag === "--env") {
      if (value?.includes("=")) env.push(literal(value));
      else ignored.push(`${flag} ${value}: no value given`);
    } else if (flag === "-v" || flag === "--volume") {
      const [source, path, mode = ""] = (value ?? "").split(":");
      if (!path) ignored.push(`${flag} ${value}: a volume without a name`);
      else if (/docker\.sock|^\/(etc|proc|sys|dev|root|boot)(\/|$)/.test(source) || source === "/") ignored.push(`${flag} ${value}: the app may not reach the server's files`);
      else {
        const folder = /^[./~$]/.test(source) || /^[A-Za-z]$/.test(source);
        let name = (folder ? (path.split("/").filter(Boolean).pop() ?? "data") : source).replace(/[^\w.-]/g, "-").replace(/^[^a-z0-9]+/i, "") || "data";
        while (mounts.some((m) => m.name === name && m.path !== path)) name += "-2";
        if (folder) ignored.push(`${flag} ${value}: the server folder became the named volume "${name}"`);
        mounts.push({ name, path, mode });
      }
    } else if (flag === "-p" || flag === "--publish" || flag === "--expose") {
      const inside = Number((value ?? "").split("/")[0].split(":").pop());
      if (!port && inside) port = inside;
      else ignored.push(`${flag} ${value}: only one port is public, the one in x-app.main`);
    } else if (flag === "-m" || flag === "--memory") service.mem_limit = value;
    else if (flag === "-u" || flag === "--user") service.user = value;
    else if (flag === "-w" || flag === "--workdir") service.working_dir = value;
    else if (flag === "--entrypoint") service.entrypoint = literal(value ?? "");
    else if (flag === "--shm-size") service.shm_size = value;
    else ignored.push(value === undefined ? flag : `${flag} ${value}`);
  }

  const image = all[i];
  if (!image) throw new Error("The command names no image.");
  const rest = all.slice(i + 1);
  const bare = image.split("@")[0].split("/").pop()!.split(":")[0];
  const id = bare.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/^[^a-z]+/, "").slice(0, 32) || "app";

  const doc = {
    services: {
      app: {
        image,
        ...(rest.length ? { command: rest.map(literal) } : {}),
        ...(env.length ? { environment: env } : {}),
        ...(mounts.length ? { volumes: mounts.map((m) => `${m.name}:${m.path}${m.mode === "ro" ? ":ro" : ""}`) } : {}),
        ...service,
      },
    },
    ...(mounts.length ? { volumes: Object.fromEntries(mounts.map((m) => [m.name, null])) } : {}),
    "x-app": {
      id,
      name: id.replace(/(^|-)([a-z])/g, (_, dash: string, c: string) => (dash ? " " : "") + c.toUpperCase()),
      category: "Other",
      tagline: "Say in one line what it does.",
      license: { name: "Check the licence", commercialHosting: "pending", url: "https://example.com/license" },
      main: { service: "app", port: port ?? 80 },
      health: { path: "/" },
      minSize: "1gb",
      backup: { volumes: [...new Set(mounts.map((m) => m.name))] },
    },
  };
  if (!port) ignored.push("No port was published, so x-app.main.port is a guess (80).");
  return { text: stringify(doc, { nullStr: "", lineWidth: 0 }), ignored };
}
