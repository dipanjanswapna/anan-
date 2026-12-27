import { RecoveryService } from "./recovery.service";

describe("recovery service", () => {
  it("enqueues a job", async () => {
    const created = { id: "job-1", jobKey: "recovery:k", status: "PENDING" };
    const prisma: any = {
      recoveryJob: {
        upsert: jest.fn().mockResolvedValue(created),
        findUnique: jest.fn(),
        updateMany: jest.fn(),
        update: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
      },
    };
    const service = new RecoveryService(prisma);
    const result = await service.enqueue({ jobKey: "k", operation: "INCIDENT_REPLAY" });
    expect(result).toEqual(created);
    expect(prisma.recoveryJob.upsert).toHaveBeenCalled();
  });

  it("retries a job by setting it pending", async () => {
    const job = { id: "job-1", status: "DEAD_LETTER" };
    const updated = { ...job, status: "PENDING" };
    const prisma: any = {
      recoveryJob: {
        findUnique: jest.fn().mockResolvedValue(job),
        update: jest.fn().mockResolvedValue(updated),
        upsert: jest.fn(),
        updateMany: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
      },
    };
    const service = new RecoveryService(prisma);
    const result = await service.retry("job-1");
    expect(result.status).toBe("PENDING");
  });

  it("completes an owned processing job", async () => {
    const prisma: any = {
      recoveryJob: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUnique: jest.fn().mockResolvedValue({ id: "job-1", status: "COMPLETED" }),
        upsert: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        update: jest.fn(),
      },
    };
    const service = new RecoveryService(prisma);
    const result = await service.complete("job-1", "worker-1");
    expect(result!.status).toBe("COMPLETED");
  });
});