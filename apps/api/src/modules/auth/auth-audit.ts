import { Logger } from "@nestjs/common";

export type AuthAuditOutcome = "success" | "failure" | "denied";

/** Keys whose values must never reach a log record. */
const SENSITIVE_KEY = /(token|secret|code|hash|password|authorization|cookie)/i;

/** Reduce a phone number to its last four digits so audit trails stay useful
 * without storing a full identifier in application logs. */
export function maskPhone(phone: string | null | undefined): string {
  if (!phone) return "unknown";
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 4) return "***";
  return `***${digits.slice(-4)}`;
}

/**
 * Emit one structured authentication audit line.
 *
 * Values for token, secret, code, hash, password, authorization and cookie
 * keys are dropped instead of being logged, so a careless caller cannot leak a
 * session token or a one-time code through the audit trail.
 */
export function auditAuth(
  logger: Logger,
  event: string,
  outcome: AuthAuditOutcome,
  details: Record<string, string | number | boolean | null | undefined> = {},
): void {
  const safe: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(details)) {
    if (value === undefined || value === null) continue;
    if (SENSITIVE_KEY.test(key)) continue;
    safe[key === "phone" ? "phoneMasked" : key] =
      key === "phone" ? maskPhone(String(value)) : value;
  }
  logger.log(JSON.stringify({ audit: "auth", event, outcome, ...safe }));
}
