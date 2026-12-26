import { describe, expect, it } from "vitest";
import {
  SubmissionGuard,
  apiFailure,
  availableReviewActions,
  confirmationText,
  formatWhen,
  isCorrectionRequested,
  maskIdentifier,
  matchesQueue,
  paginate,
  parseAccountsPayload,
  parsePermissionsPayload,
  providerSwitchWarning,
  queueCounts,
  reviewBody,
  reviewRequiresReason,
  savedFieldSummary,
  switchWarning,
  validateReview,
  type SellerCourierAccountRow,
} from "./courier-permissions-ui";

const globalPolicy = {
  allowSellerOwnCredentials: false,
  allowSellerCourierConnection: false,
  requireAdminApproval: true,
  allowAutoApproval: false,
  allowSellerDisconnect: false,
  allowSellerSwitching: false,
  allowCentralFallback: true,
  allowSellerBulkBooking: false,
};

function account(overrides: Partial<SellerCourierAccountRow> = {}): SellerCourierAccountRow {
  return {
    id: "clx9f2k1a0000abcd",
    sellerId: "seller_abc",
    storeName: "Dhaka Fabrics",
    provider: "PATHAO",
    label: "Pathao account",
    approvalStatus: "PENDING",
    connectionStatus: "CONNECTED",
    isActive: true,
    hasCredentials: true,
    configuredFields: ["PATHAO_API_KEY"],
    lastTestedAt: null,
    lastTestError: null,
    submittedAt: "2026-12-25T08:00:00.000Z",
    approvedAt: null,
    suspendedAt: null,
    reviewNote: null,
    lastReviewedAt: null,
    reviewerName: null,
    pickup: null,
    shipmentCount: 0,
    history: [{ id: "h1", action: "SUBMITTED", actorRole: "SELLER", actorName: null, note: null, createdAt: "2026-12-25T08:00:00.000Z" }],
    ...overrides,
  };
}

describe("permission page loading", () => {
  it("reads the real policy payload", () => {
    const payload = parsePermissionsPayload({
      global: globalPolicy,
      globalNote: null,
      globalUpdatedAt: "2026-12-25T09:00:00.000Z",
      providers: [{ provider: "PATHAO", allowSellerOwnCredentials: true, note: null, updatedAt: null }],
      sellerOverrides: [],
    });
    expect(payload.global.allowCentralFallback).toBe(true);
    expect(payload.providers[0].allowSellerOwnCredentials).toBe(true);
  });

  it("refuses a reply it cannot draw instead of showing empty switches", () => {
    expect(() => parsePermissionsPayload({ message: "Unauthorized" })).toThrow();
    expect(() => parsePermissionsPayload(null)).toThrow();
  });

  it("reads seller overrides and tolerates a missing list", () => {
    const payload = parsePermissionsPayload({
      global: globalPolicy,
      globalNote: null,
      globalUpdatedAt: null,
      providers: [],
      sellerOverrides: [
        {
          sellerId: "seller_1",
          storeName: "Dhaka Fabrics",
          sellerStatus: "APPROVED",
          allowOwnCredentials: false,
          allowCentralFallback: true,
          allowedProviders: ["PATHAO"],
          dailyShipmentLimit: 25,
          note: "Trusted shop",
          updatedAt: "2026-12-25T09:00:00.000Z",
        },
      ],
    });
    expect(payload.sellerOverrides).toHaveLength(1);
    expect(payload.sellerOverrides[0]).toMatchObject({
      sellerId: "seller_1",
      allowOwnCredentials: false,
      allowCentralFallback: true,
      allowedProviders: ["PATHAO"],
      dailyShipmentLimit: 25,
    });
    const withoutList = parsePermissionsPayload({ global: globalPolicy, providers: [] });
    expect(withoutList.sellerOverrides).toEqual([]);
  });

  it("reads the approval queue payload", () => {
    const payload = parseAccountsPayload({ pendingCount: 1, total: 1, accounts: [account()] });
    expect(payload.pendingCount).toBe(1);
    expect(payload.accounts[0].storeName).toBe("Dhaka Fabrics");
  });
});

