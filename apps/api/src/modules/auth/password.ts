import { randomBytes, scrypt as scryptCallback, timingSafeEqual, type ScryptOptions } from "node:crypto";

/** Promise wrapper: the promisified overload drops the options argument. */
function scrypt(password: string, salt: Buffer, keyLength: number, options: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, keyLength, options, (error, derived) => {
      if (error) reject(error);
      else resolve(derived);
    });
  });
}

/**
 * Password hashing for administrator accounts.
 *
 * Uses Node's built-in scrypt (memory-hard, no native module to compile, so it
 * works on every deploy target). The stored format is
 * `scrypt$N$r$p$saltBase64$hashBase64`, which keeps the parameters with the
 * hash so they can be raised later without breaking old passwords.
 * Argon2id was preferred by the request, but it needs an extra native
 * dependency; scrypt is the closest built-in equivalent. Swap the two
 * functions below when an Argon2id binding is added — the call sites do not
 * change.
 */
const N = 16384;
const R = 8;
const P = 1;
const KEY_LENGTH = 32;
const SALT_LENGTH = 16;

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 200;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LENGTH);
  const key = await scrypt(password.normalize("NFKC"), salt, KEY_LENGTH, { N, r: R, p: P });
  return ["scrypt", N, R, P, salt.toString("base64"), key.toString("base64")].join("$");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, n, r, p, saltBase64, hashBase64] = parts;
  const salt = Buffer.from(saltBase64, "base64");
  const expected = Buffer.from(hashBase64, "base64");
  if (!salt.length || !expected.length) return false;
  const params = { N: Number(n), r: Number(r), p: Number(p) };
  if (!Number.isFinite(params.N) || !Number.isFinite(params.r) || !Number.isFinite(params.p)) return false;
  const actual = await scrypt(password.normalize("NFKC"), salt, expected.length, params);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Burn the same work as a real check so a missing account is not faster. */
export async function verifyDummyPassword(password: string): Promise<void> {
  await scrypt(password.normalize("NFKC"), Buffer.alloc(SALT_LENGTH, 7), KEY_LENGTH, { N, r: R, p: P });
}

export interface PasswordProblem {
  ok: false;
  message: string;
}

export type PasswordCheck = { ok: true } | PasswordProblem;

/**
 * Administrator password policy: long, mixed and not derived from the email.
 * The message is safe to show to the operator who is setting the password.
 */
export function checkPasswordStrength(password: string, email?: string): PasswordCheck {
  if (password.length < PASSWORD_MIN_LENGTH) {
    return { ok: false, message: `Use at least ${PASSWORD_MIN_LENGTH} characters.` };
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return { ok: false, message: `Use at most ${PASSWORD_MAX_LENGTH} characters.` };
  }
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password)) {
    return { ok: false, message: "Use both upper-case and lower-case letters." };
  }
  if (!/\d/.test(password)) return { ok: false, message: "Add at least one number." };
  if (!/[^A-Za-z0-9]/.test(password)) return { ok: false, message: "Add at least one symbol." };
  const local = (email ?? "").split("@")[0].toLowerCase();
  if (local.length >= 4 && password.toLowerCase().includes(local)) {
    return { ok: false, message: "Do not use the email name inside the password." };
  }
  if (/^(password|admin|anan|qwerty|123456)/i.test(password)) {
    return { ok: false, message: "Choose a less predictable password." };
  }
  return { ok: true };
}
