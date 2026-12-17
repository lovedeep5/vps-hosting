// Passwords and keys we generate for customers' apps are stored sealed (AES-256-GCM) with SECRETS_KEY. Losing that key
// loses them, so it is kept outside the database.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const keyFrom = (secret: string | undefined) => {
  if (!secret || secret.length < 32) throw new Error("SECRETS_KEY must be set, with at least 32 characters.");
  return createHash("sha256").update(secret).digest();
};

export function seal(text: string, secret: string | undefined) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFrom(secret), iv);
  const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return `v1.${Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url")}`;
}

/** Throws on a wrong key or changed data. */
export function unseal(sealed: string, secret: string | undefined) {
  const [version, data] = sealed.split(".");
  if (version !== "v1" || !data) throw new Error("Not a sealed value.");
  const raw = Buffer.from(data, "base64url");
  const decipher = createDecipheriv("aes-256-gcm", keyFrom(secret), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
}
