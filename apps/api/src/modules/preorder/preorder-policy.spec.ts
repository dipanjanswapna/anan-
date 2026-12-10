import { BadRequestException } from "@nestjs/common";
import {
  acceptsReservations,
  advanceDuePaisa,
  assertNotPreOrder,
  outstandingPaisa,
  preOrderBlocksSale,
  reservationPaymentStatus,
} from "./preorder-policy";

const now = new Date("2026-12-10T10:00:00Z");

describe("pre-order policy", () => {
  it("takes no money when the seller chose no advance", () => {
    expect(advanceDuePaisa({ advanceType: "NONE", advancePercent: null, advancePaisa: null }, 200_000n, 3)).toBe(0n);
  });

  it("takes the seller's percentage of the line total", () => {
    expect(advanceDuePaisa({ advanceType: "PERCENT", advancePercent: 30, advancePaisa: null }, 200_000n, 2)).toBe(120_000n);
    expect(advanceDuePaisa({ advanceType: "PERCENT", advancePercent: 100, advancePaisa: null }, 200_000n, 1)).toBe(200_000n);
  });

  it("takes the fixed advance per unit", () => {
    expect(advanceDuePaisa({ advanceType: "FIXED", advancePercent: null, advancePaisa: 50_000n }, 200_000n, 2)).toBe(100_000n);
  });

  it("reports the payment state from what was actually paid", () => {
    expect(reservationPaymentStatus(0n, 0n)).toBe("NO_PAYMENT_REQUIRED");
    expect(reservationPaymentStatus(100n, 0n)).toBe("PENDING");
    expect(reservationPaymentStatus(100n, 40n)).toBe("PARTIALLY_PAID");
    expect(reservationPaymentStatus(100n, 100n)).toBe("PAID");
  });

  it("keeps the outstanding balance separate from the advance", () => {
    expect(outstandingPaisa(100_000n, 2, 60_000n)).toBe(140_000n);
    expect(outstandingPaisa(100_000n, 1, 100_000n)).toBe(0n);
  });

  it("accepts reservations only inside an active window", () => {
    expect(acceptsReservations("ACTIVE", new Date("2026-12-01T00:00:00Z"), new Date("2026-12-20T00:00:00Z"), now)).toBe(true);
    expect(acceptsReservations("ACTIVE", new Date("2026-12-11T00:00:00Z"), null, now)).toBe(false);
    expect(acceptsReservations("ACTIVE", new Date("2026-12-01T00:00:00Z"), new Date("2026-12-09T00:00:00Z"), now)).toBe(false);
    expect(acceptsReservations("CLOSED", new Date("2026-12-01T00:00:00Z"), null, now)).toBe(false);
    expect(acceptsReservations("PENDING_APPROVAL", new Date("2026-12-01T00:00:00Z"), null, now)).toBe(false);
  });

  it("blocks the normal cart only while a campaign owns the listing", () => {
    expect(preOrderBlocksSale("ACTIVE")).toBe(true);
    expect(preOrderBlocksSale("ALLOCATING")).toBe(true);
    expect(preOrderBlocksSale("FULFILLING")).toBe(true);
    expect(preOrderBlocksSale("COMPLETED")).toBe(false);
    expect(preOrderBlocksSale("SUSPENDED")).toBe(false);
    expect(preOrderBlocksSale(null)).toBe(false);
  });

  it("gives the customer an actionable message instead of a silent failure", () => {
    expect(() => assertNotPreOrder("ACTIVE")).toThrow(BadRequestException);
    expect(() => assertNotPreOrder("COMPLETED")).not.toThrow();
  });
});
