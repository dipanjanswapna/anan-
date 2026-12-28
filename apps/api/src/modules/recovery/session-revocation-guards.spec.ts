import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { RecoveryService } from "./recovery.service";

/**
 * The one admin recovery write (PATCH :id/retry) mirrors its upfront
 * PLATFORM_MANAGE check inside the writing transaction. Worker writes
 * (enqueue/claim/complete/fail) have no user session and stay unguarded.
 */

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
    recoveryJob: {
      findUnique: jest.fn(async () => ({ id: "job-1", status: "DEAD_LETTER" })),
      update: jest.fn(async () => ({ id: "job-1", status: "PENDING" })),
    },
  };
  const prisma: any = { $transaction: jest.fn(async (fn: any) => fn(tx)) };
  return { service: new RecoveryService(prisma), tx };
}

describe("recovery retry session-revocation guard", () => {
  it("refuses a session revoked after the upfront check, before requeueing", async () => {
    const { service, tx } = makeService(null);
    await expect(service.retry("job-1", "session-1")).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.recoveryJob.update).not.toHaveBeenCalled();
  });

  it("refuses when PLATFORM_MANAGE was removed after the upfront check", async () => {
    const { service, tx } = makeService(liveSession([]));
    await expect(service.retry("job-1", "session-1")).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.recoveryJob.update).not.toHaveBeenCalled();
  });

  it("allows a live permitted session to retry", async () => {
    const { service, tx } = makeService(liveSession());
    const result = await service.retry("job-1", "session-1");
    expect(result.status).toBe("PENDING");
    expect(tx.recoveryJob.update).toHaveBeenCalled();
  });
});
