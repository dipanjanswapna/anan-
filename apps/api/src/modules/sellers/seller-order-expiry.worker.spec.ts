/**
 * Acceptance-timeout expiry must use the central parent-order aggregator.
 *
 * Regression for the old expiry path that wrote PROCESSING whenever any
 * sibling was accepted, even when another parcel was already DELIVERED.
 */
import { SellerOrderExpiryWorker } from "./seller-order-expiry.worker";

function harness(siblingStatuses: string[], existingParentStatus = "PENDING_SELLER_ACCEPTANCE") {
  const parentUpdates: Array<Record<string, unknown>> = [];
  const tx = {
    sellerOrder: {
      findUnique: jest.fn(async () => ({
        id: "so1",
        status: "PENDING_ACCEPTANCE",
        acceptanceDeadlineAt: new Date(Date.now() - 60_000),
        items: [],
        seller: { storeName: "Store A" },
        order: { id: "o1" },
      })),
      updateMany: jest.fn(async () => ({ count: 1 })),
      findMany: jest.fn(async () => [
        { status: "CANCELLED" },
        ...siblingStatuses.map((status) => ({ status })),
      ]),
    },
    orderEvent: { create: jest.fn(async () => ({})) },
    order: {
      findUnique: jest.fn(async () => ({ status: existingParentStatus, paymentMethod: "CASH_ON_DELIVERY", paymentStatus: "UNPAID" })),
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        parentUpdates.push(data);
        return {};
      }),
    },
    adminNotification: { create: jest.fn(async () => ({})) },
  };
  const prisma = { $transaction: jest.fn() };
  const config = { get: jest.fn(() => 60_000) };
  const worker = new SellerOrderExpiryWorker(prisma as never, config as never);
  return { worker, tx, parentUpdates };
}

describe("SellerOrderExpiryWorker parent aggregation", () => {
  it("marks the parent PARTIALLY_COMPLETED when a delivered sibling exists", async () => {
    const { worker, tx, parentUpdates } = harness(["DELIVERED"]);
    await (worker as unknown as { expireOne(tx: unknown, id: string): Promise<void> }).expireOne(tx, "so1");
    expect(tx.sellerOrder.updateMany).toHaveBeenCalledWith({ where: { id: "so1", status: "PENDING_ACCEPTANCE" }, data: { status: "CANCELLED" } });
    expect(parentUpdates).toEqual([{ status: "PARTIALLY_COMPLETED" }]);
  });

  it("marks the parent CANCELLED when every sibling is closed", async () => {
    const { worker, tx, parentUpdates } = harness(["REJECTED", "CANCELLED"]);
    await (worker as unknown as { expireOne(tx: unknown, id: string): Promise<void> }).expireOne(tx, "so1");
    expect(parentUpdates).toEqual([{ status: "CANCELLED" }]);
  });

  it("marks the parent PARTIALLY_SHIPPED for a mixed shipped and delivered order", async () => {
    const { worker, tx, parentUpdates } = harness(["SHIPPED", "DELIVERED"]);
    await (worker as unknown as { expireOne(tx: unknown, id: string): Promise<void> }).expireOne(tx, "so1");
    expect(parentUpdates).toEqual([{ status: "PARTIALLY_SHIPPED" }]);
  });

  it("leaves the parent unchanged while a sibling still waits for acceptance", async () => {
    const { worker, tx, parentUpdates } = harness(["PENDING_ACCEPTANCE", "DELIVERED"]);
    await (worker as unknown as { expireOne(tx: unknown, id: string): Promise<void> }).expireOne(tx, "so1");
    expect(parentUpdates).toEqual([]);
  });

  it("is idempotent when the parent already has the derived status", async () => {
    const { worker, tx, parentUpdates } = harness(["DELIVERED"], "PARTIALLY_COMPLETED");
    await (worker as unknown as { expireOne(tx: unknown, id: string): Promise<void> }).expireOne(tx, "so1");
    expect(parentUpdates).toEqual([]);
  });
});
