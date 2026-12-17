import assert from "node:assert/strict";
import { test } from "node:test";
import { BUILTIN, checkTemplate, N8N, suggest, templateEnvKeys, templateFromCommand, UPTIME_KUMA } from "../src/index.ts";

const errors = (text: string) =>
  checkTemplate(text)
    .problems.filter((p) => p.level === "error")
    .map((p) => p.message)
    .join(" | ");
/** Uptime Kuma with a line added inside its service (it becomes line 7). */
const withService = (line: string) => UPTIME_KUMA.replace("    mem_limit: 384m\n", () => `    mem_limit: 384m\n${line}\n`);

test("the shipped templates pass", () => {
  for (const text of BUILTIN) assert.equal(errors(text), "");
  const kuma = checkTemplate(UPTIME_KUMA);
  assert.deepEqual([kuma.info?.id, kuma.info?.version, kuma.info?.main.port, kuma.info?.minSize], ["uptime-kuma", "1.23.17", 3001, "1gb"]);
  assert.deepEqual(kuma.problems, []);
});

test("an image must be pinned", () => {
  for (const image of ["louislam/uptime-kuma", "louislam/uptime-kuma:latest", "registry.example.com:5000/kuma"]) {
    assert.match(errors(UPTIME_KUMA.replace("louislam/uptime-kuma:1.23.17", image)), /exact version/, image);
  }
  assert.equal(errors(UPTIME_KUMA.replace("louislam/uptime-kuma:1.23.17", "louislam/uptime-kuma@sha256:abc123")), "");
});

test("everything that reaches the server is refused, with its line", () => {
  const cases: [string, RegExp][] = [
    ["    privileged: true", /whole server/],
    ["    cap_add: [SYS_ADMIN]", /extra rights/],
    ["    devices: [/dev/sda]", /devices/],
    ["    network_mode: host", /private network/],
    ["    pid: host", /every process/],
    ['    ports: ["3001:3001"]', /only our proxy/],
    ["    build: .", /published image/],
    ["    env_file: .env", /file from the server/],
    ["    extends: { file: x.yml, service: a }", /not checked/],
    ["    security_opt: [seccomp:unconfined]", /not allowed/],
    ["    volumes_from: [other]", /not allowed/],
    ["    labels: [caddy=x]", /proxy/],
    ["    deploy: { resources: { reservations: { devices: [{ capabilities: [gpu] }] } } }", /devices/],
  ];
  for (const [line, why] of cases) {
    const problem = checkTemplate(withService(line)).problems.find((p) => p.level === "error" && why.test(p.message));
    assert.ok(problem, `${line}: ${errors(withService(line))}`);
    assert.equal(problem.line, 7, line);
  }
  for (const mount of ["/var/run/docker.sock:/var/run/docker.sock", "./data:/app/data", "/:/host", "~/x:/x", "$HOME:/x", "{ type: bind, source: /etc, target: /x }", "/app/cache", "missing:/x"]) {
    assert.notEqual(errors(UPTIME_KUMA.replace("      - data:/app/data", () => `      - ${mount}`)), "", mount);
  }
  // a named volume with options is a folder in disguise
  assert.match(errors(UPTIME_KUMA.replace("volumes:\n  data:\nx-app", "volumes:\n  data: { driver_opts: { type: none, o: bind, device: / } }\nx-app")), /no options/);
  assert.match(errors(UPTIME_KUMA.replace("x-app:", "secrets:\n  k: { file: /etc/shadow }\nx-app:")), /not allowed at the top level/);
  assert.match(errors(UPTIME_KUMA.replace("x-app:", "include: [other.yml]\nx-app:")), /not checked/);
});

test("merged keys are checked like any other", () => {
  assert.match(errors(UPTIME_KUMA.replace("    mem_limit: 384m", "    <<: { privileged: true }")), /whole server/);
});

