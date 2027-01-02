/** Shop presence: heartbeat from owner/staff panel, throttled DB writes. */
export const HEARTBEAT_MIN_INTERVAL_MS = 60_000;
export const ACTIVE_NOW_MS = 5 * 60_000;
export function shouldWriteHeartbeat(lastSeenAt: Date | null, now: Date): boolean {
  return !lastSeenAt || now.getTime() - lastSeenAt.getTime() >= HEARTBEAT_MIN_INTERVAL_MS;
}
export type PresenceLabel = { state: "active" | "today" | "away" | "vacation" | "unknown"; labelBn: string };
export function presenceLabel(lastSeenAt: Date | null, now: Date, vacation = false): PresenceLabel {
  if (vacation) return { state: "vacation", labelBn: "ছুটিতে আছেন" };
  if (!lastSeenAt) return { state: "unknown", labelBn: "সক্রিয়তার তথ্য নেই" };
  const diff = now.getTime() - lastSeenAt.getTime();
  if (diff <= ACTIVE_NOW_MS) return { state: "active", labelBn: "এখন সক্রিয়" };
  // Privacy: customers never see exact last-seen, only coarse buckets.
  if (diff <= 24 * 3600_000) return { state: "today", labelBn: "আজ সক্রিয় ছিলেন" };
  return { state: "away", labelBn: "কিছুদিন আগে সক্রিয় ছিলেন" };
}
