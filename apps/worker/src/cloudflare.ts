// The addresses of customer servers, one A record each under BASE_DOMAIN. The same Cloudflare zone holds a website and
// email records, so this only ever touches names under BASE_DOMAIN, and only records it marked as its own.

/** What a DNS provider must do. Both are safe to repeat. */
export interface Dns {
  /** the domain addresses are made under, e.g. "apps.example.com" */
  base: string;
  /** points `name` at `ip` and returns the record's id */
  upsert(name: string, ip: string): Promise<string>;
  remove(id: string): Promise<void>;
}

const MARK = "vps-hosting";
const LABEL = /^[a-z0-9-]+$/;

interface Record {
  id: string;
  name: string;
  comment?: string | null;
}

export function cloudflare(token: string, base: string, send: typeof fetch = fetch): Dns {
  if (!/^([a-z0-9-]+\.){1,}[a-z]{2,}$/.test(base)) throw new Error("BASE_DOMAIN is not a domain name.");
  const under = (name: string) => name.endsWith(`.${base}`) && LABEL.test(name.slice(0, -base.length - 1));

  async function call<T>(method: string, path: string, body?: unknown): Promise<{ status: number; result: T }> {
    const res = await send(`https://api.cloudflare.com/client/v4${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    const data = (await res.json().catch(() => null)) as { success?: boolean; result?: T; errors?: { message: string }[] } | null;
    if (res.status !== 404 && !data?.success) throw new Error(`Cloudflare ${res.status}: ${data?.errors?.map((e) => e.message).join(", ") || "no answer"}`);
    return { status: res.status, result: data?.result as T };
  }

  let zone: string | undefined;
  async function zoneId() {
    const parts = base.split(".");
    for (let i = 0; !zone && i < parts.length - 1; i++) {
      zone = (await call<{ id: string }[]>("GET", `/zones?name=${parts.slice(i).join(".")}`)).result[0]?.id;
    }
    if (!zone) throw new Error(`The Cloudflare token cannot see a zone for ${base}.`);
    return zone;
  }

  return {
    base,
    async upsert(name, ip) {
      if (!under(name)) throw new Error(`${name} is not an address under ${base}.`);
      const z = await zoneId();
      const found = (await call<Record[]>("GET", `/zones/${z}/dns_records?name=${name}`)).result;
      if (found.some((r) => r.comment !== MARK)) throw new Error(`${name} already has a record that is not ours.`);
      const record = { type: "A", name, content: ip, ttl: 60, proxied: false, comment: MARK };
      const [old] = found;
      return (await call<Record>(old ? "PUT" : "POST", `/zones/${z}/dns_records${old ? `/${old.id}` : ""}`, record)).result.id;
    },
    async remove(id) {
      const z = await zoneId();
      const got = await call<Record>("GET", `/zones/${z}/dns_records/${encodeURIComponent(id)}`);
      if (got.status === 404) return;
      if (got.result.comment !== MARK || !under(got.result.name)) throw new Error(`Record ${id} is not one of ours.`);
      await call("DELETE", `/zones/${z}/dns_records/${encodeURIComponent(id)}`);
    },
  };
}
