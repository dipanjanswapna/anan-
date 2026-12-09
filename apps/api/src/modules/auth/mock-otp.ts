import type { OtpProvider } from "./otp-provider";
import { normalizePhoneForCompare } from "./phone";

export { normalizePhoneForCompare };

/** Seeded demo numbers. They are the only numbers a fixed test code may use. */
export const DEFAULT_MOCK_FIXED_PHONES = ["+8801700000000", "+8801700000001", "+8801700000002"];

export function parsePhoneList(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((entry) => normalizePhoneForCompare(entry))
    .filter((entry) => entry.length === 11);
}

export interface MockFixedCodeInput {
  provider: OtpProvider;
  nodeEnv?: string | null;
  phone: string;
  code: string;
  fixedCode?: string | null;
  allowedPhones?: string[] | null;
}

/**
 * True only when a development fixed code may stand in for the real one.
 * Every condition must hold: the mock provider is active, the environment is
 * not production, the code equals the configured fixed code, and the phone is
 * on the explicit test allowlist (the seeded demo numbers by default).
 */
export function mockFixedCodeApplies(input: MockFixedCodeInput): boolean {
  if (input.provider !== "mock") return false;
  if (input.nodeEnv === "production") return false;
  const fixed = (input.fixedCode ?? "").trim();
  if (!/^\d{6}$/.test(fixed)) return false;
  if (input.code !== fixed) return false;
  const allowed = input.allowedPhones ?? DEFAULT_MOCK_FIXED_PHONES;
  const phone = normalizePhoneForCompare(input.phone);
  return allowed.map(normalizePhoneForCompare).includes(phone);
}
