import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/** Codes are encrypted with a key derived from the deployment secret. A
 * dedicated DIGITAL_CODE_SECRET is preferred; OTP_HASH_SECRET is reused so a
 * local checkout works without extra setup. No plaintext code is ever stored. */
function key(): Buffer {
  const secret = process.env.DIGITAL_CODE_SECRET || process.env.OTP_HASH_SECRET;
  if (!secret) throw new Error("DIGITAL_CODE_SECRET or OTP_HASH_SECRET must be set before digital codes can be stored.");
  return createHash("sha256").update(`anan-digital-code:${secret}`).digest();
}

export function encryptCode(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64");
}

export function decryptCode(payload: string): string {
  const raw = Buffer.from(payload, "base64");
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const data = raw.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

export function hashCode(plain: string): string {
  return createHash("sha256").update(plain.trim().toUpperCase()).digest("hex");
}

export function maskCode(plain: string): string {
  if (plain.length <= 6) return `${plain.slice(0, 2)}••••`;
  return `${plain.slice(0, 4)}••••${plain.slice(-4)}`;
}
