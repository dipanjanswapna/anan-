/**
 * Reading, filtering and validating the Admin courier screens.
 *
 * The pages in `admin-courier-permissions.tsx` and `admin-courier-approvals.tsx`
 * only draw what these functions decide: which message an HTTP status turns
 * into, whether a review needs a reason, which actions fit the account's
 * current approval state, which rows a tab shows, and how an identifier is
 * masked. Keeping that here makes it testable without a browser and keeps one
 * rule in one place.
 *
 * Nothing here reads a credential: the API never sends one, and the only
 * identifier shown is a masked database id.
 */

// ------------------------------------------------------------------ types

export type GlobalPermissionView = {
  allowSellerOwnCredentials: boolean;
  allowSellerCourierConnection: boolean;
  requireAdminApproval: boolean;
  allowAutoApproval: boolean;
  allowSellerDisconnect: boolean;
  allowSellerSwitching: boolean;
  allowCentralFallback: boolean;
  allowSellerBulkBooking: boolean;
};

export type ProviderPermissionRow = {
  provider: string;
  allowSellerOwnCredentials: boolean;
  note: string | null;
  updatedAt: string | null;
  /** Recorded only when the API can name the Admin who last changed it. */
  updatedByName?: string | null;
};

export type SellerPermissionOverride = {
  sellerId: string;
  storeName: string;
  sellerStatus: string | null;
  allowOwnCredentials: boolean | null;
  allowCentralFallback: boolean | null;
  allowedProviders: string[];
  dailyShipmentLimit: number | null;
  note: string | null;
  updatedByUserId?: string | null;
  updatedAt: string;
};

export type PermissionsPayload = {
  global: GlobalPermissionView;
  globalNote: string | null;
  globalUpdatedAt: string | null;
  globalUpdatedByName?: string | null;
  providers: ProviderPermissionRow[];
  sellerOverrides: SellerPermissionOverride[];
};

export type ReviewAction = "APPROVE" | "REJECT" | "SUSPEND" | "REINSTATE" | "REQUEST_CORRECTION";

export type ApprovalStatus = "PENDING" | "APPROVED" | "REJECTED" | "SUSPENDED";

export type ReviewHistoryRow = {
  id: string;
  action: string;
  actorRole: string;
  actorName: string | null;
  note: string | null;
  createdAt: string;
};

export type SellerCourierAccountRow = {
  id: string;
  sellerId: string;
  storeName: string;
  provider: string;
  label: string;
  approvalStatus: ApprovalStatus;
  connectionStatus: string;
  isActive: boolean;
  hasCredentials: boolean;
  configuredFields: string[];
  lastTestedAt: string | null;
  lastTestError: string | null;
  submittedAt: string | null;
  approvedAt: string | null;
  suspendedAt: string | null;
  reviewNote: string | null;
  lastReviewedAt: string | null;
  reviewerName: string | null;
  pickup: { id: string; label: string; addressLine: string; area: string | null; district: string | null; division: string | null } | null;
  shipmentCount: number;
  history: ReviewHistoryRow[];
};

export type AccountsPayload = { pendingCount: number; total: number; accounts: SellerCourierAccountRow[] };

// ---------------------------------------------------------------- loading

/** Reject a payload the page cannot draw instead of showing half a screen. */
export function parsePermissionsPayload(payload: unknown): PermissionsPayload {
  const body = payload as Partial<PermissionsPayload> | null;
  if (!body || typeof body !== "object" || !body.global || !Array.isArray(body.providers)) {
    throw new Error("The delivery permission reply was not in the expected shape.");
  }
  const global = body.global as GlobalPermissionView;
  if (typeof global.allowSellerOwnCredentials !== "boolean") {
    throw new Error("The delivery permission reply was not in the expected shape.");
  }
  return {
    global,
    globalNote: body.globalNote ?? null,
    globalUpdatedAt: body.globalUpdatedAt ?? null,
    globalUpdatedByName: body.globalUpdatedByName ?? null,
    providers: body.providers.map((row) => ({
      provider: String(row.provider ?? ""),
      allowSellerOwnCredentials: row.allowSellerOwnCredentials === true,
      note: row.note ?? null,
      updatedAt: row.updatedAt ?? null,
      updatedByName: row.updatedByName ?? null,
    })),
    sellerOverrides: Array.isArray(body.sellerOverrides)
      ? body.sellerOverrides.map((row) => ({
          sellerId: String(row?.sellerId ?? ""),
          storeName: String(row?.storeName ?? ""),
          sellerStatus: row?.sellerStatus ?? null,
          allowOwnCredentials: row?.allowOwnCredentials ?? null,
          allowCentralFallback: row?.allowCentralFallback ?? null,
          allowedProviders: Array.isArray(row?.allowedProviders) ? row.allowedProviders.map((value) => String(value)) : [],
          dailyShipmentLimit:
            typeof row?.dailyShipmentLimit === "number" ? row.dailyShipmentLimit : null,
          note: row?.note ?? null,
          updatedByUserId: row?.updatedByUserId ?? null,
          updatedAt: String(row?.updatedAt ?? ""),
        }))
      : [],
  };
}

