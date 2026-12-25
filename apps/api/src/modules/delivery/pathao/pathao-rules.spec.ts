import { createHmac } from "node:crypto";
import {
  PATHAO_CREDENTIAL_FIELDS,
  buildPathaoOrderPayload,
  buildPathaoStorePayload,
  pathaoBookingStoreId,
  pathaoStoreIdValid,
  expiresInSeconds,
  missingPathaoFields,
  pathaoBaseUrl,
  pathaoBookingScope,
  pathaoEventMapping,
  pathaoOrderWeightKg,
  pathaoWeightValid,
  verifyPathaoWebhook,
  refreshTokenUsable,
  savedPathaoFields,
  shouldReuseAccessToken,
  storeApprovalFromEvidence,
  storeBookingAllowed,
  tokenHealth,
} from "./pathao-rules";

const now = new Date("2026-12-26T10:00:00.000Z");
const minutes = (count: number) => new Date(now.getTime() + count * 60_000);

describe("token health", () => {
  it("is MISSING before any token is stored", () => {
    expect(tokenHealth({ hasAccessToken: false, expiresAt: null, now })).toBe("MISSING");
  });

  it("is VALID well before expiry and EXPIRING near it", () => {
    expect(tokenHealth({ hasAccessToken: true, expiresAt: minutes(40), now })).toBe("VALID");
    expect(tokenHealth({ hasAccessToken: true, expiresAt: minutes(2), now })).toBe("EXPIRING");
  });

  it("is EXPIRED at or after the stored expiry", () => {
    expect(tokenHealth({ hasAccessToken: true, expiresAt: now, now })).toBe("EXPIRED");
    expect(tokenHealth({ hasAccessToken: true, expiresAt: minutes(-5), now })).toBe("EXPIRED");
    expect(tokenHealth({ hasAccessToken: true, expiresAt: null, now })).toBe("EXPIRED");
  });

  it("reports a failed refresh even while an old token is still alive", () => {
    expect(
      tokenHealth({ hasAccessToken: true, expiresAt: minutes(30), refreshFailedAt: now, now }),
    ).toBe("REFRESH_FAILED");
  });
});

describe("token reuse", () => {
  it("reuses a token with more than 60 seconds left and refreshes just under that", () => {
    expect(shouldReuseAccessToken(minutes(5), now)).toBe(true);
    expect(shouldReuseAccessToken(new Date(now.getTime() + 30_000), now)).toBe(false);
    expect(shouldReuseAccessToken(null, now)).toBe(false);
  });

  it("only sends a refresh token that has not expired", () => {
    expect(refreshTokenUsable(minutes(600), now)).toBe(true);
    expect(refreshTokenUsable(minutes(-1), now)).toBe(false);
    expect(refreshTokenUsable(null, now)).toBe(false);
  });
});

describe("store approval from provider evidence", () => {
  it("approves a store only when the provider list reports it active", () => {
    expect(storeApprovalFromEvidence({ inProviderList: true, isActive: true })).toBe("APPROVED");
    expect(storeApprovalFromEvidence({ inProviderList: true, isActive: false })).toBe("INACTIVE");
  });

  it("keeps a submitted store waiting while the provider list lacks it", () => {
    expect(storeApprovalFromEvidence({ inProviderList: false, isActive: false, previousState: "PENDING_PROVIDER_APPROVAL" }))
      .toBe("PENDING_PROVIDER_APPROVAL");
    expect(storeApprovalFromEvidence({ inProviderList: false, isActive: false, previousState: "SUBMITTED" }))
      .toBe("SUBMITTED");
  });

  it("does not turn an old approval into a new one when the store disappears", () => {
    expect(storeApprovalFromEvidence({ inProviderList: false, isActive: false, previousState: "APPROVED" }))
      .toBe("UNKNOWN");
  });

  it("allows booking only for an APPROVED store", () => {
    expect(storeBookingAllowed("APPROVED")).toBe(true);
    expect(storeBookingAllowed("PENDING_PROVIDER_APPROVAL")).toBe(false);
    expect(storeBookingAllowed(null)).toBe(false);
  });
});

