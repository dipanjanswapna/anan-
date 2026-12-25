/**
 * Filtering rules for the Admin seller courier account approval queue.
 *
 * Pure functions only: the service loads rows and these decide which of them a
 * given filter shows. That keeps the queue's meaning in one tested place,
 * because two of the tabs do not map to a single stored column:
 *
 * - "Correction requested" is not an approval status. A correction request
 *   keeps the account PENDING and records a CORRECTION_REQUESTED history row,
 *   so the tab means "PENDING and the last review asked for a correction".
 * - Search matches the seller store name, the seller id, the provider code and
 *   the account label. It is case-insensitive and ignores surrounding spaces.
 */

export const ACCOUNT_QUEUE_STATUSES = [
  "ALL",
  "PENDING",
  "APPROVED",
  "REJECTED",
  "SUSPENDED",
  "CORRECTION_REQUESTED",
] as const;

export type AccountQueueStatus = (typeof ACCOUNT_QUEUE_STATUSES)[number];

/** Unknown or empty input falls back to ALL, never to a narrower list. */
export function parseQueueStatus(value: unknown): AccountQueueStatus {
  const text = String(value ?? "").trim().toUpperCase();
  return (ACCOUNT_QUEUE_STATUSES as readonly string[]).includes(text) ? (text as AccountQueueStatus) : "ALL";
}

/** Query string for the database step. Null means "no status restriction". */
export function databaseApprovalFilter(status: AccountQueueStatus): "PENDING" | "APPROVED" | "REJECTED" | "SUSPENDED" | null {
  if (status === "ALL") return null;
  // A correction request always leaves the account PENDING.
  if (status === "CORRECTION_REQUESTED") return "PENDING";
  return status;
}

export type QueueRow = {
  sellerId: string;
  storeName: string;
  provider: string;
  label: string;
  approvalStatus: string;
  history: Array<{ action: string }>;
};

export function hasCorrectionRequest(row: QueueRow): boolean {
  return row.approvalStatus === "PENDING" && row.history[0]?.action === "CORRECTION_REQUESTED";
}

export function matchesQueueStatus(row: QueueRow, status: AccountQueueStatus): boolean {
  if (status === "ALL") return true;
  if (status === "CORRECTION_REQUESTED") return hasCorrectionRequest(row);
  return row.approvalStatus === status;
}

export function matchesQueueSearch(row: QueueRow, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [row.storeName, row.sellerId, row.provider, row.label]
    .some((value) => String(value ?? "").toLowerCase().includes(needle));
}

/** Both filters at once: the tab decides the status, the box decides the text. */
export function matchesQueueFilter(row: QueueRow, filter: { status: AccountQueueStatus; q?: string }): boolean {
  return matchesQueueStatus(row, filter.status) && matchesQueueSearch(row, filter.q ?? "");
}
