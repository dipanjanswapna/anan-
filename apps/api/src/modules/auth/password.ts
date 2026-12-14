import { randomBytes, timingSafeEqual } from "node:crypto";
// eslint-disable-next-line @typescript-eslint/no-require-imports -- argon2 ships CommonJS without a default export
const argon2 = require("argon2") as {
  hash(password: string, options?: { type?: number; memoryCost?: number; timeCost?: number; parallelism?: number }): Promise<string>;
  verify(hash: string, password: string): Promise<boolean>;
  argon2id: number;
};

/** Legacy scrypt rows still verify (existing passwords keep working). */
function scryptLegacy(password: string, salt: Buffer, keyLength: number, options: { N: number; r: number; p: number }): Promise<Buffer> {
  const { scrypt } = require("node:crypto") as typeof import("node:crypto");
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keyLength, options, (error, derived) => {
      if (error) reject(error);
      else resolve(derived);
    });
  });
}

/**
 * Password hashing (OWASP-recommended Argon2id: 64 MiB memory, 3 iterations,
 * parallelism 4). Every new password — customer, seller, staff and admin —
 * is written with `hashPassword`, which now produces Argon2id. The legacy
 * scrypt format (`scrypt$N$r$p$salt$hash`) still verifies so no existing
 * sign-in breaks; on the next successful sign-in the hash is transparently
 * upgraded (see `passwordNeedsUpgrade`).
 */
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 200;

export async function hashPassword(password: string): Promise<string> {
  return hashPasswordArgon2id(password);
}

/** True for a legacy scrypt row (or an Argon2id row with weak parameters). */
export function passwordNeedsUpgrade(stored: string): boolean {
  if (stored.startsWith("$argon2id$")) {
    const match = stored.match(/^\$argon2id\$v=\d+\$m=(\d+),t=(\d+),p=(\d+)\$/);
    if (!match) return false;
    const [, m, t] = match;
    return Number(m) < 65536 || Number(t) < 3;
  }
  return stored.startsWith("scrypt$");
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
  const actual = await scryptLegacy(password.normalize("NFKC"), salt, expected.length, params);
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
  await scryptLegacy(password.normalize("NFKC"), Buffer.alloc(16, 7), 32, { N: 16384, r: 8, p: 1 });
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
