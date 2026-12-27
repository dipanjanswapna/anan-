import { RecoveryProcessor } from "./recovery.processor";

function mockPrisma(overrides: Record<string, any> = {}) {
  return {
    recoveryJob: {
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      findMany: jest.fn().mockResolvedValue([{ id: "job-1" }]),
      ...overrides,
    },
  };
}

describe("recovery processor", () => {
  it("does nothing when no handler is registered", async () => {
    const prisma = mockPrisma();
    const recovery = { claim: jest.fn(), complete: jest.fn(), fail: jest.fn() };
    const registry = { registeredOperations: jest.fn().mockReturnValue([]), get: jest.fn() };
    const processor = new RecoveryProcessor(prisma as any, recovery as any, registry as any);
    const summary = await processor.runOnce();
    expect(summary).toEqual({ claimed: 0, completed: 0, failed: 0, released: 0 });
    expect(prisma.recoveryJob.findMany).not.toHaveBeenCalled();
  });

  it("claims a due job, runs the handler and completes it", async () => {
    const prisma = mockPrisma();
    const job = { id: "job-1", operation: "REFUND_VERIFY", relatedEntityId: "refund-1" };
    const recovery = {
      claim: jest.fn().mockResolvedValue(job),
      complete: jest.fn().mockResolvedValue({}),
      fail: jest.fn(),
    };
    const handler = jest.fn().mockResolvedValue({ note: "checked" });
    const registry = { registeredOperations: jest.fn().mockReturnValue(["REFUND_VERIFY"]), get: jest.fn().mockReturnValue(handler) };
    const processor = new RecoveryProcessor(prisma as any, recovery as any, registry as any);
    const summary = await processor.runOnce();
    expect(summary).toEqual({ claimed: 1, completed: 1, failed: 0, released: 0 });
    expect(handler).toHaveBeenCalledWith(job);
    expect(recovery.complete).toHaveBeenCalledWith("job-1", expect.any(String), "checked");
    expect(recovery.fail).not.toHaveBeenCalled();
  });

  it("records a failure and keeps processing other jobs", async () => {
    const prisma = mockPrisma({ findMany: jest.fn().mockResolvedValue([{ id: "job-1" }, { id: "job-2" }]) });
    const job1 = { id: "job-1", operation: "REFUND_VERIFY" };
    const job2 = { id: "job-2", operation: "REFUND_VERIFY" };
    const recovery = {
      claim: jest.fn().mockResolvedValueOnce(job1).mockResolvedValueOnce(job2),
      complete: jest.fn().mockResolvedValue({}),
      fail: jest.fn().mockResolvedValue({}),
    };
    const handler = jest.fn().mockRejectedValueOnce(new Error("provider pending")).mockResolvedValueOnce({ note: "done" });
    const registry = { registeredOperations: jest.fn().mockReturnValue(["REFUND_VERIFY"]), get: jest.fn().mockReturnValue(handler) };
    const processor = new RecoveryProcessor(prisma as any, recovery as any, registry as any);
    const summary = await processor.runOnce();
    expect(summary).toEqual({ claimed: 2, completed: 1, failed: 1, released: 0 });
    expect(recovery.fail).toHaveBeenCalledWith("job-1", expect.any(String), expect.any(Error));
    expect(recovery.complete).toHaveBeenCalledWith("job-2", expect.any(String), "done");
  });

  it("releases an expired processing lease back to pending", async () => {
    const prisma = mockPrisma({
      updateMany: jest.fn().mockResolvedValue({ count: 2 }),
      findMany: jest.fn().mockResolvedValue([]),
    });
    const recovery = { claim: jest.fn(), complete: jest.fn(), fail: jest.fn() };
    const registry = { registeredOperations: jest.fn().mockReturnValue(["REFUND_VERIFY"]), get: jest.fn() };
    const processor = new RecoveryProcessor(prisma as any, recovery as any, registry as any);
    const summary = await processor.runOnce();
    expect(summary.released).toBe(2);
    expect(prisma.recoveryJob.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ status: "PROCESSING" }) }),
    );
  });
});