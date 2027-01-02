import { autoConfirmDue, checkPin, generatePin, hashPin, payoutBlocked } from "./delivery-confirmation-rules";
describe("delivery confirmation PIN", () => {
  const now = new Date("2027-01-03T10:00:00Z");
  const base = { status: "PENDING", pinHash: hashPin("so1", "123456"), pinExpiresAt: new Date(now.getTime() + 3600_000), pinAttempts: 0, sellerOrderId: "so1", now };
  it("correct PIN confirms", () => expect(checkPin({ ...base, pin: "123456" }).ok).toBe(true));
  it("wrong PIN rejected with Bangla message", () => { const r = checkPin({ ...base, pin: "000000" }); expect(r.ok).toBe(false); expect(r.code).toBe("WRONG_PIN"); expect(r.messageBn).toContain("PIN"); });
  it("expired PIN rejected", () => expect(checkPin({ ...base, pin: "123456", pinExpiresAt: new Date(now.getTime() - 1) }).code).toBe("EXPIRED"));
  it("locked after max attempts", () => expect(checkPin({ ...base, pin: "123456", pinAttempts: 5 }).code).toBe("LOCKED"));
  it("generated PIN is 6 digits", () => expect(generatePin()).toMatch(/^\d{6}$/));
  it("dispute and unconfirmed block payout/points; confirmed releases", () => {
    expect(payoutBlocked("DISPUTED")).toBe(true);
    expect(payoutBlocked("COURIER_DELIVERED")).toBe(true);
    expect(payoutBlocked("CUSTOMER_CONFIRMED")).toBe(false);
    expect(payoutBlocked(null)).toBe(false);
  });
  it("auto-confirm only after admin hours and never when disputed", () => {
    const delivered = new Date(now.getTime() - 49 * 3600_000);
    expect(autoConfirmDue({ status: "COURIER_DELIVERED", courierDeliveredAt: delivered, now })).toBe(true);
    expect(autoConfirmDue({ status: "DISPUTED", courierDeliveredAt: delivered, now })).toBe(false);
    expect(autoConfirmDue({ status: "COURIER_DELIVERED", courierDeliveredAt: new Date(now.getTime() - 3600_000), now })).toBe(false);
  });
});
