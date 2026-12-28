import { IncidentService } from "./incident.service";

describe("incident service", () => {
  it("records a new incident and an action", async () => {
    const created = { id: "inc-1", incidentKey: "application:unknown:core:none:none:none", status: "OPEN" };
    const tx = {
      systemIncident: { create: jest.fn().mockResolvedValue(created) },
      incidentAction: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma: any = {
      systemIncident: { findUnique: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn().mockImplementation(async (fn: any) => fn(tx)),
    };
    const service = new IncidentService(prisma);
    const result = await service.record({ code: "UNKNOWN", message: "boom", financialExposure: false });
    expect(result).toEqual(created);
    expect(tx.systemIncident.create).toHaveBeenCalled();
    expect(tx.incidentAction.create).toHaveBeenCalled();
  });

  it("updates an existing incident instead of duplicating it", async () => {
    const existing = {
      id: "inc-1",
      incidentKey: "application:unknown:core:none:none:none",
      status: "OPEN",
      severity: "MEDIUM",
      attemptCount: 1,
      firstOccurrenceAt: new Date(Date.now() - 60000),
      financialExposure: false,
      sanitizedMessage: null,
      resolvedAt: null,
      resolvedByUserId: null,
    };
    const updated = { ...existing, attemptCount: 2, status: "OPEN" };
    const prisma: any = {
      systemIncident: {
        findUnique: jest.fn().mockResolvedValue(existing),
        update: jest.fn().mockResolvedValue(updated),
      },
      incidentAction: { create: jest.fn().mockResolvedValue({}) },
    };
    const service = new IncidentService(prisma);
    const result = await service.record({ code: "UNKNOWN", message: "boom again" });
    expect(result.attemptCount).toBe(2);
    expect(prisma.systemIncident.update).toHaveBeenCalled();
    expect(prisma.incidentAction.create).toHaveBeenCalled();
  });

  it("requires a note or evidence to resolve", async () => {
    const prisma: any = {
      systemIncident: { findUnique: jest.fn().mockResolvedValue({ id: "inc-1", status: "OPEN" }) },
      $transaction: jest.fn(),
    };
    const service = new IncidentService(prisma);
    await expect(service.transition("inc-1", "RESOLVED", { sessionId: "session-1" })).rejects.toThrow();
  });
});