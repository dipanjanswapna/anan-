/**
 * Courier permission and account-selection rules.
 *
 * Pure functions only: no database, no config, no provider call. The service
 * layer loads the policy and the seller's account row, then asks these
 * functions what to do. That keeps the rules testable without PostgreSQL and
 * keeps one place responsible for the answer "which courier account books
 * this parcel".
 *
 * Two decisions live here:
 *
 * 1. `checkSellerCourierAction` — may a seller connect, test, disconnect,
 *    switch or bulk-book with their own courier account at all?
 * 2. `resolveCourierAccount` — for one booking, is the seller's own account
 *    used, the ANAN central account, or is the booking refused with a typed
 *    code the UI can explain?
 *
 * Rules, in order:
 * - A switched-off provider blocks every booking, whoever owns the account.
 * - A seller-owned account is used only when every account check passes.
 * - The central account is a fallback, never a silent replacement: the
 *   seller-wise policy overrides the global one, and a refusal is reported
 *   with the most specific code so the seller knows what to fix.
 * - Nothing here decides ownership after the fact. The caller stores the
 *   chosen account type with the shipment.
 */

export const COURIER_BLOCK_CODES = [
  "PROVIDER_DISABLED",
  "SELLER_PERMISSION_DENIED",
  "SELLER_ACCOUNT_PENDING",
  "SELLER_ACCOUNT_REJECTED",
  "SELLER_ACCOUNT_SUSPENDED",
  "SELLER_CREDENTIAL_INVALID",
  "PICKUP_LOCATION_UNSUPPORTED",
  "CENTRAL_FALLBACK_DISABLED",
  "CENTRAL_ACCOUNT_UNAVAILABLE",
  "SERVICE_NOT_AVAILABLE",
  "SHIPMENT_VALIDATION_FAILED",
] as const;

export type CourierBlockCode = (typeof COURIER_BLOCK_CODES)[number];

/** The Admin-controlled switches. Every field is a stored policy value. */
export type GlobalCourierPolicy = {
  allowSellerOwnCredentials: boolean;
  allowSellerCourierConnection: boolean;
  requireAdminApproval: boolean;
  allowAutoApproval: boolean;
  allowSellerDisconnect: boolean;
  allowSellerSwitching: boolean;
  allowCentralFallback: boolean;
  allowSellerBulkBooking: boolean;
};

/**
 * Defaults when no policy row exists. Seller-owned credentials are off until
 * an Admin turns them on, and the ANAN central account stays available so
 * existing seller bookings keep working. A new account waits for Admin
 * approval.
 */
export const DEFAULT_GLOBAL_COURIER_POLICY: GlobalCourierPolicy = {
  allowSellerOwnCredentials: false,
  allowSellerCourierConnection: false,
  requireAdminApproval: true,
  allowAutoApproval: false,
  allowSellerDisconnect: false,
  allowSellerSwitching: false,
  allowCentralFallback: true,
  allowSellerBulkBooking: false,
};

/** One seller's override. `null` means "follow the global value". */
export type SellerCourierPolicy = {
  allowOwnCredentials: boolean | null;
  allowCentralFallback: boolean | null;
  /** Empty list = no provider restriction. */
  allowedProviders: string[];
  /** Bookings allowed per Dhaka day. Null = no limit. */
  dailyShipmentLimit: number | null;
  /** Shipments this seller already created today (Dhaka day). */
  shipmentsToday: number;
};

export type CourierAccountStatus = "PENDING" | "APPROVED" | "REJECTED" | "SUSPENDED";

export type CourierSellerAccount = {
  id: string;
  approvalStatus: CourierAccountStatus;
  isActive: boolean;
  hasCredentials: boolean;
};

export type CourierPermissionPolicy = {
  /** Human label of the courier this policy was loaded for, e.g. "Steadfast". */
  providerLabel: string;
  global: GlobalCourierPolicy;
  /** Provider-wise switch for seller-owned credentials. */
  providerOwnCredentialsAllowed: boolean;
  /** `CourierSetting.enabled`: the provider is switched on by Admin. */
  providerEnabled: boolean;
  /** Server env holds this provider's central credentials. */
  centralAccountReady: boolean;
  seller: SellerCourierPolicy | null;
};