describe("credentials", () => {
  it("names the four documented fields", () => {
    expect(PATHAO_CREDENTIAL_FIELDS).toEqual([
      "PATHAO_API_KEY",
      "PATHAO_API_SECRET",
      "PATHAO_USERNAME",
      "PATHAO_PASSWORD",
    ]);
  });

  it("lists the missing fields of an incomplete form", () => {
    expect(missingPathaoFields({ PATHAO_API_KEY: "k", PATHAO_USERNAME: "u" })).toEqual([
      "PATHAO_API_SECRET",
      "PATHAO_PASSWORD",
    ]);
    expect(
      missingPathaoFields({
        PATHAO_API_KEY: "k",
        PATHAO_API_SECRET: "s",
        PATHAO_USERNAME: "u",
        PATHAO_PASSWORD: "p",
      }),
    ).toEqual([]);
  });

  it("returns only known saved field names for display", () => {
    expect(savedPathaoFields("PATHAO_API_KEY,SOMETHING_ELSE,PATHAO_PASSWORD")).toEqual([
      "PATHAO_API_KEY",
      "PATHAO_PASSWORD",
    ]);
    expect(savedPathaoFields("")).toEqual([]);
  });
});

describe("base URL and weight", () => {
  it("uses the documented production host by default and the sandbox host for sandbox", () => {
    expect(pathaoBaseUrl("production")).toBe("https://api-hermes.pathao.com");
    expect(pathaoBaseUrl("sandbox")).toBe("https://courier-api-sandbox.pathao.com");
    expect(pathaoBaseUrl(undefined)).toBe("https://api-hermes.pathao.com");
  });

  it("accepts only the documented 0.5 kg to 10 kg window", () => {
    expect(pathaoWeightValid(0.5)).toBe(true);
    expect(pathaoWeightValid(10)).toBe(true);
    expect(pathaoWeightValid(0.4)).toBe(false);
    expect(pathaoWeightValid(10.1)).toBe(false);
    expect(pathaoWeightValid("heavy")).toBe(false);
  });

  it("falls back to 3600 seconds when the provider sends no expiry", () => {
    expect(expiresInSeconds(undefined)).toBe(3600);
    expect(expiresInSeconds(120)).toBe(120);
    expect(expiresInSeconds(-5)).toBe(3600);
  });
});

describe("booking account scope", () => {
  const sellerAccount = { id: "seller_acc_1", credentialsEncrypted: "enc-seller" };
  const centralAccount = { id: "central_acc_1", environment: "production", isActive: true, credentialsEncrypted: "enc-central" };

  it("uses the seller account with a SELLER token scope and production by default", () => {
    const result = pathaoBookingScope({
      accountType: "SELLER",
      sellerAccount,
      sellerCredentials: { PATHAO_USERNAME: "u" },
      centralAccount,
    });
    expect(result).toEqual({
      ok: true,
      accountType: "SELLER",
      accountId: "seller_acc_1",
      scope: { accountKey: "SELLER:seller_acc_1", accountId: null, environment: "production", credentialsEncrypted: "enc-seller" },
    });
  });

  it("uses the seller sandbox host only when the seller credentials say sandbox", () => {
    const result = pathaoBookingScope({
      accountType: "SELLER",
      sellerAccount,
      sellerCredentials: { PATHAO_ENVIRONMENT: "sandbox" },
      centralAccount,
    });
    expect(result.ok && result.scope.environment).toBe("sandbox");
  });

  it("uses the central account with a CENTRAL token scope and its own environment", () => {
    const result = pathaoBookingScope({
      accountType: "CENTRAL",
      sellerAccount,
      centralAccount: { ...centralAccount, environment: "sandbox" },
    });
    expect(result).toEqual({
      ok: true,
      accountType: "CENTRAL",
      accountId: "central_acc_1",
      scope: { accountKey: "CENTRAL:central_acc_1", accountId: "central_acc_1", environment: "sandbox", credentialsEncrypted: "enc-central" },
    });
  });

  it("refuses a central booking when the central account is missing, inactive or has no credentials", () => {
    const missing = pathaoBookingScope({ accountType: "CENTRAL", sellerAccount, centralAccount: null });
    const inactive = pathaoBookingScope({ accountType: "CENTRAL", sellerAccount, centralAccount: { ...centralAccount, isActive: false } });
    const empty = pathaoBookingScope({ accountType: "CENTRAL", sellerAccount, centralAccount: { ...centralAccount, credentialsEncrypted: "" } });
    for (const result of [missing, inactive, empty]) {
      expect(result).toMatchObject({ ok: false, code: "PATHAO_ACCOUNT_NOT_CONFIGURED" });
    }
  });

  it("refuses a seller booking when the seller account has no saved credentials", () => {
    const result = pathaoBookingScope({
      accountType: "SELLER",
      sellerAccount: { id: "seller_acc_1", credentialsEncrypted: "" },
      centralAccount,
    });
    expect(result).toMatchObject({ ok: false, code: "PATHAO_ACCOUNT_NOT_CONFIGURED" });
  });
});

