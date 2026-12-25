import { sanitizeWebhookPayload } from "./webhook-auth";

describe("webhook rawBody PII sanitization", () => {
  it("keeps provider references and status, drops recipient personal data", () => {
    const stored = sanitizeWebhookPayload({
      event: "parcel.delivered",
      consignment_id: "DL-1",
      invoice: "ANAN-1",
      cod_amount: 1200,
      status: "delivered",
      updated_at: "2026-12-26 10:00:00",
      customer_name: "Rahim",
      recipient_phone: "01712345678",
      recipient_address: "House 1, Dhanmondi",
      customer_email: "rahim@example.com",
      note: "Call before delivery",
      data: {
        barcode: "PF-9",
        merchant_order_reference: "ANAN-1",
        customerName: "Rahim",
        customerPhone: "01712345678",
        customerAddress: "House 1, Dhanmondi",
        secret: "do-not-store",
      },
    });
    expect(stored).toMatchObject({
      event: "parcel.delivered",
      consignment_id: "DL-1",
      invoice: "ANAN-1",
      cod_amount: 1200,
      status: "delivered",
    });
    expect(stored).not.toHaveProperty("customer_name");
    expect(stored).not.toHaveProperty("recipient_phone");
    expect(stored).not.toHaveProperty("recipient_address");
    expect(stored).not.toHaveProperty("customer_email");
    expect(stored).not.toHaveProperty("note");
    const data = stored.data as Record<string, unknown>;
    expect(data.barcode).toBe("PF-9");
    expect(data.merchant_order_reference).toBe("ANAN-1");
    expect(data).not.toHaveProperty("customerName");
    expect(data).not.toHaveProperty("customerPhone");
    expect(data).not.toHaveProperty("customerAddress");
    expect(data).not.toHaveProperty("secret");
  });

  it("caps long strings and drops non-object bodies", () => {
    const stored = sanitizeWebhookPayload({ message: "x".repeat(1000) });
    expect(String(stored.message).length).toBe(300);
    expect(sanitizeWebhookPayload("text")).toEqual({});
    expect(sanitizeWebhookPayload(null)).toEqual({});
  });
});
