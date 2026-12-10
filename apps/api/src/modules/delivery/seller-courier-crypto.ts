import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Encryption for seller courier credentials.
 *
 * A seller connects their own courier account (their API key/secret). Those
 * values are secrets, so they are stored only as an AES-256-GCM encrypted
 * JSON blob. The key is derived from COURIER_CREDENTIAL_SECRET, falling back
 * to OTP_HASH_SECRET so a local checkout works without extra setup (the same
 * pattern digital codes use). Plaintext is never stored, logged or returned
 * by the API; only the list of field names that were saved is exposed.
 */
function key(): Buffer {
  const secret = process.env.COURIER_CREDENTIAL_SECRET || process.env.OTP_HASH_SECRET;
  if (!secret) throw new Error("COURIER_CREDENTIAL_SECRET or OTP_HASH_SECRET must be set before seller courier credentials can be stored.");
  return createHash("sha256").update(`anan-seller-courier:${secret}`).digest();
}

export function encryptCredentials(creds: Record<string, string>): { encrypted: string; fields: string[] } {
  const clean: Record<string, string> = {};
  for (const [name, value] of Object.entries(creds)) {
    const trimmed = String(value ?? "").trim();
    if (trimmed) clean[name] = trimmed;
  }
  const fields = Object.keys(clean).sort();
  const payload = JSON.stringify(clean);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const encrypted = Buffer.concat([cipher.update(payload, "utf8"), cipher.final()]);
  return { encrypted: Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64"), fields };
}

export function decryptCredentials(payload: string): Record<string, string> {
  if (!payload) return {};
  const raw = Buffer.from(payload, "base64");
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const data = raw.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  const parsed = JSON.parse(plain) as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(parsed)) out[name] = String(value ?? "");
  return out;
}

/** Mask a saved secret for display: first 2 + last 2 visible, rest hidden. */
export function maskSecret(value: string): string {
  if (!value) return "";
  if (value.length <= 4) return "••••";
  return `${value.slice(0, 2)}••••${value.slice(-2)}`;
}