describe("order payload", () => {
  const base = {
    merchantOrderId: "ANAN-ORDER-1",
    recipientName: "Rahim",
    recipientPhone: "01700000000",
    recipientAddress: "House 1, Savar, Dhaka",
    storeId: "1234",
    cityId: 1,
    zoneId: 10,
    itemQuantity: 2,
    itemDescription: "T-Shirt x2",
    codAmountPaisa: 120000n,
  };

  it("builds the documented order body with a numeric store ID and taka COD", () => {
    const payload = buildPathaoOrderPayload({ ...base, areaId: 100, parcelWeightGrams: 1500 });
    expect(payload).toMatchObject({
      store_id: 1234,
      merchant_order_id: "ANAN-ORDER-1",
      recipient_name: "Rahim",
      recipient_phone: "01700000000",
      recipient_address: "House 1, Savar, Dhaka",
      recipient_city: 1,
      recipient_zone: 10,
      recipient_area: 100,
      delivery_type: 48,
      item_type: 2,
      item_quantity: 2,
      item_weight: 1.5,
      amount_to_collect: 1200,
    });
  });

  it("omits recipient_area when no area ID is given", () => {
    expect(buildPathaoOrderPayload(base)).not.toHaveProperty("recipient_area");
  });

  it("throws before any network call when the store, city or zone is missing", () => {
    expect(() => buildPathaoOrderPayload({ ...base, storeId: "" })).toThrow(/store/);
    expect(() => buildPathaoOrderPayload({ ...base, storeId: "abc" })).toThrow(/store/);
    expect(() => buildPathaoOrderPayload({ ...base, cityId: null })).toThrow(/city and zone/);
    expect(() => buildPathaoOrderPayload({ ...base, zoneId: undefined })).toThrow(/city and zone/);
  });

  it("uses the seller weight in kg inside the documented 0.5 to 10 kg window", () => {
    expect(pathaoOrderWeightKg(1500)).toBe(1.5);
    expect(pathaoOrderWeightKg(100)).toBe(0.5);
    expect(pathaoOrderWeightKg(25000)).toBe(10);
    expect(pathaoOrderWeightKg(null)).toBe(0.5);
  });
});

describe("store id guard and store creation payload", () => {
  it("refuses an empty, blank or non-numeric store id", () => {
    expect(pathaoStoreIdValid("")).toBe(false);
    expect(pathaoStoreIdValid("   ")).toBe(false);
    expect(pathaoStoreIdValid(null)).toBe(false);
    expect(pathaoStoreIdValid("abc")).toBe(false);
    expect(pathaoStoreIdValid("0")).toBe(false);
    expect(pathaoStoreIdValid("12345")).toBe(true);
  });

  it("uses only an approved central store for a central booking and never the seller store", () => {
    expect(pathaoBookingStoreId({ accountType: "CENTRAL", centralStoreId: null, sellerStoreIds: ["777"] })).toBe("");
    expect(pathaoBookingStoreId({ accountType: "CENTRAL", centralStoreId: "555", sellerStoreIds: ["777"] })).toBe("555");
    expect(pathaoBookingStoreId({ accountType: "SELLER", sellerStoreIds: ["", null, "777"] })).toBe("777");
    expect(pathaoBookingStoreId({ accountType: "SELLER", sellerStoreIds: ["", undefined] })).toBe("");
  });

  it("builds the documented store body and refuses missing fields before any network call", () => {
    const body = buildPathaoStorePayload({
      name: "ANAN Warehouse",
      contactName: "Rahim",
      contactNumber: "01700000000",
      address: "House 1, Road 2, Dhanmondi, Dhaka",
      cityId: 1,
      zoneId: 2,
      areaId: 3,
    });
    expect(body).toMatchObject({
      store_name: "ANAN Warehouse",
      store_contact_name: "Rahim",
      store_contact_number: "01700000000",
      store_address: "House 1, Road 2, Dhanmondi, Dhaka",
      store_city_id: 1,
      store_zone_id: 2,
      store_area_id: 3,
      is_default_store: 0,
    });
    expect(body).not.toHaveProperty("store_secondary_contact");
    expect(() => buildPathaoStorePayload({ name: " ", contactName: "Rahim", contactNumber: "01700000000", address: "A long enough address", cityId: 1, zoneId: 2, areaId: 3 })).toThrow();
    expect(() => buildPathaoStorePayload({ name: "Store", contactName: "Rahim", contactNumber: "01700000000", address: "A long enough address", cityId: 0, zoneId: 2, areaId: 3 })).toThrow();
  });
});

