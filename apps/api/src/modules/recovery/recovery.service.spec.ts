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
    const tx: any = {
      $executeRaw: jest.fn().mockResolvedValue([{ locked: true }]),
      customerSession: {
        findFirst: jest.fn().mockResolvedValue({
          id: "session-1",
          userId: "admin-1",
          user: {
            id: "admin-1",
            role: "ADMIN",
            isSuperAdmin: false,
            adminPermissions: [{ permission: "platform:manage" }],
          },
        }),
      },
      recoveryJob: {
        findUnique: jest.fn().mockResolvedValue(job),
        update: jest.fn().mockResolvedValue(updated),
      },
    };
    const prisma: any = {
      $transaction: jest.fn(async (fn: any) => fn(tx)),
      recoveryJob: {
        findUnique: jest.fn(),
        update: jest.fn(),
        upsert: jest.fn(),
        updateMany: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
      },
    };
    const service = new RecoveryService(prisma);
    const result = await service.retry("job-1", "session-1");
    expect(result.status).toBe("PENDING");
    expect(tx.recoveryJob.update).toHaveBeenCalled();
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

  it("claims only a due pending job", async () => {
    const prisma: any = {
      recoveryJob: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUnique: jest.fn().mockResolvedValue({ id: "job-1", status: "PROCESSING", attempts: 1 }),
        upsert: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        update: jest.fn(),
      },
    };
    const service = new RecoveryService(prisma);
    const claimed = await service.claim("job-1", "worker-1");
    expect(claimed?.status).toBe("PROCESSING");
    expect(prisma.recoveryJob.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ status: "PENDING" }) }),
    );
    prisma.recoveryJob.updateMany.mockResolvedValueOnce({ count: 0 });
    expect(await service.claim("job-1", "worker-2")).toBeNull();
  });

  it("schedules a retry or dead-letters a failed job", async () => {
    const base = { id: "job-1", operation: "COURIER_BOOKING_CHECK", attempts: 1, maxAttempts: 5 };
    const prisma: any = {
      recoveryJob: {
        findUnique: jest.fn().mockResolvedValue(base),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        upsert: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        update: jest.fn(),
      },
    };
    const service = new RecoveryService(prisma);
    await service.fail("job-1", "worker-1", new Error("temporary"));
    expect(prisma.recoveryJob.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "PENDING" }) }),
    );
    prisma.recoveryJob.findUnique.mockResolvedValueOnce({ ...base, attempts: 5 });
    await service.fail("job-1", "worker-1", new Error("exhausted"));
    expect(prisma.recoveryJob.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "DEAD_LETTER" }) }),
    );
  });
});