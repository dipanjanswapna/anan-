import {
  PAPERFLY_CREDENTIAL_FIELDS,
  buildPaperflyOrderPayload,
  missingPaperflyFields,
  paperflyAltPhone,
  paperflyEventMapping,
  paperflyTokenHealth,
  savedPaperflyFields,
  verifyPaperflyWebhook,
} from "./paperfly-rules";

const base = {
  merchantOrderReference: "ANAN-1",
  storeName: "ANAN seller",
  productBrief: "Shirt x1",
  packagePrice: "500",
  weightKg: "1",
  customerName: "Rahim",
  customerAddress: "Dhaka",
  customerPhone: "01700000000",
};

describe("Paperfly rules", () => {
  it("requires the three documented credential fields", () => {
    expect(PAPERFLY_CREDENTIAL_FIELDS).toEqual(["PAPERFLY_USERNAME", "PAPERFLY_PASSWORD", "PAPERFLY_API_KEY"]);
    expect(missingPaperflyFields({ PAPERFLY_USERNAME: "u", PAPERFLY_PASSWORD: "p" })).toEqual(["PAPERFLY_API_KEY"]);
    expect(missingPaperflyFields({ PAPERFLY_USERNAME: "u", PAPERFLY_PASSWORD: "p", PAPERFLY_API_KEY: "k" })).toEqual([]);
    expect(savedPaperflyFields("PAPERFLY_API_KEY,JUNK")).toEqual(["PAPERFLY_API_KEY"]);
  });

  it("never reports OK without a real provider test", () => {
    const tested = new Date();
    expect(paperflyTokenHealth({ hasCredentials: false, lastTestedAt: tested })).toBe("MISSING");
    expect(paperflyTokenHealth({ hasCredentials: true })).toBe("UNTESTED");
    expect(paperflyTokenHealth({ hasCredentials: true, lastTestedAt: tested })).toBe("OK");
    expect(paperflyTokenHealth({ hasCredentials: true, lastTestedAt: tested, lastTestError: "401" })).toBe("FAILED");
  });

  it("sends custAltPhone and specialInstruction only when present and usable", () => {
    const plain = buildPaperflyOrderPayload(base);
    expect(plain).not.toHaveProperty("custAltPhone");
    expect(plain).not.toHaveProperty("specialInstruction");

    const withOptional = buildPaperflyOrderPayload({
      ...base,
      altPhone: "+880 1810000000",
      specialInstruction: "  Call before delivery  ",
    });
    expect(withOptional.custAltPhone).toBe("01810000000");
    expect(withOptional.specialInstruction).toBe("Call before delivery");

    const badPhone = buildPaperflyOrderPayload({ ...base, altPhone: "123", specialInstruction: "   " });
    expect(badPhone).not.toHaveProperty("custAltPhone");
    expect(badPhone).not.toHaveProperty("specialInstruction");
    expect(paperflyAltPhone("")).toBeNull();
  });

  it("keeps exchange fields as before when exchange is present", () => {
    const payload = buildPaperflyOrderPayload({
      ...base,
      exchange: { description: "Old shirt", priceTaka: "300", weightKg: "0.5" },
    });
    expect(payload).toMatchObject({
      orderType: "Exchange",
      exchangeDescription: "Old shirt",
      exchangePrice: "300",
      exchangeWeight: "0.5",
    });
  });

  it("maps parcel.partial and parcel.exchange on purpose, not to UNKNOWN", () => {
    expect(paperflyEventMapping("parcel.partial")).toBe("DELIVERED");
    expect(paperflyEventMapping("parcel.exchange")).toBe("DELIVERED");
    expect(paperflyEventMapping("parcel.delivered")).toBe("DELIVERED");
    expect(paperflyEventMapping("parcel.return_to_merchant")).toBe("RETURNED");
    expect(paperflyEventMapping("parcel.created")).toBe("LABEL_CREATED");
    expect(paperflyEventMapping("parcel.something_new")).toBe("UNKNOWN");
  });

  it("accepts the documented PFL-Courier-Signature header in constant time", () => {
    expect(verifyPaperflyWebhook({ headers: { "PFL-Courier-Signature": "s3cret" }, secret: "s3cret" })).toEqual({ valid: true });
    expect(verifyPaperflyWebhook({ headers: { "pfl-courier-signature": "s3cret" }, secret: "s3cret" })).toEqual({ valid: true });
    expect(verifyPaperflyWebhook({ headers: { "PFL-Courier-Signature": "wrong" }, secret: "s3cret" }).valid).toBe(false);
    expect(verifyPaperflyWebhook({ headers: {}, secret: "s3cret" }).valid).toBe(false);
    expect(verifyPaperflyWebhook({ headers: { "PFL-Courier-Signature": "" }, secret: "s3cret" }).valid).toBe(false);
  });

  it("keeps the legacy header accepted and closes when no secret is set", () => {
    expect(verifyPaperflyWebhook({ headers: { "x-paperfly-webhook-secret": "s3cret" }, secret: "s3cret" }).valid).toBe(true);
    expect(verifyPaperflyWebhook({ headers: { authorization: "Bearer s3cret" }, secret: "s3cret" }).valid).toBe(true);
    expect(verifyPaperflyWebhook({ headers: { "PFL-Courier-Signature": "s3cret" }, secret: "" }).valid).toBe(false);
  });
});