export type ResolveCourierAccountInput = {
  provider: string;
  policy: CourierPermissionPolicy;
  /** The seller's account row for this provider, or null. */
  account: CourierSellerAccount | null;
  /** Provider says it delivers to this address. Null = not checked. */
  serviceable: boolean | null;
  /** This pickup location is allowed for the provider. Null = not restricted. */
  pickupAllowed: boolean | null;
};

export type CourierAccountChoice =
  | { ok: true; accountType: "SELLER"; accountId: string; reason: "SELLER_ACCOUNT" }
  | { ok: true; accountType: "CENTRAL"; accountId: null; reason: "CENTRAL_FALLBACK" }
  | { ok: false; code: CourierBlockCode; message: string };

export type SellerCourierAction = "CONNECT" | "TEST" | "DISCONNECT" | "SWITCH" | "BULK_BOOK";

export type SellerCourierActionResult =
  | { allowed: true }
  | { allowed: false; code: CourierBlockCode; message: string };

function denied(code: CourierBlockCode, message: string): { ok: false; code: CourierBlockCode; message: string } {
  return { ok: false, code, message };
}

/**
 * Whether a seller may use and manage their own courier account for this
 * provider. Called before a connection is saved and before a booking, so a
 * policy change takes effect for new bookings at once. Existing shipments
 * keep the account they were booked with; this function never rewrites them.
 */
export function checkSellerCourierAction(
  policy: CourierPermissionPolicy,
  action: SellerCourierAction,
): SellerCourierActionResult {
  const { global, seller } = policy;
  const blocked = (code: CourierBlockCode, message: string) => ({ allowed: false as const, code, message });
  const ownCredentialsOn =
    global.allowSellerOwnCredentials &&
    policy.providerOwnCredentialsAllowed &&
    seller?.allowOwnCredentials !== false;

  switch (action) {
    case "CONNECT":
    case "TEST":
      if (!global.allowSellerCourierConnection) {
        return blocked(
          "SELLER_PERMISSION_DENIED",
          "The Admin has turned off seller courier connections. Use the ANAN delivery account, or ask the Admin to enable your own courier account.",
        );
      }
      if (!ownCredentialsOn) {
        return blocked(
          "SELLER_PERMISSION_DENIED",
          `The Admin does not allow your own ${policy.providerLabel} credentials. Use the ANAN delivery account instead.`,
        );
      }
      return { allowed: true };
    case "DISCONNECT":
      if (!global.allowSellerDisconnect) {
        return blocked(
          "SELLER_PERMISSION_DENIED",
          "The Admin does not allow disconnecting a courier account. Ask the Admin to suspend it instead.",
        );
      }
      return { allowed: true };
    case "SWITCH":
      if (!global.allowSellerSwitching) {
        return blocked(
          "SELLER_PERMISSION_DENIED",
          "The Admin does not allow switching the default courier account. Ask the Admin to change it.",
        );
      }
      return { allowed: true };
    case "BULK_BOOK":
      if (!global.allowSellerBulkBooking) {
        return blocked(
          "SELLER_PERMISSION_DENIED",
          "Bulk booking is switched off for sellers. Book one parcel at a time, or ask the Admin to enable it.",
        );
      }
      return { allowed: true };
  }
}

/** The approval state a newly saved seller account starts in. */
export function initialApprovalStatus(policy: CourierPermissionPolicy): CourierAccountStatus {
  return policy.global.requireAdminApproval ? "PENDING" : "APPROVED";
}

/**
 * Approval state after a successful connection test. A pending account becomes
 * APPROVED only when the Admin allowed automatic approval after verification.
 */
export function approvalAfterTest(
  policy: CourierPermissionPolicy,
  current: CourierAccountStatus,
): CourierAccountStatus {
  if (current !== "PENDING") return current;
  return policy.global.allowAutoApproval ? "APPROVED" : current;
}

/**
 * Choose the account for one booking, or refuse with a reason the seller can
 * act on. The account is never switched silently: the result names the account
 * type that the caller must store on the shipment.
 */