export function parseAccountsPayload(payload: unknown): AccountsPayload {
  const body = payload as Partial<AccountsPayload> | null;
  if (!body || typeof body !== "object" || !Array.isArray(body.accounts)) {
    throw new Error("The seller account reply was not in the expected shape.");
  }
  return {
    pendingCount: Number(body.pendingCount ?? 0),
    total: Number(body.total ?? body.accounts.length),
    accounts: body.accounts.map((row) => ({
      ...row,
      history: Array.isArray(row.history) ? row.history : [],
      configuredFields: Array.isArray(row.configuredFields) ? row.configuredFields : [],
    })),
  };
}

export type ApiFailureKind = "session" | "forbidden" | "notfound" | "conflict" | "invalid" | "server" | "network";

export type ApiFailure = { kind: ApiFailureKind; message: string };

/**
 * One place that turns an HTTP status and the API body into a message the
 * Admin can act on. 401 sends the page to the sign-in screen; every other
 * failure stays on screen. The typed code is kept when the API sends one.
 */
export function apiFailure(status: number, payload: unknown): ApiFailure {
  const body = payload as { message?: unknown; code?: unknown } | null;
  const rawMessage = typeof body?.message === "string" ? body.message : "";
  const code = typeof body?.code === "string" ? body.code : "";
  const suffix = code && !rawMessage.includes(code) ? ` (${code})` : "";
  if (status === 401) {
    return { kind: "session", message: rawMessage || "Your Admin session ended. Sign in again." };
  }
  if (status === 403) {
    return {
      kind: "forbidden",
      message: `${rawMessage || "You do not have permission to change delivery settings."}${suffix}`,
    };
  }
  if (status === 404) return { kind: "notfound", message: `${rawMessage || "That item no longer exists."}${suffix}` };
  if (status === 409) return { kind: "conflict", message: `${rawMessage || "Someone changed this first. Reload and try again."}${suffix}` };
  if (status === 422) return { kind: "invalid", message: `${rawMessage || "Some values are not valid."}${suffix}` };
  if (status === 0) return { kind: "network", message: "The Admin service did not answer. Check your connection and try again." };
  return { kind: "server", message: `${rawMessage || "The Admin service could not save the change."}${suffix}` };
}

// ---------------------------------------------------------------- review

export const REVIEW_ACTIONS: ReviewAction[] = ["APPROVE", "REJECT", "SUSPEND", "REINSTATE", "REQUEST_CORRECTION"];

export const REVIEW_ACTION_LABELS: Record<ReviewAction, string> = {
  APPROVE: "Approve",
  REJECT: "Reject",
  SUSPEND: "Suspend",
  REINSTATE: "Reinstate",
  REQUEST_CORRECTION: "Request correction",
};

/** A rejection, a suspension and a correction request must explain why. */
export function reviewRequiresReason(action: ReviewAction): boolean {
  return action === "REJECT" || action === "SUSPEND" || action === "REQUEST_CORRECTION";
}

/** Why a reason is needed, shown next to the box. */
export function reasonHint(action: ReviewAction): string {
  if (action === "REJECT") return "Tell the seller what is wrong with the account. The reason is kept in the review history.";
  if (action === "SUSPEND") return "Tell the seller why booking is paused. Existing parcels keep tracking.";
  if (action === "REQUEST_CORRECTION") return "Tell the seller what to correct before you review again.";
  return "Optional note for the review history.";
}

export const MIN_REASON_LENGTH = 5;

export type ReviewValidation = { ok: true; note: string } | { ok: false; message: string };

export function validateReview(action: ReviewAction, reason: string): ReviewValidation {
  const note = reason.trim().replace(/\s+/g, " ");
  if (!reviewRequiresReason(action)) {
    if (note.length > 500) return { ok: false, message: "Keep the note under 500 characters." };
    return { ok: true, note };
  }
  if (note.length < MIN_REASON_LENGTH) {
    return { ok: false, message: `Write a reason of at least ${MIN_REASON_LENGTH} characters.` };
  }
  if (note.length > 500) return { ok: false, message: "Keep the reason under 500 characters." };
  return { ok: true, note };
}

