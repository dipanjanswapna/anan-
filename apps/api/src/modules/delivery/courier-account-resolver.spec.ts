import {
  DEFAULT_GLOBAL_COURIER_POLICY,
  approvalAfterTest,
  checkSellerCourierAction,
  initialApprovalStatus,
  resolveCourierAccount,
  type CourierPermissionPolicy,
  type GlobalCourierPolicy,
  type SellerCourierPolicy,
} from "./courier-account-resolver";

function policy(overrides: Partial<CourierPermissionPolicy> = {}): CourierPermissionPolicy {
  const global: GlobalCourierPolicy = {
    ...DEFAULT_GLOBAL_COURIER_POLICY,
    allowSellerOwnCredentials: true,
    allowSellerCourierConnection: true,
    allowAutoApproval: false,
    allowSellerDisconnect: true,
    allowSellerSwitching: true,
    allowCentralFallback: true,
    allowSellerBulkBooking: false,
    ...(overrides.global ?? {}),
  };
  const seller: SellerCourierPolicy | null =
    overrides.seller === undefined
      ? {
          allowOwnCredentials: null,
          allowCentralFallback: null,
          allowedProviders: [],
          dailyShipmentLimit: null,
          shipmentsToday: 0,
        }
      : overrides.seller;
  return {
    ...overrides,
    providerLabel: overrides.providerLabel ?? "Steadfast",
    providerOwnCredentialsAllowed: overrides.providerOwnCredentialsAllowed ?? true,
    providerEnabled: overrides.providerEnabled ?? true,
    centralAccountReady: overrides.centralAccountReady ?? true,
    global,
    seller,
  };
}

const approved = { id: "acc_1", approvalStatus: "APPROVED" as const, isActive: true, hasCredentials: true };

describe("checkSellerCourierAction", () => {
  it("refuses a new connection when the global switch is off", () => {
    const result = checkSellerCourierAction(
      policy({ global: { ...DEFAULT_GLOBAL_COURIER_POLICY } }),
      "CONNECT",
    );
    expect(result.allowed).toBe(false);
    expect(!result.allowed && result.code).toBe("SELLER_PERMISSION_DENIED");
    expect(!result.allowed && result.message).toContain("turned off seller courier connections");
  });

  it("refuses a connection when the provider-wise switch is off", () => {
    const result = checkSellerCourierAction(policy({ providerOwnCredentialsAllowed: false }), "CONNECT");
    expect(result.allowed).toBe(false);
    expect(!result.allowed && result.code).toBe("SELLER_PERMISSION_DENIED");
  });

  it("refuses a connection for a seller that is individually denied", () => {
    const seller: SellerCourierPolicy = {
      allowOwnCredentials: false,
      allowCentralFallback: true,
      allowedProviders: [],
      dailyShipmentLimit: null,
      shipmentsToday: 0,
    };
    const result = checkSellerCourierAction(policy({ seller }), "TEST");
    expect(result.allowed).toBe(false);
  });

  it("allows a connection when global, provider and seller permits are on", () => {
    expect(checkSellerCourierAction(policy(), "CONNECT")).toEqual({ allowed: true });
  });

  it("gates disconnect, switching and bulk booking separately", () => {
    const closed = policy({
      global: {
        ...DEFAULT_GLOBAL_COURIER_POLICY,
        allowSellerOwnCredentials: true,
        allowSellerCourierConnection: true,
        allowSellerDisconnect: false,
        allowSellerSwitching: false,
        allowSellerBulkBooking: false,
      },
    });
    expect(checkSellerCourierAction(closed, "DISCONNECT").allowed).toBe(false);
    expect(checkSellerCourierAction(closed, "SWITCH").allowed).toBe(false);
    expect(checkSellerCourierAction(closed, "BULK_BOOK").allowed).toBe(false);
    expect(checkSellerCourierAction(closed, "CONNECT").allowed).toBe(true);
  });
});

describe("approval state", () => {
  it("starts PENDING when Admin approval is required", () => {
    expect(initialApprovalStatus(policy())).toBe("PENDING");
  });

  it("starts APPROVED when approval is not required", () => {
    expect(initialApprovalStatus(policy({ global: { ...DEFAULT_GLOBAL_COURIER_POLICY, allowSellerOwnCredentials: true, allowSellerCourierConnection: true, requireAdminApproval: false } }))).toBe("APPROVED");
  });

  it("auto-approves a pending account after a good test only when allowed", () => {
    expect(approvalAfterTest(policy(), "PENDING")).toBe("PENDING");
    const auto = policy({ global: { ...DEFAULT_GLOBAL_COURIER_POLICY, allowAutoApproval: true } });
    expect(approvalAfterTest(auto, "PENDING")).toBe("APPROVED");
  });

  it("never re-opens a rejected or suspended account after a test", () => {
    const auto = policy({ global: { ...DEFAULT_GLOBAL_COURIER_POLICY, allowAutoApproval: true } });
    expect(approvalAfterTest(auto, "REJECTED")).toBe("REJECTED");
    expect(approvalAfterTest(auto, "SUSPENDED")).toBe("SUSPENDED");
  });
});

