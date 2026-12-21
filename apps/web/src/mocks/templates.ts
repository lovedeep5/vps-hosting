// Mock app templates. Same checks and publishing rules as the API (@vps/templates), kept in memory. Only api/ and
// the other mocks import this.
import { appFields, BUILTIN, checkTemplate, customerCatalog, movesFrom } from "@vps/templates";
import type { AdminApp, AdminAppDetail, CatalogApp, TemplateStatus, TemplateTest, TemplateVersion } from "@vps/types";
import { getAdminDb } from "./admin";
import { NotFound } from "./db";

let store: Map<string, TemplateVersion[]> | null = null;
let seq = 1;

/** The admin catalog with our shipped templates published. */
function load(now: number) {
  const apps = getAdminDb(now).apps;
  if (!store) {
    store = new Map();
    for (const a of apps) a.enabled = false;
    for (const text of BUILTIN) {
      const t = checkTemplate(text).info!;
      store.set(t.id, [{ id: `tpl_${seq++}`, number: 1, status: "published", text, updatedAt: new Date(now).toISOString(), by: "Shipped with the platform" }]);
      const a = apps.find((x) => x.id === t.id);
      if (a) Object.assign(a, appFields(t), { enabled: t.license.commercialHosting === "yes" });
    }
  }
  for (const a of apps) {
    const versions = store.get(a.id) ?? [];
    a.versions = versions.length;
    a.published = versions.find((v) => v.status === "published")?.number ?? null;
  }
  return { apps, store };
}

export const adminApps = (now: number): AdminApp[] => load(now).apps;

export const customerApps = (now: number): CatalogApp[] => customerCatalog(load(now).apps);

export function orderable(now: number, appId: string) {
  return customerApps(now).some((a) => a.id === appId && a.available);
}

function find(now: number, id: string) {
  const { apps, store } = load(now);
  const app = apps.find((a) => a.id === id);
  if (!app) throw new NotFound("That app does not exist.");
  return { app, apps, versions: store.get(id) ?? [], store };
}

const STEPS = ["Creating a server", "Installing Docker and the agent", "Installing the app", "Checking it answers over https", "Measuring memory", "Removing the server"];
/** A made-up test: it takes 18 seconds, one step each three, then passes. */
const TEST_SECONDS = 18;
const tests = new Map<string, number>();

function testOf(now: number, v: TemplateVersion): TemplateTest | undefined {
  const began = tests.get(v.id);
  if (began === undefined) return undefined;
  const seconds = Math.max(0, (now - began) / 1000);
  const done = seconds >= TEST_SECONDS;
  const at = Math.min(STEPS.length, Math.floor(seconds / 3));
  if (done && v.status === "draft") v.status = "tested";
  return {
    id: `tt_${v.id}`,
    status: done ? "passed" : "running",
    simulated: true,
    steps: STEPS.map((label, i) => ({ label, state: i < at ? "done" : i === at ? "running" : "pending" })),
    startedAt: new Date(began).toISOString(),
    ...(done ? { finishedAt: new Date(began + TEST_SECONDS * 1000).toISOString(), result: { secondsToHealthy: 142, memoryTotalMb: 962, memoryAvailableMb: 318, swapUsedMb: 0, diskFreeGb: 19, size: "1gb" } } : {}),
  };
}

export function detail(now: number, id: string): AdminAppDetail {
  const { app, versions } = find(now, id);
  return structuredClone({ app, versions: [...versions].reverse().map((v) => ({ ...v, test: testOf(now, v) })) });
}

export function testVersion(now: number, id: string): AdminAppDetail {
  const { v, appId } = version(now, id);
  if (v.status === "retired") throw new Error("A retired version cannot be tested.");
  const running = testOf(now, v);
  if (running?.status === "running") throw new Error("This version is being tested already.");
  tests.set(v.id, now);
  return detail(now, appId);
}

export function setEnabled(now: number, id: string, enabled: boolean): AdminApp[] {
  const { app, apps } = find(now, id);
  if (enabled && app.license.commercialHosting !== "yes") throw new Error(`${app.name} cannot be enabled until its license allows hosting.`);
  if (enabled && !app.published) throw new Error(`Publish a template for ${app.name} first.`);
  app.enabled = enabled;
  return structuredClone(apps);
}

const firstError = (text: string) => {
  const p = checkTemplate(text).problems.find((x) => x.level === "error");
  return p ? (p.line ? `Line ${p.line}: ${p.message}` : p.message) : null;
};

export function createApp(now: number, text: string): AdminAppDetail {
  const { apps, store } = load(now);
  const t = checkTemplate(text).info;
  if (!t) throw new Error(firstError(text) ?? "The template does not pass the checks.");
  if (t.id === "new") throw new Error('Pick another x-app.id than "new".');
  if (apps.some((a) => a.id === t.id)) throw new Error(`An app with the id ${t.id} already exists.`);
  apps.push({ id: t.id, ...appFields(t), fromPrice: apps[0]?.fromPrice ?? 0, currency: "USD", enabled: false, available: false, installs: 0, published: null, versions: 0 });
  store.set(t.id, [{ id: `tpl_${seq++}`, number: 1, status: "draft", text, updatedAt: new Date(now).toISOString(), by: "You" }]);
  return detail(now, t.id);
}

function belongs(text: string, appId: string) {
  if (!text.trim()) throw new Error("Paste a Compose file of up to 64 KB.");
  const id = checkTemplate(text).info?.id;
  if (id && id !== appId) throw new Error(`x-app.id is "${id}", but this app is "${appId}".`);
}

export function newVersion(now: number, appId: string, text: string): AdminAppDetail {
  const { versions, store } = find(now, appId);
  belongs(text, appId);
  const number = Math.max(0, ...versions.map((v) => v.number)) + 1;
  store.set(appId, [...versions, { id: `tpl_${seq++}`, number, status: "draft", text, updatedAt: new Date(now).toISOString(), by: "You" }]);
  return detail(now, appId);
}

function version(now: number, id: string) {
  const { store } = load(now);
  for (const [appId, versions] of store) {
    const v = versions.find((x) => x.id === id);
    if (v) return { v, appId, versions };
  }
  throw new NotFound("That version does not exist.");
}

export function saveVersion(now: number, id: string, text: string): AdminAppDetail {
  const { v, appId } = version(now, id);
  if (v.status !== "draft") throw new Error("Only a draft can be changed. Start a new version.");
  belongs(text, appId);
  Object.assign(v, { text, updatedAt: new Date(now).toISOString(), by: "You" });
  return detail(now, appId);
}

export function setStatus(now: number, id: string, to: TemplateStatus): AdminAppDetail {
  const { v, appId, versions } = version(now, id);
  testOf(now, v);
  if (to === "tested") throw new Error("A version is marked tested by running its test.");
  if (!movesFrom(v.status).includes(to)) throw new Error(`A ${v.status} version cannot be marked ${to}.`);
  const info = checkTemplate(v.text).info;
  if (to !== "retired" && !info) throw new Error(firstError(v.text) ?? "The template does not pass the checks.");
  if (to === "published") {
    for (const other of versions) if (other.status === "published") other.status = "retired";
    const { app } = find(now, appId);
    Object.assign(app, appFields(info!), info!.license.commercialHosting === "yes" ? {} : { enabled: false });
  }
  v.status = to;
  v.updatedAt = new Date(now).toISOString();
  return detail(now, appId);
}
