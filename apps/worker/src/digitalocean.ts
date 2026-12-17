// The DigitalOcean calls we need. Every droplet carries our tag, and nothing without it is ever deleted: the
// account is shared with other work.
import { NoCapacity, type Cloud, type ServerSpec } from "./servers.ts";

export const TAG = "vps-hosting";
/** Our location codes to their datacenters, preferred first. */
const REGIONS: Record<string, string[]> = { us: ["nyc3", "nyc1", "sfo3"], eu: ["fra1", "ams3"], sg: ["sgp1"], au: ["syd1"], in: ["blr1"] };
const IMAGE = "ubuntu-24-04-x64";

interface Size {
  slug: string;
  memory: number;
  vcpus: number;
  disk: number;
  price_monthly: number;
  available: boolean;
  regions: string[];
}
interface Droplet {
  id: number;
  name: string;
  tags: string[];
  networks: { v4: { ip_address: string; type: string }[] };
}

/** The cheapest shared-CPU size that is at least what the plan promises, in the first datacenter that has one. */
export function pickSize(sizes: Size[], spec: Pick<ServerSpec, "region" | "cpu" | "memoryGb" | "diskGb">) {
  const fits = sizes
    .filter((s) => s.available && s.slug.startsWith("s-") && s.memory >= spec.memoryGb * 1024 && s.vcpus >= spec.cpu && s.disk >= spec.diskGb)
    .sort((a, b) => a.price_monthly - b.price_monthly);
  for (const region of REGIONS[spec.region] ?? []) {
    const size = fits.find((s) => s.regions.includes(region));
    if (size) return { size: size.slug, region };
  }
  return null;
}

export function digitalOcean(token: string, sshKeyId?: string): Cloud {
  async function call<T>(method: string, path: string, body?: unknown, allow: number[] = []): Promise<{ status: number; data: T }> {
    const res = await fetch(`https://api.digitalocean.com/v2${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30_000),
    });
    const data = (res.status === 204 ? null : await res.json().catch(() => null)) as T;
    if (!res.ok && !allow.includes(res.status)) throw new Error(`DigitalOcean ${method} ${path.split("?")[0]}: ${res.status} ${(data as { message?: string } | null)?.message ?? ""}`);
    return { status: res.status, data };
  }

  let network: Promise<void> | undefined;
  /** Our tag, and a firewall on it that lets in nothing but web traffic. */
  const ensureNetwork = () =>
    (network ??= (async () => {
      await call("POST", "/tags", { name: TAG }, [422]);
      const { data } = await call<{ firewalls: { name: string }[] }>("GET", "/firewalls?per_page=200");
      if (data.firewalls.some((f) => f.name === TAG)) return;
      const anywhere = { addresses: ["0.0.0.0/0", "::/0"] };
      await call("POST", "/firewalls", {
        name: TAG,
        tags: [TAG],
        inbound_rules: ["80", "443"].map((ports) => ({ protocol: "tcp", ports, sources: anywhere })),
        outbound_rules: [
          { protocol: "tcp", ports: "all", destinations: anywhere },
          { protocol: "udp", ports: "all", destinations: anywhere },
          { protocol: "icmp", destinations: anywhere },
        ],
      });
    })().catch((e) => {
      network = undefined; // try again next time
      throw e;
    }));

  return {
    async find(name) {
      const { data } = await call<{ droplets: Droplet[] }>("GET", `/droplets?tag_name=${TAG}&per_page=200`);
      const d = data.droplets.find((x) => x.name === name);
      return d ? String(d.id) : null;
    },

    async create(spec) {
      await ensureNetwork();
      const { data } = await call<{ sizes: Size[] }>("GET", "/sizes?per_page=200");
      const pick = pickSize(data.sizes, spec);
      if (!pick) throw new NoCapacity("That location has no server for this plan right now.");
      const made = await call<{ droplet: Droplet }>("POST", "/droplets", {
        name: spec.name,
        region: pick.region,
        size: pick.size,
        image: IMAGE,
        tags: [TAG],
        monitoring: true,
        backups: false,
        user_data: spec.userData,
        // without a key DigitalOcean emails a root password for every server
        ssh_keys: sshKeyId ? [Number(sshKeyId)] : [],
      });
      return String(made.data.droplet.id);
    },

    async ip(id) {
      const { data } = await call<{ droplet: Droplet }>("GET", `/droplets/${id}`);
      return data.droplet.networks.v4.find((n) => n.type === "public")?.ip_address ?? null;
    },

    async destroy(id) {
      const found = await call<{ droplet?: Droplet }>("GET", `/droplets/${id}`, undefined, [404]);
      if (found.status === 404) return;
      if (!found.data.droplet?.tags.includes(TAG)) throw new Error(`Droplet ${id} is not tagged ${TAG}; refusing to delete it.`);
      await call("DELETE", `/droplets/${id}`, undefined, [404]);
    },
  };
}
