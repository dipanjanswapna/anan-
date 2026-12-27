import { RefundVerifyRecoveryHandler } from "./refund-verify-recovery.handler";

function job(overrides: Record<string, any> = {}) {
  return { id: "job-1", operation: "REFUND_VERIFY", relatedEntityId: "refund-1", ...overrides };
}

describe("refund verify recovery handler", () => {
  it("registers the REFUND_VERIFY handler", () => {
    const registry = { register: jest.fn(), get: jest.fn(), registeredOperations: jest.fn() };
    new RefundVerifyRecoveryHandler(registry as any, {} as any).onModuleInit();
    expect(registry.register).toHaveBeenCalledWith("REFUND_VERIFY", expect.any(Function));
  });

  it("completes when the provider confirms the refund", async () => {
    const registry = { register: jest.fn() };
    const refunds = {
      statusOf: jest.fn().mockResolvedValue({ id: "refund-1", status: "REVIEW_REQUIRED" }),
      verifyStuckRefundForAdmin: jest.fn().mockResolvedValue({ status: "COMPLETED", refund: { id: "refund-1" } }),
    };
    const handler = new RefundVerifyRecoveryHandler(registry as any, refunds as any);
    const result = await handler.handle(job() as any);
    expect(result.note).toContain("confirmed");
    expect(refunds.verifyStuckRefundForAdmin).toHaveBeenCalledWith("refund-1");
  });

  it("throws when the provider has not confirmed yet", async () => {
    const registry = { register: jest.fn() };
    const refunds = {
      statusOf: jest.fn().mockResolvedValue({ id: "refund-1", status: "REVIEW_REQUIRED" }),
      verifyStuckRefundForAdmin: jest.fn().mockResolvedValue({ status: "REVIEW_REQUIRED", message: "Not confirmed yet." }),
    };
    const handler = new RefundVerifyRecoveryHandler(registry as any, refunds as any);
    await expect(handler.handle(job() as any)).rejects.toThrow("Not confirmed yet.");
  });

  it("never calls the provider for a completed refund", async () => {
    const registry = { register: jest.fn() };
    const refunds = {
      statusOf: jest.fn().mockResolvedValue({ id: "refund-1", status: "COMPLETED" }),
      verifyStuckRefundForAdmin: jest.fn(),
    };
    const handler = new RefundVerifyRecoveryHandler(registry as any, refunds as any);
    const result = await handler.handle(job() as any);
    expect(result.note).toContain("already completed");
    expect(refunds.verifyStuckRefundForAdmin).not.toHaveBeenCalled();
  });

  it("throws when the job has no refund id", async () => {
    const registry = { register: jest.fn() };
    const refunds = { statusOf: jest.fn(), verifyStuckRefundForAdmin: jest.fn() };
    const handler = new RefundVerifyRecoveryHandler(registry as any, refunds as any);
    await expect(handler.handle(job({ relatedEntityId: null }) as any)).rejects.toThrow("no refund id");
  });
});