/** The request body the review endpoint expects. */
export function reviewBody(action: ReviewAction, reason: string): { action: ReviewAction; note?: string } {
  const note = reason.trim().replace(/\s+/g, " ");
  return note ? { action, note } : { action };
}

/** Only the actions that make sense for the account's current status. */
export function availableReviewActions(status: ApprovalStatus): ReviewAction[] {
  switch (status) {
    case "PENDING":
      return ["APPROVE", "REJECT", "REQUEST_CORRECTION"];
    case "APPROVED":
      return ["SUSPEND"];
    case "REJECTED":
      return ["APPROVE", "REQUEST_CORRECTION"];
    case "SUSPENDED":
      return ["REINSTATE"];
    default:
      return [];
  }
}

/** The action that the confirmation dialog will send, in plain words. */
export function confirmationText(action: ReviewAction, account: { storeName: string; label: string }): string {
  const target = `${account.storeName} · ${account.label}`;
  switch (action) {
    case "APPROVE":
      return `Approve ${target}? The seller can then book parcels with this account when the policy allows it.`;
    case "REJECT":
      return `Reject ${target}? The seller cannot book with it and must correct it and submit again.`;
    case "SUSPEND":
      return `Suspend ${target}? New bookings stop. Parcels already booked keep tracking.`;
    case "REINSTATE":
      return `Reinstate ${target}? The seller can book with it again.`;
    case "REQUEST_CORRECTION":
      return `Ask ${account.storeName} to correct ${account.label}? The account stays pending until it is reviewed again.`;
  }
}

// ---------------------------------------------------------------- queue

export const QUEUE_STATUSES = ["ALL", "PENDING", "APPROVED", "REJECTED", "SUSPENDED", "CORRECTION_REQUESTED"] as const;
export type QueueStatus = (typeof QUEUE_STATUSES)[number];

export const QUEUE_LABELS: Record<QueueStatus, string> = {
  ALL: "All",
  PENDING: "Pending",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  SUSPENDED: "Suspended",
  CORRECTION_REQUESTED: "Correction requested",
};

export function latestHistoryAction(row: SellerCourierAccountRow): string | null {
  return row.history[0]?.action ?? null;
}

export function isCorrectionRequested(row: SellerCourierAccountRow): boolean {
  return row.approvalStatus === "PENDING" && latestHistoryAction(row) === "CORRECTION_REQUESTED";
}

export function matchesQueue(row: SellerCourierAccountRow, filter: { status: QueueStatus; q: string }): boolean {
  if (filter.status === "CORRECTION_REQUESTED") {
    if (!isCorrectionRequested(row)) return false;
  } else if (filter.status !== "ALL" && row.approvalStatus !== filter.status) {
    return false;
  }
  const needle = filter.q.trim().toLowerCase();
  if (!needle) return true;
  return [row.storeName, row.sellerId, row.provider, row.label].some((value) =>
    String(value ?? "").toLowerCase().includes(needle),
  );
}

/** Tab counts over the rows that are already loaded. */
export function queueCounts(rows: SellerCourierAccountRow[]): Record<QueueStatus, number> {
  return {
    ALL: rows.length,
    PENDING: rows.filter((row) => row.approvalStatus === "PENDING").length,
    APPROVED: rows.filter((row) => row.approvalStatus === "APPROVED").length,
    REJECTED: rows.filter((row) => row.approvalStatus === "REJECTED").length,
    SUSPENDED: rows.filter((row) => row.approvalStatus === "SUSPENDED").length,
    CORRECTION_REQUESTED: rows.filter(isCorrectionRequested).length,
  };
}

/** One page of rows. A page number outside the range is clamped, not blank. */
export function paginate<T>(rows: T[], page: number, pageSize: number): { rows: T[]; page: number; pages: number } {
  const size = Math.max(1, Math.floor(pageSize));
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(Math.max(1, Math.floor(page)) || 1, pages);
  const start = (current - 1) * size;
  return { rows: rows.slice(start, start + size), page: current, pages };
}

// ---------------------------------------------------------------- secrets

/**
 * A database id shown in the drawer. The API sends no credential value, but an
 * id is still shortened so a screenshot cannot be used to address the account.
 */
export function maskIdentifier(value: string): string {
  const text = String(value ?? "").trim();
  if (!text) return "—";
  if (text.length <= 8) return `${text.slice(0, 2)}••••`;
  return `${text.slice(0, 4)}••••${text.slice(-4)}`;
}

