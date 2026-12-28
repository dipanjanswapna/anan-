/**
 * Report-queue triage rules (KI-029 code side).
 *
 * Priority is a deterministic sort key for the human moderation queue, not an
 * automated enforcement decision: severity of the reported reason, how long
 * the report has waited, and how many open reports target the same content.
 * The SLA targets are internal triage goals for staffing the queue; they are
 * never shown to reporters as a response-time promise.
 */

export const SOCIAL_REPORT_REASONS = [
  "SPAM",
  "HARASSMENT",
  "HATE",
  "VIOLENCE",
  "SEXUAL_CONTENT",
  "MISINFORMATION",
  "COPYRIGHT",
  "OTHER",
] as const;
export type SocialReportReasonName = (typeof SOCIAL_REPORT_REASONS)[number];

export const SOCIAL_REPORT_STATUSES = ["OPEN", "DISMISSED", "ACTION_TAKEN"] as const;
export const SOCIAL_APPEAL_STATUSES = ["OPEN", "APPROVED", "REJECTED"] as const;

const SEVERITY: Record<SocialReportReasonName, number> = {
  VIOLENCE: 10,
  SEXUAL_CONTENT: 10,
  HATE: 8,
  HARASSMENT: 8,
  MISINFORMATION: 5,
  COPYRIGHT: 4,
  SPAM: 3,
  OTHER: 3,
};

/** Internal first-review target in hours, by reported reason. */
export function moderationSlaTargetHours(reason: string | null | undefined): number {
  if (reason === "VIOLENCE" || reason === "SEXUAL_CONTENT") return 4;
  if (reason === "HATE" || reason === "HARASSMENT") return 12;
  return 48;
}

export type ModerationQueueMeta = {
  ageHours: number;
  priorityLevel: "URGENT" | "HIGH" | "NORMAL";
  priorityScore: number;
  slaTargetHours: number;
  slaBreached: boolean;
  openReportsForTarget: number;
};

export function moderationPriority(
  reason: string | null | undefined,
  createdAt: Date,
  now: Date = new Date(),
  openReportsForTarget = 1,
): ModerationQueueMeta {
  const severity = reason && reason in SEVERITY ? SEVERITY[reason as SocialReportReasonName] : 3;
  const ageHours = Math.max(0, Math.floor((now.getTime() - createdAt.getTime()) / 3_600_000));
  const slaTargetHours = moderationSlaTargetHours(reason);
  const repeats = Math.max(1, openReportsForTarget);
  // Severity dominates, waiting time breaks ties within a band, and repeat
  // reports on one target pull it up without letting volume alone outrank a
  // fresh violence report.
  const priorityScore = severity * 100 + Math.min(ageHours, 72) * 2 + (repeats - 1) * 15;
  const priorityLevel = severity >= 10 ? "URGENT" : severity >= 8 || ageHours >= slaTargetHours ? "HIGH" : "NORMAL";
  return {
    ageHours,
    priorityLevel,
    priorityScore,
    slaTargetHours,
    slaBreached: ageHours >= slaTargetHours,
    openReportsForTarget: repeats,
  };
}

/** Highest priority first; oldest first inside the same score. */
export function sortByModerationPriority<T extends { createdAt: Date; queue: ModerationQueueMeta }>(rows: T[]): T[] {
  return [...rows].sort(
    (a, b) => b.queue.priorityScore - a.queue.priorityScore || a.createdAt.getTime() - b.createdAt.getTime(),
  );
}
