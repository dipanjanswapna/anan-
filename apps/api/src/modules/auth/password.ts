import { randomBytes, scrypt as scryptCallback, timingSafeEqual, type ScryptOptions } from "node:crypto";
// eslint-disable-next-line @typescript-eslint/no-require-imports -- argon2 ships CommonJS without a default export
const argon2 = require("argon2") as {
  hash(password: string, options?: { type?: number; memoryCost?: number; timeCost?: number; parallelism?: number }): Promise<string>;
  verify(hash: string, password: string): Promise<boolean>;
  argon2id: number;
};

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

/**
 * Argon2id hashing for the production super-admin bootstrap. The stored
 * value starts with `$argon2id$`, and `verifyPassword` recognises it, so
 * accounts created here sign in through the same checks as scrypt accounts.
 * OWASP parameters: 64 MiB memory, 3 iterations, parallelism 4.
 */
export async function hashPasswordArgon2id(password: string): Promise<string> {
  return argon2.hash(password.normalize("NFKC"), {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 4,
  });
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (stored.startsWith("$argon2id$")) {
    try {
      return await argon2.verify(stored, password.normalize("NFKC"));
    } catch {
      return false;
    }
  }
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
  // Match the cost of the domain the caller is checking against: an Argon2id
  // row would take longer than this scrypt pass, so use Argon2id here too and
  // keep unknown-account answers at the same speed as known ones.
  if (password.length > 0) {
    const probe = await argon2.hash(password.normalize("NFKC").slice(0, 1) + "dummy-probe", {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 4,
    });
    await argon2.verify(probe, "dummy-probe-x").catch(() => false);
    return;
  }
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
