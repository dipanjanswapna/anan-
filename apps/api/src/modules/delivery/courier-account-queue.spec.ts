import {
  databaseApprovalFilter,
  hasCorrectionRequest,
  matchesQueueFilter,
  matchesQueueSearch,
  matchesQueueStatus,
  parseQueueStatus,
  type QueueRow,
} from "./courier-account-queue";

function row(overrides: Partial<QueueRow> = {}): QueueRow {
  return {
    sellerId: "seller_1",
    storeName: "Dhaka Fabrics",
    provider: "PATHAO",
    label: "Pathao account",
    approvalStatus: "PENDING",
    history: [{ action: "SUBMITTED" }],
    ...overrides,
  };
}

describe("parseQueueStatus", () => {
  it("accepts the known tabs in any letter case", () => {
    expect(parseQueueStatus(" pending ")).toBe("PENDING");
    expect(parseQueueStatus("correction_requested")).toBe("CORRECTION_REQUESTED");
  });

  it("falls back to ALL for empty or unknown input instead of hiding accounts", () => {
    expect(parseQueueStatus(undefined)).toBe("ALL");
    expect(parseQueueStatus("")).toBe("ALL");
    expect(parseQueueStatus("BANANA")).toBe("ALL");
  });
});

describe("databaseApprovalFilter", () => {
  it("maps ALL to no restriction", () => {
    expect(databaseApprovalFilter("ALL")).toBeNull();
  });

  it("reads a correction request as a PENDING row", () => {
    expect(databaseApprovalFilter("CORRECTION_REQUESTED")).toBe("PENDING");
    expect(databaseApprovalFilter("SUSPENDED")).toBe("SUSPENDED");
  });
});

describe("correction request detection", () => {
  it("needs both a PENDING account and a correction as the newest history row", () => {
    expect(hasCorrectionRequest(row({ history: [{ action: "CORRECTION_REQUESTED" }] }))).toBe(true);
    expect(hasCorrectionRequest(row({ history: [{ action: "SUBMITTED" }] }))).toBe(false);
    expect(
      hasCorrectionRequest(row({ approvalStatus: "APPROVED", history: [{ action: "CORRECTION_REQUESTED" }] })),
    ).toBe(false);
  });

  it("does not count a correction that an approval has since replaced", () => {
    const approvedLater = row({
      approvalStatus: "PENDING",
      history: [{ action: "SUBMITTED" }, { action: "CORRECTION_REQUESTED" }],
    });
    expect(hasCorrectionRequest(approvedLater)).toBe(false);
  });
});

describe("matchesQueueStatus", () => {
  it("shows only correction requests in that tab", () => {
    const pending = row();
    const corrected = row({ history: [{ action: "CORRECTION_REQUESTED" }] });
    expect(matchesQueueStatus(pending, "CORRECTION_REQUESTED")).toBe(false);
    expect(matchesQueueStatus(corrected, "CORRECTION_REQUESTED")).toBe(true);
    expect(matchesQueueStatus(pending, "PENDING")).toBe(true);
  });
});

describe("matchesQueueSearch", () => {
  it("finds a seller by store name, seller id or provider", () => {
    expect(matchesQueueSearch(row(), "fabrics")).toBe(true);
    expect(matchesQueueSearch(row(), "SELLER_1")).toBe(true);
    expect(matchesQueueSearch(row(), "pathao")).toBe(true);
    expect(matchesQueueSearch(row(), "steadfast")).toBe(false);
  });

  it("treats a blank search as no filter", () => {
    expect(matchesQueueSearch(row(), "   ")).toBe(true);
  });

  it("does not match on a missing value", () => {
    expect(matchesQueueSearch(row({ label: "" }), "undefined")).toBe(false);
  });
});

describe("matchesQueueFilter", () => {
  it("needs both the tab and the search text to match", () => {
    const filter = { status: "PENDING" as const, q: "fabrics" };
    expect(matchesQueueFilter(row(), filter)).toBe(true);
    expect(matchesQueueFilter(row({ storeName: "Sylhet Tea" }), filter)).toBe(false);
    expect(matchesQueueFilter(row({ approvalStatus: "APPROVED" }), filter)).toBe(false);
  });
});
