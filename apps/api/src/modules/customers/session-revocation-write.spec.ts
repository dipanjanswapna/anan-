import { UnauthorizedException } from "@nestjs/common";
import { SessionService } from "../auth/session.service";
import { CustomerCommerceService } from "./customer-commerce.service";
import { lockSessionForWrite } from "./customer-session";

/**
 * Session revocation vs parallel requests.
 *
 * Every route checks the session once, before it does the work. A request that
 * passed that check just before the owner signed out still ran to completion,
 * so a revoked session could still place an order.
 *
 * The write boundary now repeats the check inside the writing transaction,
 * behind a per-session lock that every revoke also takes:
 *  - a revoke that committed first makes the write refuse, and
 *  - a write that already holds the lock finishes before the revoke can land.
 *
 * There is no in-between state where a revoked session's write commits.
 */

const TOKEN = `Bearer ${"t".repeat(48)}`;

function sessionClient(session: { id: string; userId: string } | null, order: string[]) {
  return {
    $executeRaw: jest.fn(async () => {
      order.push("lock");
      return [{ locked: true }];
    }),
    customerSession: {
      findFirst: jest.fn(async () => {
        order.push("read");
        return session ? { ...session, userId: session.userId } : null;
      }),
    },
  };
}

describe("session revocation vs parallel requests", () => {
  it("a write whose session was revoked first is refused", async () => {
    const order: string[] = [];
    const tx = sessionClient(null, order);

    await expect(lockSessionForWrite(tx as never, "session-1")).rejects.toBeInstanceOf(UnauthorizedException);
    // The lock is taken before the session is read, so a concurrent revoke
    // cannot slip between the read and the write.
    expect(order).toEqual(["lock", "read"]);
  });

  it("returns the owner of a live session", async () => {
    const order: string[] = [];
    const tx = sessionClient({ id: "session-1", userId: "user-1" }, order);

    await expect(lockSessionForWrite(tx as never, "session-1")).resolves.toBe("user-1");
  });

  it("checkout stops before it writes an order when the session is revoked", async () => {
    const order: string[] = [];
    const tx = {
      ...sessionClient(null, order),
      order: { findUnique: jest.fn(async () => null), create: jest.fn(async () => ({})) },
    };
    const prisma = {
      $transaction: jest.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(tx)),
      customerSession: {
        // First lookup (before the transaction) still sees the session; the
        // revoke lands while the request is preparing the order.
        findFirst: jest.fn(async () => ({ id: "session-1", userId: "user-1" })),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      user: { findUnique: jest.fn(async () => ({ phone: "+8801712345678", normalizedPhone: "+8801712345678", phoneVerifiedAt: new Date() })) },
      order: { findUnique: jest.fn(async () => null) },
    };
    const service = new CustomerCommerceService(prisma as never, {} as never, {} as never);

    await expect(service.checkout(TOKEN, { idempotencyKey: "idem-1", paymentMethod: "COD" } as never))
      .rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.order.create).not.toHaveBeenCalled();
  });

  it("revoke takes the same session lock before it writes revokedAt", async () => {
    const order: string[] = [];
    const tx = {
      $executeRaw: jest.fn(async () => {
        order.push("lock");
        return [{ locked: true }];
      }),
      customerSession: {
        findFirst: jest.fn(async () => {
          order.push("read");
          return { id: "session-1" };
        }),
        updateMany: jest.fn(async () => {
          order.push("revoke");
          return { count: 1 };
        }),
      },
    };
    const prisma = {
      $transaction: jest.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(tx)),
    };
    const service = new SessionService(prisma as never);

    const result = await service.revoke(TOKEN);

    expect(result.revoked).toBe(true);
    expect(order).toEqual(["read", "lock", "revoke"]);
  });

  it("revoke-others locks every target session in sorted order before revoking", async () => {
    const locked: string[] = [];
    const tx = {
      $executeRaw: jest.fn(async (_strings: unknown, _cls: unknown, sessionId: string) => {
        locked.push(sessionId);
        return [{ locked: true }];
      }),
      customerSession: {
        findMany: jest.fn(async () => [{ id: "sess-b" }, { id: "sess-a" }, { id: "sess-b" }]),
        // The caller's own session is re-checked live inside the transaction.
        findFirst: jest.fn(async () => ({ id: "sess-own" })),
        updateMany: jest.fn(async () => ({ count: 2 })),
      },
    };
    const prisma = {
      customerSession: {
        findFirst: jest.fn(async () => ({ id: "sess-own", userId: "user-1" })),
      },
      $transaction: jest.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(tx)),
    };
    const service = new SessionService(prisma as never);

    const result = await service.revokeOtherSessions(TOKEN);

    expect(result.revoked).toBe(2);
    // Sorted + deduped (own session included for the live re-check), so two
    // bulk revokes cannot deadlock each other, and a guarded write on either
    // session serialises against this revoke.
    expect(locked).toEqual(["sess-a", "sess-b", "sess-own"]);
    expect(tx.customerSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userId: "user-1", id: { not: "sess-own" }, revokedAt: null }),
      }),
    );
  });

  it("order cancel stops before any write when the session was revoked", async () => {
    const order: string[] = [];
    const tx = {
      ...sessionClient(null, order),
      order: { findFirst: jest.fn(async () => null) },
    };
    const prisma = {
      $transaction: jest.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(tx)),
      customerSession: {
        findFirst: jest.fn(async () => ({ id: "session-1", userId: "user-1" })),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
    };
    const service = new CustomerCommerceService(prisma as never, {} as never, {} as never, {} as never);

    await expect(service.cancelOrder(TOKEN, "order-1")).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.order.findFirst).not.toHaveBeenCalled();
  });

  it("return request stops before any write when the session was revoked", async () => {
    const order: string[] = [];
    const tx = {
      ...sessionClient(null, order),
      sellerOrder: { findFirst: jest.fn(async () => null) },
    };
    const prisma = {
      $transaction: jest.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(tx)),
      customerSession: {
        findFirst: jest.fn(async () => ({ id: "session-1", userId: "user-1" })),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
    };
    const service = new CustomerCommerceService(prisma as never, {} as never, {} as never, {} as never);

    await expect(service.requestReturn(TOKEN, "seller-order-1", { reason: "DAMAGED" }))
      .rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.sellerOrder.findFirst).not.toHaveBeenCalled();
  });
});
