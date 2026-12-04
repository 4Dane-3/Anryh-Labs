import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

// Encrypts an agency's own API keys (its ElevenLabs key) before they're stored, so a database export alone
// doesn't hand them out. AES-256-GCM with a key from CRM_SECRETS_KEY, else derived from the service role key
// (already a server-only secret). Changing that env var means agencies reconnect: old values stop decrypting.

const key = () => {
  const source = process.env.CRM_SECRETS_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!source) throw new Error("CRM_SECRETS_KEY (or SUPABASE_SERVICE_ROLE_KEY) is needed to store agency keys");
  return createHash("sha256").update(`crm-secrets:${source}`).digest();
};

/** "v1:iv.tag.ciphertext", base64url. */
export function sealSecret(plain: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return `v1:${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${data.toString("base64url")}`;
}

/** The stored value back, or null when it can't be read (the key changed): the agency reconnects. */
export function openSecret(sealed: string | null | undefined): string | null {
  const m = sealed?.match(/^v1:([\w-]+)\.([\w-]+)\.([\w-]+)$/);
  if (!m) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(m[1], "base64url"));
    decipher.setAuthTag(Buffer.from(m[2], "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(m[3], "base64url")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