test("only our variables, services, ports and keys", () => {
  assert.match(errors(withService("    environment: ['TOKEN=${AWS_SECRET}']")), /not a variable we provide/);
  assert.match(errors(withService("    environment: ['TOKEN=$HOME']")), /not a variable we provide/);
  assert.match(errors(withService("    environment: ['DB=${POSTGRES_HOST}']")), /needs addons/);
  assert.equal(errors(withService("    environment: ['URL=${APP_URL}', 'K=${SECRET:key}', 'PRICE=$$5']")), "");
  assert.match(errors(UPTIME_KUMA.replace("service: app", "service: web")), /not one of the services/);
  assert.match(errors(UPTIME_KUMA.replace("port: 3001", "port: 70000")), /1 to 65535/);
  assert.match(errors(UPTIME_KUMA.replace("volumes: [data]", "volumes: [other]")), /does not exist/);
  assert.match(errors(UPTIME_KUMA.replace("  minSize: 1gb", "  minSize: 1gb\n  memory: 4")), /not a setting we know/);
  assert.match(errors(UPTIME_KUMA.replace("url: https://github.com/louislam/uptime-kuma/blob/master/LICENSE", "url: javascript:alert(1)")), /web address/);
  assert.match(errors("services: [\n"), /Not valid YAML/);
  assert.match(errors(""), /empty/);
});

test("warnings do not block", () => {
  const r = checkTemplate(UPTIME_KUMA.replace("    mem_limit: 384m\n", "").replace("  health: { path: / }\n", "").replace("  backup: { volumes: [data] }\n", ""));
  assert.ok(r.info);
  const all = r.problems.map((p) => p.message).join(" | ");
  for (const want of [/memory limit/, /health check/, /not backed up/, /Nothing is backed up/]) assert.match(all, want);
});

test("a docker run command becomes a draft", () => {
  const command = [
    "docker run -d --restart=always --name kuma \\",
    "  -p 8080:3001 -v uptime-kuma:/app/data -v ./certs:/certs -v /var/run/docker.sock:/var/run/docker.sock \\",
    "  -e \"GREETING=it's \\$5\" -eA=1 --privileged --network host louislam/uptime-kuma:1.23.17",
  ].join("\n");
  const { text, ignored } = templateFromCommand(command);
  const r = checkTemplate(text);
  assert.ok(r.info, errors(text));
  assert.deepEqual([r.info.id, r.info.main.port, r.info.backup.volumes, r.info.license.commercialHosting], ["uptime-kuma", 3001, ["uptime-kuma", "certs"], "pending"]);
  assert.ok(text.includes("GREETING=it's $$5"), text);
  assert.doesNotMatch(text, /docker\.sock|privileged|network/);
  assert.equal(ignored.length, 4, ignored.join(" | "));
  assert.throws(() => templateFromCommand("docker compose up"), /docker run/);
  assert.throws(() => templateFromCommand("docker run -d"), /no image/);
});

test("the editor suggests only what fits where the cursor is", () => {
  const labels = (text: string) => suggest(text).options.map((o) => o.label);
  assert.deepEqual(labels(""), ["name", "version", "services", "volumes", "x-app"]);
  assert.ok(labels("services:\n  app:\n    ").includes("image"));
  assert.ok(!labels("services:\n  app:\n    ").includes("privileged"));
  assert.ok(labels("x-app:\n  ").includes("minSize"));
  assert.deepEqual(labels("x-app:\n  license:\n    "), ["name", "commercialHosting", "url"]);
  assert.ok(labels("x-app:\n  minSize: ").includes("1gb"));
  assert.ok(labels("services:\n  app:\n    environment:\n      URL: ${").includes("${APP_URL}"));
  assert.equal(suggest("x-app:\n  mi").length, 2);
});

test("the variables a template sets are known, so customers cannot override them", () => {
  assert.ok(templateEnvKeys(N8N).includes("N8N_ENCRYPTION_KEY"));
  assert.deepEqual(templateEnvKeys(UPTIME_KUMA), []);
});
