import { FailureCategory, FailureSeverity, RecoveryPolicy } from "./failure-classification";

export const INCIDENT_STATUSES = ["OPEN", "INVESTIGATING", "RECOVERING", "RESOLVED", "CLOSED"] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];

const SEVERITY_RANK: Record<FailureSeverity, number> = {
  [FailureSeverity.INFORMATIONAL]: 0,
  [FailureSeverity.LOW]: 1,
  [FailureSeverity.MEDIUM]: 2,
  [FailureSeverity.HIGH]: 3,
  [FailureSeverity.CRITICAL]: 4,
};

export function higherSeverity(a: FailureSeverity, b: FailureSeverity): FailureSeverity {
  return SEVERITY_RANK[a] >= SEVERITY_RANK[b] ? a : b;
}

export function isTerminalIncidentStatus(status: IncidentStatus): boolean {
  return status === "RESOLVED" || status === "CLOSED";
}

const ALLOWED_TRANSITIONS: Record<IncidentStatus, IncidentStatus[]> = {
  OPEN: ["INVESTIGATING", "RECOVERING", "RESOLVED", "CLOSED"],
  INVESTIGATING: ["RECOVERING", "RESOLVED", "CLOSED"],
  RECOVERING: ["INVESTIGATING", "RESOLVED", "CLOSED"],
  RESOLVED: ["CLOSED", "OPEN"],
  CLOSED: ["OPEN"],
};

export function canTransitionIncident(from: IncidentStatus, to: IncidentStatus): boolean {
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Build a stable correlation key so repeated failures of the same operation
 * update one incident instead of creating a new one for every attempt.
 */
export function incidentKey(input: {
  category: FailureCategory | string;
  errorCode?: string;
  subsystem?: string;
  relatedEntityType?: string;
  relatedEntityId?: string;
  provider?: string;
}): string {
  const parts = [
    input.category,
    input.errorCode ?? "UNKNOWN",
    input.subsystem ?? "core",
    input.relatedEntityType ?? "none",
    input.relatedEntityId ?? "none",
    input.provider ?? "none",
  ].map((part) => String(part).trim().toLowerCase().replace(/[^a-z0-9:_-]+/g, "-"));
  return parts.join(":");
}

/**
 * Remove stack traces, bearer tokens, secrets and long payloads from an error
 * message before it is stored or shown to an operator.
 */
export function sanitizeIncidentMessage(message: string | undefined | null): string {
  if (!message) return "";
  const lines = String(message)
    .split(/\r?\n/)
    .filter((line) => !/stack/i.test(line));
  let text = lines.join(" ");
  text = text
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [redacted]")
    .replace(/(password|passwd|secret|token|api[_-]?key|authorization)\s*[:=]\s*(?!Bearer\s+\[redacted\])\S+/gi, "$1=[redacted]")
    .replace(/\b[A-Fa-f0-9]{32,}\b/g, "[redacted]")
    .replace(/\s+/g, " ")
    .trim();
  return text.slice(0, 500);
}

export function shouldEscalateIncident(input: {
  severity: FailureSeverity;
  attemptCount: number;
  ageMinutes: number;
  recoveryPolicy?: RecoveryPolicy | string;
  financialExposure?: boolean;
}): boolean {
  if (input.severity === FailureSeverity.CRITICAL) return true;
  if (input.financialExposure) return true;
  if (input.recoveryPolicy === RecoveryPolicy.MANUAL_APPROVAL_REQUIRED) return true;
  if (input.attemptCount >= 5) return true;
  if (input.severity === FailureSeverity.HIGH && input.ageMinutes >= 30) return true;
  return false;
}

export function nextRecoveryState(input: {
  current: string;
  outcome: "RETRY_SCHEDULED" | "RECOVERED" | "FAILED" | "MANUAL_REQUIRED";
}): string {
  if (input.outcome === "RECOVERED") return "RECOVERED";
  if (input.outcome === "MANUAL_REQUIRED") return "MANUAL_REQUIRED";
  if (input.outcome === "RETRY_SCHEDULED") return "RETRYING";
  return input.current === "NONE" ? "FAILED" : input.current;
}
