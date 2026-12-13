import { createHash } from "node:crypto";

/**
 * The six Bangladesh couriers RouteXpress unifies, plus the env-var names that
 * hold each one's credentials.
 *
 * Credentials deliberately stay out of the database. An Admin sees only whether
 * the env vars are set (`hasCredentials`), turns a courier on or off, and saves
 * the pickup store it ships from. Rotating a key means editing the server env,
 * which is the same rule the OTP and payment secrets already follow.
 */

export const COURIER_PROVIDERS = ["STEADFAST", "PATHAO", "REDX", "CARRYBEE", "PAPERFLY", "ECOURIER"] as const;
export type CourierProvider = (typeof COURIER_PROVIDERS)[number];

export const COURIER_LABELS: Record<CourierProvider, string> = {
  STEADFAST: "Steadfast",
  PATHAO: "Pathao",
  REDX: "REDX",
  CARRYBEE: "CarryBee",
  PAPERFLY: "PaperFly",
  ECOURIER: "EcoCourier",
};

export const COURIER_SLUGS: Record<CourierProvider, string> = {
  STEADFAST: "steadfast",
  PATHAO: "pathao",
  REDX: "redx",
  CARRYBEE: "carrybee",
  PAPERFLY: "paperfly",
  ECOURIER: "ecourier",
};

export function parseProvider(value: unknown): CourierProvider | null {
  const text = String(value ?? "").trim().toUpperCase();
  return (COURIER_PROVIDERS as readonly string[]).includes(text) ? (text as CourierProvider) : null;
}

/** Env names per provider, in the exact spelling the RouteXpress config uses. */
export const COURIER_ENV_VARS: Record<CourierProvider, string[]> = {
  STEADFAST: ["STEADFAST_API_KEY", "STEADFAST_API_SECRET"],
  PATHAO: ["PATHAO_API_KEY", "PATHAO_API_SECRET", "PATHAO_USERNAME", "PATHAO_PASSWORD"],
  REDX: ["REDX_API_KEY", "REDX_ENVIRONMENT"],
  CARRYBEE: ["CARRYBEE_CLIENT_ID", "CARRYBEE_CLIENT_SECRET", "CARRYBEE_CLIENT_CONTEXT"],
  PAPERFLY: ["PAPERFLY_USERNAME", "PAPERFLY_PASSWORD", "PAPERFLY_API_KEY"],
  ECOURIER: ["ECOURIER_API_KEY", "ECOURIER_API_SECRET", "ECOURIER_USER_ID"],
};

export type CourierCredentials = Record<string, string>;

/** Read one provider's credentials from the server env. Empty means unset. */
export function readCredentials(provider: CourierProvider): CourierCredentials {
  const out: CourierCredentials = {};
  for (const name of COURIER_ENV_VARS[provider]) out[name] = (process.env[name] ?? "").trim();
  return out;
}

export function hasCredentials(provider: CourierProvider): boolean {
  return COURIER_ENV_VARS[provider].every((name) => (process.env[name] ?? "").trim().length > 0);
}

/** Which providers can be switched on right now: credentials present in env. */
export function credentialStatus(): Record<CourierProvider, boolean> {
  return Object.fromEntries(COURIER_PROVIDERS.map((p) => [p, hasCredentials(p)])) as Record<CourierProvider, boolean>;
}

/** Constant-time compare, length first so the secret itself never leaks in logs. */
export function secretMatches(supplied: string | undefined, expected: string): boolean {
  if (!expected) return false;
  if (supplied === undefined || supplied.length !== expected.length) return false;
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** True only for a database unique-constraint violation (Prisma P2002). */
export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}

/** Stable short hash for webhook dedupe keys and audit metadata. */
export function shortHash(...parts: string[]): string {
  return createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 40);
}

/** Digits only, reduced to the local 11-digit form when possible (01XXXXXXXXX). */
export function normalizeBdPhone(value: unknown): string {
  const digits = String(value ?? "").replace(/[^0-9]/g, "");
  if (digits.length > 11 && digits.startsWith("880")) return `0${digits.slice(3)}`;
  return digits;
}

/** Taka amount (number or string) to paisa, or null when it cannot be read. */
export function takaToPaisa(value: unknown): bigint | null {
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0) return null;
    return BigInt(Math.round(value * 100));
  }
  const text = String(value ?? "").replace(/[,\\sTk\u09F3]/gi, "");
  if (!/^\\d+(\\.\\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

/** Paisa to a plain taka number, for courier payloads that want taka. */
export function paisaToTaka(paisa: bigint): number {
  return Number(paisa) / 100;
}