describe("webhook event map", () => {
  it("maps the documented events and leaves unknown names UNKNOWN", () => {
    expect(pathaoEventMapping("order.picked")).toBe("PICKED_UP");
    expect(pathaoEventMapping("order.in_transit")).toBe("IN_TRANSIT");
    expect(pathaoEventMapping("order.out_for_delivery")).toBe("OUT_FOR_DELIVERY");
    expect(pathaoEventMapping("order.delivered")).toBe("DELIVERED");
    expect(pathaoEventMapping("order.returned")).toBe("RETURNED");
    expect(pathaoEventMapping("order.cancelled")).toBe("DELIVERY_FAILED");
    expect(pathaoEventMapping("order.pickup_failed")).toBe("DELIVERY_FAILED");
    expect(pathaoEventMapping("order.something_new")).toBe("UNKNOWN");
    expect(pathaoEventMapping("")).toBe("UNKNOWN");
  });

  it("checks the webhook secret header and HMAC signature in constant time", () => {
    const body = JSON.stringify({ event: "order.picked", consignment_id: "DL1" });
    const signature = createHmac("sha256", "s3cret").update(body).digest("hex");
    expect(verifyPathaoWebhook({ body, headers: { "x-pathao-signature": signature }, secret: "s3cret" })).toEqual({ valid: true });
    expect(verifyPathaoWebhook({ body, headers: { "x-pathao-signature": "bad" }, secret: "s3cret" }).valid).toBe(false);
    expect(verifyPathaoWebhook({ body, headers: { "x-pathao-merchant-webhook-integration-secret": "s3cret" }, secret: "s3cret" })).toEqual({ valid: true });
  });
});

describe("webhook verification", () => {
  const secret = "webhook-secret";
  const body = JSON.stringify({ event: "order.picked", consignment_id: "DL1" });

  it("accepts the shared secret header and refuses a wrong one", () => {
    expect(verifyPathaoWebhook({ body, headers: { "x-pathao-merchant-webhook-integration-secret": secret }, secret })).toEqual({ valid: true });
    expect(verifyPathaoWebhook({ body, headers: { "X-Pathao-Merchant-Webhook-Integration-Secret": "wrong" }, secret }).valid).toBe(false);
  });

  it("accepts a valid HMAC-SHA256 signature over the raw body", () => {
    const signature = createHmac("sha256", secret).update(body).digest("hex");
    expect(verifyPathaoWebhook({ body, headers: { "X-PATHAO-Signature": signature }, secret })).toEqual({ valid: true });
    expect(verifyPathaoWebhook({ body: body.replace("DL1", "DL2"), headers: { "x-pathao-signature": signature }, secret }).valid).toBe(false);
  });

  it("refuses a request with no credential header or no configured secret", () => {
    expect(verifyPathaoWebhook({ body, headers: {}, secret }).valid).toBe(false);
    expect(verifyPathaoWebhook({ body, headers: { "x-pathao-signature": "abc" }, secret: "" }).valid).toBe(false);
  });
});
