// What a new server is told to run: Caddy, which gets the https certificate by itself and passes visitors on to the
// app. Until templates are deployed (step 3.4) the app is a one-line page.
import { createHash } from "node:crypto";

const CADDY = "caddy:2.10.2-alpine";

/** `host` is the server's address, e.g. "name.apps.example.com". */
export function frontDoor(host: string) {
  // JSON is valid YAML, so no quoting to get wrong
  const compose = JSON.stringify(
    {
      services: {
        caddy: {
          image: CADDY,
          command: ["caddy", "reverse-proxy", "--from", host, "--to", "app:80"],
          ports: ["80:80", "443:443"],
          volumes: ["caddy-data:/data"],
          restart: "unless-stopped",
          mem_limit: "64m",
        },
        app: { image: CADDY, command: ["caddy", "respond", "--listen", ":80", "Your server is ready."], restart: "unless-stopped", mem_limit: "32m" },
      },
      // certificates are kept, so a restart does not ask for new ones
      volumes: { "caddy-data": {} },
    },
    null,
    2,
  );
  return { revision: createHash("sha256").update(compose).digest("hex").slice(0, 16), compose };
}