export function resolveCourierAccount(input: ResolveCourierAccountInput): CourierAccountChoice {
  const { policy, account } = input;
  const label = policy.providerLabel;

  if (!policy.providerEnabled) {
    return denied(
      "PROVIDER_DISABLED",
      `${label} is switched off by the Admin. Choose another courier, or ask the Admin to enable it.`,
    );
  }
  if (input.serviceable === false) {
    return denied("SERVICE_NOT_AVAILABLE", `${label} does not deliver to this address. Choose another courier.`);
  }

  // Reason the seller's own account cannot be used, kept so a disabled central
  // fallback reports the real problem instead of a vague refusal.
  let accountBlock: { ok: false; code: CourierBlockCode; message: string } | null = null;

  if (account) {
    const ownAllowed =
      policy.global.allowSellerOwnCredentials &&
      policy.providerOwnCredentialsAllowed &&
      policy.seller?.allowOwnCredentials !== false;
    const providerRestricted = policy.seller?.allowedProviders.length
      ? !policy.seller.allowedProviders.includes(input.provider)
      : false;

    if (!ownAllowed) {
      accountBlock = denied(
        "SELLER_PERMISSION_DENIED",
        `The Admin does not allow your own ${label} account for booking. The ANAN ${label} account is used when it is available.`,
      );
    } else if (providerRestricted) {
      accountBlock = denied(
        "SELLER_PERMISSION_DENIED",
        `Your account is not allowed to use ${label}. Allowed couriers: ${policy.seller?.allowedProviders.join(", ")}.`,
      );
    } else if (account.approvalStatus === "PENDING") {
      accountBlock = denied(
        "SELLER_ACCOUNT_PENDING",
        `Your ${label} account is waiting for Admin approval, so it cannot book yet.`,
      );
    } else if (account.approvalStatus === "REJECTED") {
      accountBlock = denied(
        "SELLER_ACCOUNT_REJECTED",
        `The Admin rejected your ${label} account. Open My Courier Accounts to read the reason and correct it.`,
      );
    } else if (account.approvalStatus === "SUSPENDED" || !account.isActive) {
      accountBlock = denied(
        "SELLER_ACCOUNT_SUSPENDED",
        `Your ${label} account is suspended. Contact the Admin, or use the ANAN ${label} account when it is available.`,
      );
    } else if (!account.hasCredentials) {
      accountBlock = denied(
        "SELLER_CREDENTIAL_INVALID",
        `Your ${label} account has no usable credentials. Enter them again in My Courier Accounts.`,
      );
    } else if (!ownAllowed) {
      accountBlock = denied("SELLER_PERMISSION_DENIED", `Your own ${label} account is not allowed.`);
    } else if (
      policy.seller?.dailyShipmentLimit != null &&
      policy.seller.shipmentsToday >= policy.seller.dailyShipmentLimit
    ) {
      accountBlock = denied(
        "SELLER_PERMISSION_DENIED",
        `You reached your daily shipment limit of ${policy.seller.dailyShipmentLimit}. Try again after midnight, or ask the Admin to raise it.`,
      );
    } else if (input.pickupAllowed === false) {
      accountBlock = denied(
        "PICKUP_LOCATION_UNSUPPORTED",
        `${label} cannot collect from this pickup location. Choose another pickup address or courier.`,
      );
    } else {
      return { ok: true, accountType: "SELLER", accountId: account.id, reason: "SELLER_ACCOUNT" };
    }
  }

  // Central fallback. The seller-wise value wins over the global switch.
  const centralAllowed = policy.seller?.allowCentralFallback ?? policy.global.allowCentralFallback;

  if (accountBlock) {
    if (!centralAllowed) return accountBlock;
    if (!policy.centralAccountReady) {
      return denied(
        "CENTRAL_ACCOUNT_UNAVAILABLE",
        `The ANAN ${label} account is not configured, and your own account cannot be used. Contact support.`,
      );
    }
    return { ok: true, accountType: "CENTRAL", accountId: null, reason: "CENTRAL_FALLBACK" };
  }

  if (!centralAllowed) {
    return denied(
      "CENTRAL_FALLBACK_DISABLED",
      `The Admin does not allow the ANAN ${label} account for your store, and you have no approved account of your own.`,
    );
  }
  if (!policy.centralAccountReady) {
    return denied(
      "CENTRAL_ACCOUNT_UNAVAILABLE",
      `The ANAN ${label} account is not configured yet. Ask the Admin to set it up, or connect your own account.`,
    );
  }
  return { ok: true, accountType: "CENTRAL", accountId: null, reason: "CENTRAL_FALLBACK" };
}
