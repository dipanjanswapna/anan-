import { ConflictException, NotFoundException } from "@nestjs/common";
import { DigitalFulfillmentService } from "./digital-fulfillment.service";
import { isSupplierUncertain, SUPPLIER_UNCERTAIN_PREFIX } from "./digital-provider";

/**
 * Recovery rules for a paid digital order that stopped mid-fulfilment.
 * These cover the paths where no customer request and no supplier callback
 * will ever move the item again.
 */
describe("digital fulfilment recovery", () => {
  const actor = { userId: "admin-1", role: "ADMIN" };

  function serviceWith(prisma: Record<string, unknown>) {
    const service = new DigitalFulfillmentService(prisma as never, { release: jest.fn(), commit: jest.fn() } as never);
    (service as unknown as { processOrder: jest.Mock }).processOrder = jest.fn().mockResolvedValue({});
    return service;
  }

  describe("isSupplierUncertain", () => {
    it("marks only the abandoned-claim message", () => {
      expect(isSupplierUncertain(`${SUPPLIER_UNCERTAIN_PREFIX} worker stopped`)).toBe(true);
      expect(isSupplierUncertain("No codes are in stock for this plan.")).toBe(false);
      expect(isSupplierUncertain(null)).toBe(false);
      expect(isSupplierUncertain(undefined)).toBe(false);
    });
  });

  describe("retry", () => {
    it("refuses an item whose supplier call may already have delivered", async () => {
      const updateMany = jest.fn();
      const create = jest.fn();
      const service = serviceWith({
        digitalOrderItem: {
          findMany: jest.fn().mockResolvedValue([
            { id: "i1", lastError: `${SUPPLIER_UNCERTAIN_PREFIX} worker stopped`, product: { nameEn: "Netflix 1 month" } },
          ]),
          updateMany,
        },
        digitalOrderEvent: { create },
      });

      await expect(service.retry("o1", actor)).rejects.toBeInstanceOf(ConflictException);
      expect(updateMany).not.toHaveBeenCalled();
      expect(create).not.toHaveBeenCalled();
    });

    it("retries after the operator confirms the supplier did not deliver", async () => {
      const updateMany = jest.fn().mockResolvedValue({ count: 1 });
      const create = jest.fn().mockResolvedValue({});
      const service = serviceWith({
        digitalOrderItem: {
          findMany: jest.fn().mockResolvedValue([
            { id: "i1", lastError: `${SUPPLIER_UNCERTAIN_PREFIX} worker stopped`, product: { nameEn: "Netflix 1 month" } },
          ]),
          updateMany,
        },
        digitalOrderEvent: { create },
      });

      await service.retry("o1", actor, { confirmSupplierChecked: true });
      expect(updateMany).toHaveBeenCalledWith({
        where: { id: { in: ["i1"] } },
        data: expect.objectContaining({ fulfillmentStatus: "QUEUED", attempts: 0, claimExpiresAt: null }),
      });
      expect(create.mock.calls[0][0].data.note).toContain("confirmed the supplier did not deliver");
      expect((service as unknown as { processOrder: jest.Mock }).processOrder).toHaveBeenCalledWith("o1", actor);
    });

    it("retries a plain failed item without confirmation", async () => {
      const service = serviceWith({
        digitalOrderItem: {
          findMany: jest.fn().mockResolvedValue([{ id: "i1", lastError: "Supplier responded with HTTP 503.", product: { nameEn: "X" } }]),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        digitalOrderEvent: { create: jest.fn().mockResolvedValue({}) },
      });
      await service.retry("o1", actor);
      expect((service as unknown as { processOrder: jest.Mock }).processOrder).toHaveBeenCalled();
    });

    it("rejects when there is nothing to retry", async () => {
      const service = serviceWith({ digitalOrderItem: { findMany: jest.fn().mockResolvedValue([]) } });
      await expect(service.retry("o1", actor)).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe("processStalledQueuedOrders", () => {
    it("re-processes each stalled order and survives one failure", async () => {
      const findMany = jest.fn().mockResolvedValue([{ orderId: "o1" }, { orderId: "o2" }]);
      const service = serviceWith({ digitalOrderItem: { findMany } });
      const processOrder = (service as unknown as { processOrder: jest.Mock }).processOrder;
      processOrder.mockRejectedValueOnce(new Error("supplier down")).mockResolvedValueOnce({});

      const recovered = await service.processStalledQueuedOrders();

      expect(recovered).toEqual(["o2"]);
      const where = findMany.mock.calls[0][0].where;
      expect(where.fulfillmentStatus).toBe("QUEUED");
      expect(where.updatedAt.lt).toBeInstanceOf(Date);
      expect(where.order.status.in).toContain("QUEUED");
      expect(where.order.status.in).not.toContain("PENDING_PAYMENT");
    });

    it("does nothing when no order is stalled", async () => {
      const service = serviceWith({ digitalOrderItem: { findMany: jest.fn().mockResolvedValue([]) } });
      expect(await service.processStalledQueuedOrders()).toEqual([]);
      expect((service as unknown as { processOrder: jest.Mock }).processOrder).not.toHaveBeenCalled();
    });
  });

  describe("deliverManually", () => {
    function txReturning(item: Record<string, unknown>) {
      return {
        digitalOrderItem: { findFirst: jest.fn().mockResolvedValue(item), update: jest.fn() },
        digitalDelivery: { create: jest.fn() },
        digitalOrderEvent: { create: jest.fn() },
      };
    }

    it("refuses while a supplier call holds a live claim", async () => {
      const tx = txReturning({
        id: "i1",
        fulfillmentStatus: "PROCESSING",
        claimExpiresAt: new Date(Date.now() + 60_000),
        order: { status: "QUEUED" },
        product: { deliveryMode: "PROVIDER_API" },
      });
      const service = serviceWith({ $transaction: async (fn: (t: unknown) => unknown) => fn(tx) });

      await expect(service.deliverManually("o1", "i1", actor, "sent by hand")).rejects.toBeInstanceOf(ConflictException);
      expect(tx.digitalDelivery.create).not.toHaveBeenCalled();
    });

    it("allows manual delivery after the claim expired", async () => {
      const tx = txReturning({
        id: "i1",
        fulfillmentStatus: "PROCESSING",
        claimExpiresAt: new Date(Date.now() - 60_000),
        order: { status: "QUEUED" },
        product: { deliveryMode: "PROVIDER_API" },
      });
      const service = serviceWith({
        $transaction: async (fn: (t: unknown) => unknown) => fn(tx),
        digitalOrder: { findFirst: jest.fn().mockResolvedValue(null) },
      });
      (service as unknown as { recompute: jest.Mock }).recompute = jest.fn().mockResolvedValue(undefined);

      // The delivery write happens; the final read fails only because the fake
      // database has no order to return.
      await expect(service.deliverManually("o1", "i1", actor, "sent by hand")).rejects.toBeInstanceOf(NotFoundException);
      expect(tx.digitalDelivery.create).toHaveBeenCalledWith({ data: { orderId: "o1", itemId: "i1", type: "MANUAL", note: "sent by hand" } });
      expect((service as unknown as { recompute: jest.Mock }).recompute).toHaveBeenCalledWith("o1", actor);
    });
  });
});

/**
 * The sweep must settle every stuck paid order even when one row is broken,
 * tell a human when a provider claim expires, and let an operator release a
 * claim now without waiting for the next tick.
 */
describe("digital claim sweep isolation and manual release", () => {
  const actor = { userId: "admin-1", role: "ADMIN" };
  const system = { userId: null, role: "SYSTEM" };

  function txWith(item: Record<string, unknown> | null, hooks: { throwOnFind?: boolean } = {}) {
    const tx = {
      digitalOrderItem: {
        findFirst: jest.fn(async () => {
          if (hooks.throwOnFind) throw new Error("lock timeout");
          return item;
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      digitalOrderEvent: { create: jest.fn().mockResolvedValue({}) },
      adminNotification: { upsert: jest.fn().mockResolvedValue({}) },
    };
    return tx;
  }

  function serviceWith(prisma: Record<string, unknown>) {
    const service = new DigitalFulfillmentService(prisma as never, { release: jest.fn(), commit: jest.fn() } as never);
    (service as unknown as { processOrder: jest.Mock }).processOrder = jest.fn().mockResolvedValue({});
    (service as unknown as { recompute: jest.Mock }).recompute = jest.fn().mockResolvedValue(undefined);
    return service;
  }

  it("keeps sweeping after one candidate throws", async () => {
    const brokenTx = txWith(null, { throwOnFind: true });
    const goodTx = txWith({
      id: "i2",
      orderId: "o2",
      fulfillmentStatus: "PROCESSING",
      claimExpiresAt: new Date(Date.now() - 60_000),
      updatedAt: new Date(Date.now() - 60_000),
      product: { deliveryMode: "INSTANT_DOWNLOAD", nameEn: "Guide" },
      order: { status: "PAID", orderNumber: "D-2" },
    });
    let call = 0;
    const service = serviceWith({
      digitalOrderItem: { findMany: jest.fn().mockResolvedValue([{ id: "i1", orderId: "o1" }, { id: "i2", orderId: "o2" }]) },
      $transaction: async (fn: (tx: unknown) => unknown) => fn(call++ === 0 ? brokenTx : goodTx),
    });

    const result = await service.recoverExpiredClaims();

    expect(result.failed).toEqual(["i1"]);
    expect(result.recovered).toEqual(["o2"]);
    expect(goodTx.digitalOrderItem.update).toHaveBeenCalledWith({
      where: { id: "i2" },
      data: { fulfillmentStatus: "QUEUED", claimOwner: null, claimExpiresAt: null },
    });
  });

  it("alerts a human when a provider claim expires", async () => {
    const tx = txWith({
      id: "i1",
      orderId: "o1",
      fulfillmentStatus: "PROCESSING",
      claimExpiresAt: new Date(Date.now() - 60_000),
      updatedAt: new Date(Date.now() - 60_000),
      product: { deliveryMode: "PROVIDER_API", nameEn: "Netflix 1 month" },
      order: { status: "PAID", orderNumber: "D-9" },
    });
    const service = serviceWith({
      digitalOrderItem: { findMany: jest.fn().mockResolvedValue([{ id: "i1", orderId: "o1" }]) },
      $transaction: async (fn: (tx: unknown) => unknown) => fn(tx),
    });

    const result = await service.recoverExpiredClaims();

    expect(result.reviewed).toEqual(["o1"]);
    const call = tx.adminNotification.upsert.mock.calls[0][0];
    expect(call.where).toEqual({ dedupeKey: "digital-claim-expired:i1" });
    expect(call.create.type).toBe("DIGITAL_CLAIM_EXPIRED");
    expect(call.create.message).toContain("D-9");
  });

  it("clamps the sweep batch so a huge queue cannot run for minutes", async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const service = serviceWith({ digitalOrderItem: { findMany } });
    await service.recoverExpiredClaims(1000);
    expect(findMany.mock.calls[0][0].take).toBe(100);
  });

  it("refuses to release a claim that is still live", async () => {
    const service = serviceWith({
      digitalOrderItem: {
        findFirst: jest.fn().mockResolvedValue({
          id: "i1",
          fulfillmentStatus: "PROCESSING",
          claimExpiresAt: new Date(Date.now() + 60_000),
        }),
      },
    });
    await expect(service.releaseStuckClaim("o1", "i1", actor)).rejects.toBeInstanceOf(ConflictException);
    expect((service as unknown as { processOrder: jest.Mock }).processOrder).not.toHaveBeenCalled();
  });

  it("refuses an item that is not PROCESSING", async () => {
    const service = serviceWith({
      digitalOrderItem: { findFirst: jest.fn().mockResolvedValue({ id: "i1", fulfillmentStatus: "SUCCEEDED", claimExpiresAt: null }) },
    });
    await expect(service.releaseStuckClaim("o1", "i1", actor)).rejects.toBeInstanceOf(ConflictException);
  });

  it("releases an expired local claim and delivers it again", async () => {
    const tx = txWith({
      id: "i1",
      orderId: "o1",
      fulfillmentStatus: "PROCESSING",
      claimExpiresAt: new Date(Date.now() - 60_000),
      updatedAt: new Date(Date.now() - 60_000),
      product: { deliveryMode: "CODE_POOL", nameEn: "Gift card" },
      order: { status: "PAID", orderNumber: "D-3" },
    });
    const service = serviceWith({
      digitalOrderItem: {
        findFirst: jest.fn().mockResolvedValue({ id: "i1", fulfillmentStatus: "PROCESSING", claimExpiresAt: new Date(Date.now() - 60_000) }),
      },
      $transaction: async (fn: (tx: unknown) => unknown) => fn(tx),
    });

    const result = await service.releaseStuckClaim("o1", "i1", actor);

    expect(result.outcome).toBe("requeue");
    expect((service as unknown as { processOrder: jest.Mock }).processOrder).toHaveBeenCalledWith("o1", actor);
  });

  it("reports a missing item", async () => {
    const service = serviceWith({ digitalOrderItem: { findFirst: jest.fn().mockResolvedValue(null) } });
    await expect(service.releaseStuckClaim("o1", "nope", actor)).rejects.toBeInstanceOf(NotFoundException);
    expect(system.role).toBe("SYSTEM");
  });
});
