import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { OutboxStatus } from "@prisma/client";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { OutboxAdminService } from "./outbox-admin.service";

/**
 * Both admin outbox writes mirror the upfront PLATFORM_MANAGE check:
 * replay inside its writing transaction, dispatch-now as a re-check
 * immediately before the external-send sweep. The dispatcher's timer
 * sweep itself is a cron exception with no user session.
 */

const TOKEN = `Bearer ${"t".repeat(48)}`;

function liveSession(permissions: string[] = [ADMIN_PERMISSIONS.PLATFORM_MANAGE]) {
  return {
    id: "session-1",
    userId: "admin-1",
    user: {
      id: "admin-1",
      role: "STAFF",
      isSuperAdmin: false,
      adminPermissions: permissions.map((permission) => ({ permission })),
    },
  };
}

function makeService(session: unknown) {
  const tx: any = {
    $executeRaw: jest.fn(async () => [{ locked: true }]),
    customerSession: { findFirst: jest.fn(async () => session) },
    outboxEvent: {
      findUnique: jest.fn(async () => ({ id: "evt-1", status: OutboxStatus.DEAD_LETTER, eventType: "ORDER_PLACED" })),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    adminAuditLog: { create: jest.fn(async () => ({})) },
  };
  const prisma: any = { $transaction: jest.fn(async (fn: any) => fn(tx)) };
  const dispatcher: any = {
    runOnce: jest.fn(async () => ({ claimed: 0, processed: 0, retried: 0, deadLettered: 0 })),
  };
  const access: any = {
    require: jest.fn(async () => ({
      id: "admin-1",
      role: "STAFF",
      isSuperAdmin: false,
      permissions: [ADMIN_PERMISSIONS.PLATFORM_MANAGE],
      sessionId: "session-1",
    })),
  };
  return { service: new OutboxAdminService(prisma, dispatcher, access), tx, dispatcher };
}

describe("outbox admin session-revocation guards", () => {
  it("replay refuses a session revoked after the upfront check, before any write", async () => {
    const { service, tx } = makeService(null);
    await expect(service.replay(TOKEN, "evt-1")).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.outboxEvent.updateMany).not.toHaveBeenCalled();
    expect(tx.adminAuditLog.create).not.toHaveBeenCalled();
  });

  it("replay refuses when PLATFORM_MANAGE was removed after the upfront check", async () => {
    const { service, tx } = makeService(liveSession([]));
    await expect(service.replay(TOKEN, "evt-1")).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.outboxEvent.updateMany).not.toHaveBeenCalled();
  });

  it("replay allows a live permitted session", async () => {
    const { service, tx } = makeService(liveSession());
    const result = await service.replay(TOKEN, "evt-1");
    expect(result.status).toBe(OutboxStatus.PENDING);
    expect(tx.outboxEvent.updateMany).toHaveBeenCalled();
    expect(tx.adminAuditLog.create).toHaveBeenCalled();
  });

  it("dispatch-now refuses a revoked session before triggering external sends", async () => {
    const { service, dispatcher } = makeService(null);
    await expect(service.dispatchNow(TOKEN)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(dispatcher.runOnce).not.toHaveBeenCalled();
  });

  it("dispatch-now allows a live permitted session", async () => {
    const { service, dispatcher } = makeService(liveSession());
    await service.dispatchNow(TOKEN);
    expect(dispatcher.runOnce).toHaveBeenCalledTimes(1);
  });
});
