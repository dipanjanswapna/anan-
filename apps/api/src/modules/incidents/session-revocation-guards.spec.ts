import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { IncidentService } from "./incident.service";

/**
 * The four admin incident transitions (escalate/recover/resolve/close) all
 * run through transition(): the upfront PLATFORM_MANAGE check is mirrored
 * inside the writing transaction, so a session revoked — or a permission
 * removed — after that check is refused before any write.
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
    systemIncident: {
      update: jest.fn(async () => ({ id: "inc-1", status: "INVESTIGATING" })),
    },
    incidentAction: { create: jest.fn(async () => ({})) },
  };
  const prisma: any = {
    systemIncident: {
      findUnique: jest.fn(async () => ({
        id: "inc-1",
        status: "OPEN",
        resolutionEvidence: null,
      })),
    },
    $transaction: jest.fn(async (fn: any) => fn(tx)),
  };
  return { service: new IncidentService(prisma), tx };
}

describe("incident transition session-revocation guard", () => {
  it("refuses a session revoked after the upfront check, before any write", async () => {
    const { service, tx } = makeService(null);
    await expect(
      service.transition("inc-1", "INVESTIGATING", { actorUserId: "admin-1", sessionId: "session-1" }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.systemIncident.update).not.toHaveBeenCalled();
    expect(tx.incidentAction.create).not.toHaveBeenCalled();
  });

  it("refuses when PLATFORM_MANAGE was removed after the upfront check", async () => {
    const { service, tx } = makeService(liveSession([]));
    await expect(
      service.transition("inc-1", "INVESTIGATING", { actorUserId: "admin-1", sessionId: "session-1" }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.systemIncident.update).not.toHaveBeenCalled();
  });

  it("allows a live permitted session to transition", async () => {
    const { service, tx } = makeService(liveSession());
    const result = await service.transition("inc-1", "INVESTIGATING", {
      actorUserId: "admin-1",
      sessionId: "session-1",
      note: "looking",
    });
    expect(result.status).toBe("INVESTIGATING");
    expect(tx.systemIncident.update).toHaveBeenCalled();
    expect(tx.incidentAction.create).toHaveBeenCalled();
  });
});