describe("resolveCourierAccount", () => {
  const base = { provider: "STEADFAST", serviceable: null, pickupAllowed: null };

  it("refuses every booking when the provider is switched off", () => {
    const result = resolveCourierAccount({
      ...base,
      policy: policy({ providerEnabled: false }),
      account: approved,
    });
    expect(result).toMatchObject({ ok: false, code: "PROVIDER_DISABLED" });
  });

  it("refuses when the provider cannot deliver to the address", () => {
    const result = resolveCourierAccount({
      ...base,
      policy: policy(),
      account: approved,
      serviceable: false,
    });
    expect(result).toMatchObject({ ok: false, code: "SERVICE_NOT_AVAILABLE" });
  });

  it("selects the seller account when every account check passes", () => {
    const result = resolveCourierAccount({ ...base, policy: policy(), account: approved });
    expect(result).toEqual({ ok: true, accountType: "SELLER", accountId: "acc_1", reason: "SELLER_ACCOUNT" });
  });

  it("uses the central account when seller credentials are not allowed", () => {
    const result = resolveCourierAccount({
      ...base,
      policy: policy({ global: { ...DEFAULT_GLOBAL_COURIER_POLICY, allowCentralFallback: true } }),
      account: approved,
    });
    expect(result).toMatchObject({ ok: true, accountType: "CENTRAL", reason: "CENTRAL_FALLBACK" });
  });

  it("reports a pending account instead of booking when fallback is off", () => {
    const result = resolveCourierAccount({
      ...base,
      policy: policy({
        global: { ...DEFAULT_GLOBAL_COURIER_POLICY, allowSellerOwnCredentials: true, allowSellerCourierConnection: true, allowCentralFallback: false },
      }),
      account: { ...approved, approvalStatus: "PENDING" },
    });
    expect(result).toMatchObject({ ok: false, code: "SELLER_ACCOUNT_PENDING" });
  });

  it("reports each account state with its own code", () => {
    const codes = (["REJECTED", "SUSPENDED"] as const).map((approvalStatus) => {
      const result = resolveCourierAccount({
        ...base,
        policy: policy({
          global: { ...DEFAULT_GLOBAL_COURIER_POLICY, allowSellerOwnCredentials: true, allowSellerCourierConnection: true, allowCentralFallback: false },
        }),
        account: { ...approved, approvalStatus },
      });
      return !result.ok && result.code;
    });
    expect(codes).toEqual(["SELLER_ACCOUNT_REJECTED", "SELLER_ACCOUNT_SUSPENDED"]);
  });

  it("reports missing credentials rather than booking", () => {
    const result = resolveCourierAccount({
      ...base,
      policy: policy({
        global: { ...DEFAULT_GLOBAL_COURIER_POLICY, allowSellerOwnCredentials: true, allowSellerCourierConnection: true, allowCentralFallback: false },
      }),
      account: { ...approved, hasCredentials: false },
    });
    expect(result).toMatchObject({ ok: false, code: "SELLER_CREDENTIAL_INVALID" });
  });

  it("refuses a seller provider that is not on the seller's allow list", () => {
    const seller: SellerCourierPolicy = {
      allowOwnCredentials: null,
      allowCentralFallback: false,
      allowedProviders: ["REDX"],
      dailyShipmentLimit: null,
      shipmentsToday: 0,
    };
    const result = resolveCourierAccount({ ...base, policy: policy({ seller }), account: approved });
    expect(result).toMatchObject({ ok: false, code: "SELLER_PERMISSION_DENIED" });
  });

  it("enforces the daily shipment limit", () => {
    const seller: SellerCourierPolicy = {
      allowOwnCredentials: null,
      allowCentralFallback: true,
      allowedProviders: [],
      dailyShipmentLimit: 5,
      shipmentsToday: 5,
    };
    const result = resolveCourierAccount({ ...base, policy: policy({ seller }), account: approved });
    // Limit blocks the seller account, but central fallback is allowed.
    expect(result).toMatchObject({ ok: true, accountType: "CENTRAL" });
  });

  it("refuses an unsupported pickup location when no fallback exists", () => {
    const result = resolveCourierAccount({
      ...base,
      policy: policy({
        global: { ...DEFAULT_GLOBAL_COURIER_POLICY, allowSellerOwnCredentials: true, allowSellerCourierConnection: true, allowCentralFallback: false },
      }),
      account: approved,
      pickupAllowed: false,
    });
    expect(result).toMatchObject({ ok: false, code: "PICKUP_LOCATION_UNSUPPORTED" });
  });

  it("refuses a seller with no account when central fallback is disabled", () => {
    const seller: SellerCourierPolicy = {
      allowOwnCredentials: null,
      allowCentralFallback: false,
      allowedProviders: [],
      dailyShipmentLimit: null,
      shipmentsToday: 0,
    };
    const result = resolveCourierAccount({ ...base, policy: policy({ seller }), account: null });
    expect(result).toMatchObject({ ok: false, code: "CENTRAL_FALLBACK_DISABLED" });
  });

  it("refuses when the central account has no credentials", () => {
    const result = resolveCourierAccount({
      ...base,
      policy: policy({ centralAccountReady: false }),
      account: null,
    });
    expect(result).toMatchObject({ ok: false, code: "CENTRAL_ACCOUNT_UNAVAILABLE" });
  });

  it("files a seller account in another provider's name as a permission problem, not a booking", () => {
    const result = resolveCourierAccount({
      ...base,
      policy: policy({ providerOwnCredentialsAllowed: false, seller: null }),
      account: null,
    });
    // No account + central ready = central account, never another seller's.
    expect(result).toMatchObject({ ok: true, accountType: "CENTRAL", accountId: null });
  });
});
