import { UnauthorizedException } from "@nestjs/common";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { ChatService } from "./chat.service";

/**
 * KI-116 representative chat writes: the upfront actor check passes, then
 * the session is revoked (or the seller suspended / admin permission
 * removed) before the writing transaction. The in-transaction guard must
 * refuse before any write mock is touched; a live session still writes.
 */

const TOKEN = `Bearer ${"t".repeat(48)}`;

function txRunner(tx: unknown) {
  return jest.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(tx));
}

function revokedTx<T extends Record<string, unknown>>(extra: T) {
  return {
    $executeRaw: jest.fn(async () => [{ locked: true }]),
    customerSession: { findFirst: jest.fn(async () => null) },
    user: { findUnique: jest.fn(async () => ({ chatBlockedAt: null })) },
    ...extra,
  };
}

function liveTx<T extends Record<string, unknown>>(extra: T) {
  return {
    $executeRaw: jest.fn(async () => [{ locked: true }]),
    customerSession: {
      findFirst: jest.fn(async () => ({
        id: "session-1",
        userId: "user-1",
        user: {
          id: "user-1",
          role: "ADMIN",
          isSuperAdmin: false,
          adminPermissions: [{ permission: ADMIN_PERMISSIONS.CATALOG_MANAGE }],
          sellerProfile: { id: "seller-1", status: "APPROVED", verifiedAt: new Date() },
        },
      })),
    },
    user: { findUnique: jest.fn(async () => ({ chatBlockedAt: null })) },
    ...extra,
  };
}

function upfrontSession(role: "CUSTOMER" | "SELLER" | "ADMIN") {
  return {
    findFirst: jest.fn(async () => ({
      id: "session-1",
      user: {
        id: "user-1",
        name: "User",
        role,
        chatBlockedAt: null,
        sellerProfile:
          role === "SELLER"
            ? { id: "seller-1", storeName: "Shop", storeSlug: "shop", status: "APPROVED" }
            : null,
      },
    })),
    update: jest.fn(async () => ({})),
  };
}

function participant(role: "BUYER" | "SELLER") {
  return {
    findUnique: jest.fn(async () => ({
      id: "participant-1",
      role,
      lastReadAt: null,
      lastSeenAt: null,
      unreadCount: 1,
      archivedAt: null,
      hiddenAt: null,
      conversation: {
        id: "conv-1",
        buyerUserId: "user-1",
        sellerId: "seller-1",
        productId: "product-1",
        orderId: null,
        seller: { userId: "seller-user-1" },
      },
    })),
  };
}

describe("chat write session guards (KI-116)", () => {
  it("customer mark-read refuses a revoked session, writes nothing", async () => {
    const tx = revokedTx({
      conversationParticipant: { update: jest.fn(async () => ({})) },
      chatNotification: { updateMany: jest.fn(async () => ({ count: 1 })) },
    });
    const prisma = {
      $transaction: txRunner(tx),
      customerSession: upfrontSession("CUSTOMER"),
      conversationParticipant: participant("BUYER"),
    };
    const service = new ChatService(prisma as never);
    await expect(service.markRead(TOKEN, "conv-1")).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.conversationParticipant.update).not.toHaveBeenCalled();
    expect(tx.chatNotification.updateMany).not.toHaveBeenCalled();
  });

  it("customer mark-read allowed path still writes", async () => {
    const tx = liveTx({
      conversationParticipant: { update: jest.fn(async () => ({})) },
      chatNotification: { updateMany: jest.fn(async () => ({ count: 1 })) },
    });
    const prisma = {
      $transaction: txRunner(tx),
      customerSession: upfrontSession("CUSTOMER"),
      conversationParticipant: participant("BUYER"),
    };
    const service = new ChatService(prisma as never);
    await expect(service.markRead(TOKEN, "conv-1")).resolves.toMatchObject({ conversationId: "conv-1" });
    expect(tx.conversationParticipant.update).toHaveBeenCalled();
  });

  it("seller typing refuses when the seller session is revoked/suspended", async () => {
    const tx = revokedTx({
      conversationParticipant: { update: jest.fn(async () => ({})) },
    });
    const prisma = {
      $transaction: txRunner(tx),
      customerSession: upfrontSession("SELLER"),
      conversationParticipant: participant("SELLER"),
    };
    const service = new ChatService(prisma as never);
    await expect(service.setTyping(TOKEN, "conv-1", true)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.conversationParticipant.update).not.toHaveBeenCalled();
  });

  it("seller typing allowed path still writes", async () => {
    const tx = liveTx({
      conversationParticipant: { update: jest.fn(async () => ({})) },
    });
    const prisma = {
      $transaction: txRunner(tx),
      customerSession: upfrontSession("SELLER"),
      conversationParticipant: participant("SELLER"),
    };
    const service = new ChatService(prisma as never);
    await expect(service.setTyping(TOKEN, "conv-1", true)).resolves.toEqual({
      conversationId: "conv-1",
      typing: true,
    });
    expect(tx.conversationParticipant.update).toHaveBeenCalled();
  });

  it("admin report review refuses a revoked admin session, writes nothing", async () => {
    const tx = revokedTx({
      chatReport: { update: jest.fn(async () => ({})) },
      chatAuditLog: { create: jest.fn(async () => ({})) },
      adminNotification: { updateMany: jest.fn(async () => ({ count: 1 })) },
    });
    const prisma = {
      $transaction: txRunner(tx),
      customerSession: upfrontSession("ADMIN"),
      chatReport: {
        findUnique: jest.fn(async () => ({
          id: "report-1",
          conversationId: "conv-1",
          reportedUserId: "user-2",
          status: "OPEN",
        })),
      },
    };
    const access = {
      require: jest.fn(async () => ({
        id: "user-1",
        role: "ADMIN",
        isSuperAdmin: false,
        permissions: [ADMIN_PERMISSIONS.CATALOG_MANAGE],
        sessionId: "session-1",
      })),
    };
    const service = new ChatService(prisma as never, access as never);
    await expect(
      service.adminReviewReport(TOKEN, "report-1", { status: "RESOLVED", action: "NONE" } as never),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.chatReport.update).not.toHaveBeenCalled();
    expect(tx.chatAuditLog.create).not.toHaveBeenCalled();
  });

  it("admin report review allowed path still writes", async () => {
    const tx = liveTx({
      chatReport: { update: jest.fn(async () => ({})) },
      chatAuditLog: { create: jest.fn(async () => ({})) },
      adminNotification: { updateMany: jest.fn(async () => ({ count: 1 })) },
    });
    const prisma = {
      $transaction: txRunner(tx),
      customerSession: upfrontSession("ADMIN"),
      chatReport: {
        findUnique: jest.fn(async () => ({
          id: "report-1",
          conversationId: "conv-1",
          reportedUserId: "user-2",
          status: "OPEN",
        })),
      },
    };
    const access = {
      require: jest.fn(async () => ({
        id: "user-1",
        role: "ADMIN",
        isSuperAdmin: false,
        permissions: [ADMIN_PERMISSIONS.CATALOG_MANAGE],
        sessionId: "session-1",
      })),
    };
    const service = new ChatService(prisma as never, access as never);
    await expect(
      service.adminReviewReport(TOKEN, "report-1", { status: "RESOLVED", action: "NONE" } as never),
    ).resolves.toMatchObject({ reportId: "report-1", status: "RESOLVED" });
    expect(tx.chatReport.update).toHaveBeenCalled();
  });
});