/** Only the field names a seller saved, never their values. */
export function savedFieldSummary(fields: string[]): string {
  if (!fields.length) return "No credential fields saved";
  return fields.map((field) => field.replace(/_/g, " ").toLowerCase()).join(", ");
}

// ----------------------------------------------------------- duplicates

/**
 * One in-flight request per key. A second click while the first request is
 * still open is refused before it reaches the network, so a slow save cannot
 * post twice.
 */
export class SubmissionGuard {
  private readonly active = new Set<string>();

  start(key: string): boolean {
    if (this.active.has(key)) return false;
    this.active.add(key);
    return true;
  }

  finish(key: string): void {
    this.active.delete(key);
  }

  isActive(key: string): boolean {
    return this.active.has(key);
  }
}

// ------------------------------------------------------------- switches

export type GlobalSwitchKey = keyof GlobalPermissionView;

export type GlobalSwitchMeta = {
  key: GlobalSwitchKey;
  label: string;
  help: string;
  /** Turning this switch off stops new work at once. */
  sensitive: boolean;
};

/** The three main switches the brief names, then the supporting rules. */
export const PRIMARY_SWITCHES: GlobalSwitchMeta[] = [
  {
    key: "allowSellerOwnCredentials",
    label: "Seller-owned courier credentials",
    help: "When off, no seller can use their own courier keys. ANAN central accounts are used instead where the provider allows it.",
    sensitive: true,
  },
  {
    key: "requireAdminApproval",
    label: "Require Admin approval",
    help: "A new or changed seller account waits for an Admin decision before it can book.",
    sensitive: false,
  },
  {
    key: "allowCentralFallback",
    label: "ANAN central account fallback",
    help: "When on, a seller without a usable own account books with the ANAN central account. Existing bookings keep working.",
    sensitive: true,
  },
];

export const SUPPORTING_SWITCHES: GlobalSwitchMeta[] = [
  {
    key: "allowSellerCourierConnection",
    label: "Allow sellers to connect a courier account",
    help: "Off means sellers cannot save or test their own courier credentials at all.",
    sensitive: true,
  },
  {
    key: "allowAutoApproval",
    label: "Auto-approve after a good connection test",
    help: "When approval is required, a successful test approves the account without an Admin decision. Keep it off unless you trust the test.",
    sensitive: true,
  },
  {
    key: "allowSellerDisconnect",
    label: "Allow sellers to disconnect a courier account",
    help: "Off means only an Admin can stop a seller account, by suspending it.",
    sensitive: false,
  },
  {
    key: "allowSellerSwitching",
    label: "Allow sellers to change their default courier",
    help: "Off means the Admin sets the default courier for the store.",
    sensitive: false,
  },
  {
    key: "allowSellerBulkBooking",
    label: "Allow sellers to book many parcels at once",
    help: "Off means a seller books one parcel per action.",
    sensitive: false,
  },
];

export function switchWarning(meta: GlobalSwitchMeta, nextValue: boolean): { title: string; message: string; danger: boolean } {
  const turningOff = !nextValue;
  return {
    title: nextValue ? `Turn on: ${meta.label}` : `Turn off: ${meta.label}`,
    message: turningOff
      ? `${meta.help} Turning this off applies to new bookings at once. Parcels already booked keep tracking with the account they used.`
      : `${meta.help} This applies to new bookings at once.`,
    danger: meta.sensitive && turningOff,
  };
}

export function providerSwitchWarning(providerLabel: string, nextValue: boolean): { title: string; message: string; danger: boolean } {
  return nextValue
    ? {
        title: `Allow seller-owned ${providerLabel} accounts`,
        message: `Sellers may connect and book with their own ${providerLabel} account. Admin approval still applies when it is required.`,
        danger: false,
      }
    : {
        title: `Stop seller-owned ${providerLabel} accounts`,
        message: `Sellers may no longer connect or book with their own ${providerLabel} account. New bookings use the ANAN ${providerLabel} account when central fallback allows it. Parcels already booked keep tracking.`,
        danger: true,
      };
}

/** A short, unambiguous time label; never a made-up date. */
export function formatWhen(value: string | null | undefined): string {
  if (!value) return "Not recorded";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not recorded";
  return date.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export const PROVIDER_LABELS: Record<string, string> = {
  STEADFAST: "Steadfast",
  PATHAO: "Pathao",
  REDX: "REDX",
  CARRYBEE: "CarryBee",
  PAPERFLY: "PaperFly",
  ECOURIER: "EcoCourier",
};

export function providerLabel(provider: string): string {
  return PROVIDER_LABELS[String(provider ?? "").toUpperCase()] ?? String(provider ?? "");
}