describe("api failure handling", () => {
  it("sends an expired session to sign-in", () => {
    expect(apiFailure(401, {}).kind).toBe("session");
  });

  it("explains a missing permission", () => {
    const failure = apiFailure(403, { message: "You do not have the platform permission." });
    expect(failure.kind).toBe("forbidden");
    expect(failure.message).toContain("platform permission");
  });

  it("keeps the typed code and covers the documented statuses", () => {
    expect(apiFailure(422, { message: "Not valid.", code: "SHIPMENT_VALIDATION_FAILED" }).message).toContain(
      "SHIPMENT_VALIDATION_FAILED",
    );
    expect(apiFailure(404, {}).kind).toBe("notfound");
    expect(apiFailure(409, {}).kind).toBe("conflict");
    expect(apiFailure(500, {}).kind).toBe("server");
    expect(apiFailure(0, {}).kind).toBe("network");
  });

  it("never repeats a code twice in one message", () => {
    expect(apiFailure(403, { message: "PROVIDER_DISABLED", code: "PROVIDER_DISABLED" }).message).toBe("PROVIDER_DISABLED");
  });
});

describe("review validation", () => {
  it("requires a reason for reject, suspend and correction request", () => {
    expect(reviewRequiresReason("REJECT")).toBe(true);
    expect(reviewRequiresReason("SUSPEND")).toBe(true);
    expect(reviewRequiresReason("REQUEST_CORRECTION")).toBe(true);
    expect(reviewRequiresReason("APPROVE")).toBe(false);
    expect(reviewRequiresReason("REINSTATE")).toBe(false);
  });

  it("refuses a short or empty reason", () => {
    const empty = validateReview("REJECT", "   ");
    expect(empty.ok).toBe(false);
    expect(validateReview("SUSPEND", "bad").ok).toBe(false);
  });

  it("accepts a meaningful reason and trims it", () => {
    const result = validateReview("SUSPEND", "  Key belongs to another shop  ");
    expect(result).toEqual({ ok: true, note: "Key belongs to another shop" });
  });

  it("allows an empty note on approve", () => {
    expect(validateReview("APPROVE", "")).toEqual({ ok: true, note: "" });
    expect(reviewBody("APPROVE", "")).toEqual({ action: "APPROVE" });
  });

  it("sends the reason for a reject", () => {
    expect(reviewBody("REJECT", "Wrong merchant id")).toEqual({ action: "REJECT", note: "Wrong merchant id" });
  });
});

describe("review actions per status", () => {
  it("offers only sensible actions", () => {
    expect(availableReviewActions("PENDING")).toEqual(["APPROVE", "REJECT", "REQUEST_CORRECTION"]);
    expect(availableReviewActions("APPROVED")).toEqual(["SUSPEND"]);
    expect(availableReviewActions("SUSPENDED")).toEqual(["REINSTATE"]);
    expect(availableReviewActions("REJECTED")).toEqual(["APPROVE", "REQUEST_CORRECTION"]);
  });

  it("names the seller and the account in the confirmation", () => {
    const text = confirmationText("SUSPEND", { storeName: "Dhaka Fabrics", label: "Pathao" });
    expect(text).toContain("Dhaka Fabrics");
    expect(text).toContain("Pathao");
    expect(text).toContain("keep tracking");
  });
});

