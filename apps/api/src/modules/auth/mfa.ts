import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * TOTP (RFC 6238) second factor for administrator accounts.
 *
 * The secret is generated here, encrypted with AES-256-GCM under a key derived
 * from the deployment secret (MFA_ENCRYPTION_SECRET, falling back to
 * OTP_HASH_SECRET so a local checkout works without extra setup), and stored
 * only in encrypted form in `User.mfaSecret`. A deployment that sets neither
 * secret cannot enrol or verify TOTP, and the login flow then falls back to
 * the phone-OTP challenge that already exists.
 *
 * Verification accepts a ±1 step window for clock skew. Codes are 6 digits
 * with a 30-second step and SHA-1, matching every common authenticator app.
 */

const PERIOD_SECONDS = 30;
const DIGITS = 6;
const KEY_VERSION = "v1"; // payload prefix: v1.<iv>.<tag>.<ciphertext>, all base64url

function encryptionKey(): Buffer {
  const secret = process.env.MFA_ENCRYPTION_SECRET || process.env.OTP_HASH_SECRET;
  if (!secret) {
    throw new Error("MFA_ENCRYPTION_SECRET or OTP_HASH_SECRET must be set before TOTP secrets can be stored.");
  }
  return createHash("sha256").update(`anan-admin-mfa:${secret}`).digest();
}

/** Whether this deployment can encrypt and decrypt TOTP secrets. */
export function mfaCryptoAvailable(): boolean {
  return Boolean(process.env.MFA_ENCRYPTION_SECRET || process.env.OTP_HASH_SECRET);
}

/**
 * Same question for code that holds a ConfigService (the login services).
 * In production both sources agree (Nest loads .env into process.env through
 * ConfigModule), but consulting ConfigService too keeps the fail-closed rule
 * working when a value is injected only through configuration.
 */
export function mfaSecretConfigured(configGet?: (key: string) => string | undefined): boolean {
  if (mfaCryptoAvailable()) return true;
  if (!configGet) return false;
  return Boolean(configGet("MFA_ENCRYPTION_SECRET") || configGet("OTP_HASH_SECRET"));
}

export function encryptTotpSecret(secretBase32: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(secretBase32, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    KEY_VERSION,
    iv.toString("base64url"),
    tag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(".");
}

export function decryptTotpSecret(payload: string): string {
  const [version, ivB64, tagB64, dataB64] = payload.split(".");
  if (version !== KEY_VERSION || !ivB64 || !tagB64 || !dataB64) {
    throw new Error("Stored MFA secret has an unsupported format.");
  }
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivB64, "base64url"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

/** 160-bit random secret, base32-encoded for authenticator apps. */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

function base32Encode(buffer: Buffer): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += alphabet[(value << (5 - bits)) & 31];
  return output;
}

export function base32Decode(input: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const cleaned = input.toUpperCase().replace(/=+$/, "").replace(/\s/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of cleaned) {
    const index = alphabet.indexOf(char);
    if (index < 0) throw new Error("Invalid base32 character in MFA secret.");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function hotp(secret: Buffer, counter: number): string {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", secret).update(message).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(binary % 10 ** DIGITS).padStart(DIGITS, "0");
}

/** Current 6-digit code for a plaintext base32 secret. Exposed for tests and enrolment checks. */
export function totpCode(secretBase32: string, at: Date = new Date()): string {
  const counter = Math.floor(at.getTime() / 1000 / PERIOD_SECONDS);
  return hotp(base32Decode(secretBase32), counter);
}

/**
 * Constant-time comparison against the current step and its neighbours.
 * Codes are compared after stripping spaces so users may paste "123 456".
 */
export function verifyTotp(secretBase32: string, code: string, at: Date = new Date()): boolean {
  const candidate = code.replace(/\D/g, "");
  if (candidate.length !== DIGITS) return false;
  let secret: Buffer;
  try {
    secret = base32Decode(secretBase32);
  } catch {
    return false;
  }
  const counter = Math.floor(at.getTime() / 1000 / PERIOD_SECONDS);
  const candidateBuffer = Buffer.from(candidate);
  for (const offset of [-1, 0, 1]) {
    const expected = hotp(secret, counter + offset);
    if (timingSafeEqual(Buffer.from(expected), candidateBuffer)) return true;
  }
  return false;
}

/** otpauth:// URI for authenticator apps. The label is shown in the app list. */
export function totpOtpAuthUri(secretBase32: string, accountLabel: string, issuer = "ANAN"): string {
  const label = encodeURIComponent(accountLabel);
  return `otpauth://totp/${issuer}:${label}?secret=${secretBase32}&issuer=${encodeURIComponent(issuer)}&digits=${DIGITS}&period=${PERIOD_SECONDS}`;
}

/**
 * Recovery codes: 10 codes of 8 characters (XXXX-XXXX). Only SHA-256 hashes
 * are stored, one per line as `hash:usedAtIso?`. A code is single-use.
 */
export function generateRecoveryCodes(count = 10): string[] {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    let code = "";
    for (let j = 0; j < 8; j++) {
      code += alphabet[randomBytes(1)[0] % alphabet.length];
    }
    codes.push(`${code.slice(0, 4)}-${code.slice(4)}`);
  }
  return codes;
}

export function hashRecoveryCode(code: string): string {
  return createHash("sha256").update(code.replace(/-/g, "").trim().toUpperCase()).digest("hex");
}

export type RecoveryCodeEntry = { hash: string; usedAt: Date | null };

export function serializeRecoveryCodes(entries: RecoveryCodeEntry[]): string {
  return entries.map((entry) => (entry.usedAt ? `${entry.hash}:${entry.usedAt.toISOString()}` : entry.hash)).join("\n");
}

export function parseRecoveryCodes(serialized: string | null | undefined): RecoveryCodeEntry[] {
  if (!serialized) return [];
  return serialized
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const separator = line.indexOf(":");
      if (separator < 0) return { hash: line, usedAt: null };
      const usedAt = new Date(line.slice(separator + 1));
      return { hash: line.slice(0, separator), usedAt: Number.isNaN(usedAt.getTime()) ? null : usedAt };
    });
}