describe("queue search and filtering", () => {
  const rows = [
    account(),
    account({ id: "a2", sellerId: "seller_xyz", storeName: "Sylhet Tea", provider: "STEADFAST", approvalStatus: "APPROVED" }),
    account({
      id: "a3",
      sellerId: "seller_q",
      storeName: "Khulna Bags",
      approvalStatus: "PENDING",
      history: [{ id: "h2", action: "CORRECTION_REQUESTED", actorRole: "ADMIN", actorName: "Admin A", note: "Fix key", createdAt: "2026-12-25T10:00:00.000Z" }],
    }),
    account({ id: "a4", sellerId: "seller_s", storeName: "Rajshahi Rice", approvalStatus: "SUSPENDED" }),
  ];

  it("filters by tab", () => {
    expect(matchesQueue(rows[0], { status: "PENDING", q: "" })).toBe(true);
    expect(matchesQueue(rows[1], { status: "PENDING", q: "" })).toBe(false);
    expect(matchesQueue(rows[3], { status: "SUSPENDED", q: "" })).toBe(true);
  });

  it("shows only correction requests in that tab", () => {
    const corrected = rows.filter((row) => matchesQueue(row, { status: "CORRECTION_REQUESTED", q: "" }));
    expect(corrected.map((row) => row.id)).toEqual(["a3"]);
    expect(isCorrectionRequested(rows[0])).toBe(false);
  });

  it("searches by seller name, seller id and provider", () => {
    expect(matchesQueue(rows[1], { status: "ALL", q: "sylhet" })).toBe(true);
    expect(matchesQueue(rows[1], { status: "ALL", q: "seller_xyz" })).toBe(true);
    expect(matchesQueue(rows[1], { status: "ALL", q: "steadfast" })).toBe(true);
    expect(matchesQueue(rows[1], { status: "ALL", q: "carrybee" })).toBe(false);
    // The account label also counts, because it names the same account.
    expect(matchesQueue(rows[1], { status: "ALL", q: "pathao" })).toBe(true);
  });

  it("combines the tab and the search box", () => {
    expect(matchesQueue(rows[0], { status: "PENDING", q: "fabrics" })).toBe(true);
    expect(matchesQueue(rows[0], { status: "APPROVED", q: "fabrics" })).toBe(false);
  });

  it("counts each tab", () => {
    const counts = queueCounts(rows);
    expect(counts.ALL).toBe(4);
    expect(counts.PENDING).toBe(2);
    expect(counts.CORRECTION_REQUESTED).toBe(1);
    expect(counts.SUSPENDED).toBe(1);
  });
});

describe("pagination", () => {
  it("splits rows and clamps a page outside the range", () => {
    const rows = Array.from({ length: 25 }, (_, index) => index);
    expect(paginate(rows, 1, 10).rows).toHaveLength(10);
    expect(paginate(rows, 3, 10).rows).toEqual([20, 21, 22, 23, 24]);
    expect(paginate(rows, 99, 10).page).toBe(3);
    expect(paginate([], 1, 10)).toEqual({ rows: [], page: 1, pages: 1 });
  });
});

describe("secret masking", () => {
  it("shortens an identifier for display", () => {
    expect(maskIdentifier("clx9f2k1a0000abcd")).toBe("clx9••••abcd");
    expect(maskIdentifier("abc")).toBe("ab••••");
    expect(maskIdentifier("")).toBe("—");
  });

  it("lists saved field names only", () => {
    expect(savedFieldSummary(["PATHAO_API_KEY", "PATHAO_API_SECRET"])).toBe("pathao api key, pathao api secret");
    expect(savedFieldSummary([])).toBe("No credential fields saved");
  });
});

describe("duplicate submission prevention", () => {
  it("refuses a second start for the same key until it finishes", () => {
    const guard = new SubmissionGuard();
    expect(guard.start("global:allowCentralFallback")).toBe(true);
    expect(guard.start("global:allowCentralFallback")).toBe(false);
    expect(guard.start("provider:PATHAO")).toBe(true);
    guard.finish("global:allowCentralFallback");
    expect(guard.isActive("global:allowCentralFallback")).toBe(false);
    expect(guard.start("global:allowCentralFallback")).toBe(true);
  });
});

describe("switch warnings", () => {
  it("marks a sensitive switch off as dangerous and says what happens to old parcels", () => {
    const warning = switchWarning(
      { key: "allowCentralFallback", label: "ANAN central account fallback", help: "Sellers fall back.", sensitive: true },
      false,
    );
    expect(warning.danger).toBe(true);
    expect(warning.message).toContain("keep tracking");
  });

  it("warns before stopping seller-owned provider accounts", () => {
    const warning = providerSwitchWarning("Pathao", false);
    expect(warning.danger).toBe(true);
    expect(warning.title).toContain("Stop");
    expect(providerSwitchWarning("Pathao", true).danger).toBe(false);
  });
});

describe("time labels", () => {
  it("never invents a date", () => {
    expect(formatWhen(null)).toBe("Not recorded");
    expect(formatWhen("not a date")).toBe("Not recorded");
    expect(formatWhen("2026-12-25T09:00:00.000Z")).not.toBe("Not recorded");
  });
});
