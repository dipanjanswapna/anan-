import { BadRequestException } from "@nestjs/common";
import { CommissionService } from "./commission.service";

type Mock = jest.Mock;

describe("CommissionService", () => {
  let prisma: {
    commissionPolicy: { upsert: Mock; update: Mock };
    sellerProfile: { findMany: Mock; updateMany: Mock; findUnique: Mock; update: Mock };
    storeCommissionChange: { create: Mock; createMany: Mock; findMany: Mock };
    sellerNotification: { create: Mock; createMany: Mock };
    commissionSchedule: { create: Mock; findMany: Mock; updateMany: Mock };
    sellerLedgerEntry: { groupBy: Mock };
    adminNotification: { createMany: Mock };
    $queryRaw: Mock;
    $transaction: Mock;
  };
  let email: { send: Mock; sendReminder: Mock };
  let service: CommissionService;

  beforeEach(() => {
    prisma = {
      commissionPolicy: { upsert: jest.fn(), update: jest.fn() },
      sellerProfile: { findMany: jest.fn(), updateMany: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
      storeCommissionChange: { create: jest.fn(), createMany: jest.fn(), findMany: jest.fn() },
      sellerNotification: { create: jest.fn(), createMany: jest.fn() },
      commissionSchedule: { create: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
      sellerLedgerEntry: { groupBy: jest.fn(async () => []) },
      adminNotification: { createMany: jest.fn(async () => ({ count: 1 })) },
      $queryRaw: jest.fn(async () => [{ locked: true }]),
      $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn(prisma)),
    };
    email = {
      send: jest.fn(async () => ({ sent: false, reason: "not-configured" })),
      sendReminder: jest.fn(async () => ({ sent: true as const })),
    };
    const auth = { admin: jest.fn(async () => ({ userId: "admin-1", role: "ADMIN" })) };
    service = new CommissionService(prisma as never, auth as never, email as never);
  });

  it("changes the default, moves old-default and 0% stores, and notifies each", async () => {
    prisma.commissionPolicy.upsert.mockResolvedValue({ defaultRateBps: 1000 });
    // The database applies the OR filter; the mock returns only matching rows.
    prisma.sellerProfile.findMany.mockResolvedValue([
      { id: "store-a", storeName: "A", commissionRateBps: 1000 },
      { id: "store-b", storeName: "B", commissionRateBps: 0 },
    ]);
    prisma.sellerProfile.findUnique.mockResolvedValue({ storeName: "A", user: { email: "a@example.com" } });

    const result = await service.setDefault(undefined, { rateBps: 1500, reason: "Festival", applyToStores: true, moveZeroRateStores: true });

    expect(result).toMatchObject({ defaultRateBps: 1500, changed: true, movedStores: 2 });
    expect(prisma.commissionPolicy.update).toHaveBeenCalledWith({ where: { id: "platform" }, data: { defaultRateBps: 1500, updatedByUserId: "admin-1" } });
    expect(prisma.sellerProfile.updateMany).toHaveBeenCalledWith({ where: { id: { in: ["store-a", "store-b"] } }, data: { commissionRateBps: 1500 } });
    const notifications = prisma.sellerNotification.createMany.mock.calls[0][0].data;
    expect(notifications).toHaveLength(2);
    expect(notifications[0].message).toContain("10.00% to 15.00%");
    expect(email.send).toHaveBeenCalledTimes(2);
  });

  it("does not need the default to change before moving 0% stores", async () => {
    prisma.commissionPolicy.upsert.mockResolvedValue({ defaultRateBps: 1500 });
    prisma.sellerProfile.findMany.mockResolvedValue([{ id: "store-b", storeName: "B", commissionRateBps: 0 }]);
    prisma.sellerProfile.findUnique.mockResolvedValue(null);

    const result = await service.setDefault(undefined, { rateBps: 1500, moveZeroRateStores: true });

    expect(result).toMatchObject({ changed: false, movedStores: 1 });
    expect(result.message).toContain("1 store(s) moved");
    expect(prisma.commissionPolicy.update).not.toHaveBeenCalled();
  });

  it("schedules a future default instead of applying it", async () => {
    const effectiveAt = new Date(Date.now() + 86_400_000);
    prisma.commissionSchedule.create.mockResolvedValue({ id: "sched-1", effectiveAt });

    const result = await service.setDefault(undefined, { rateBps: 1200, effectiveAt: effectiveAt.toISOString() });

    expect(result).toMatchObject({ scheduled: true, defaultRateBps: 1200 });
    expect(prisma.commissionSchedule.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ scope: "DEFAULT", rateBps: 1200 }) }));
    expect(prisma.commissionPolicy.update).not.toHaveBeenCalled();
  });

  it("reads a typed effective date as Dhaka time, not UTC (KI-073)", async () => {
    // 20:00 on 20 December in Dhaka is 14:00 UTC. Read as UTC it would start
    // the new rate at 02:00 the next morning in Dhaka, six hours late.
    prisma.commissionSchedule.create.mockImplementation(async ({ data }: { data: { effectiveAt: Date } }) => ({
      id: "sched-tz",
      effectiveAt: data.effectiveAt,
    }));

    await service.setDefault(undefined, { rateBps: 1200, effectiveAt: "2026-12-20T20:00" });

    const stored = prisma.commissionSchedule.create.mock.calls[0][0].data.effectiveAt as Date;
    expect(stored.toISOString()).toBe("2026-12-20T14:00:00.000Z");
  });

  it("refuses a rate above the 50% ceiling", async () => {
    await expect(service.setStore(undefined, "store-a", { rateBps: 6000 })).rejects.toBeInstanceOf(BadRequestException);
  });

  it("leaves a store alone when the rate is unchanged", async () => {
    prisma.sellerProfile.findUnique.mockResolvedValue({ id: "store-a", storeName: "A", commissionRateBps: 1200 });

    const result = await service.setStore(undefined, "store-a", { rateBps: 1200 });

    expect(result).toMatchObject({ changed: false });
    expect(prisma.sellerProfile.update).not.toHaveBeenCalled();
    expect(prisma.sellerNotification.create).not.toHaveBeenCalled();
    expect(email.send).not.toHaveBeenCalled();
  });

  it("changes a store rate, writes history and a notice, then emails", async () => {
    prisma.sellerProfile.findUnique
      .mockResolvedValueOnce({ id: "store-a", storeName: "A", commissionRateBps: 1200 })
      .mockResolvedValueOnce({ storeName: "A", user: { email: "a@example.com" } });
    prisma.sellerProfile.update.mockResolvedValue({ id: "store-a", storeName: "A", commissionRateBps: 900 });

    const result = await service.setStore(undefined, "store-a", { rateBps: 900, reason: "Partner deal" });

    expect(result).toMatchObject({ changed: true });
    expect(prisma.storeCommissionChange.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ oldRateBps: 1200, newRateBps: 900, sellerProfileId: "store-a" }) }));
    expect(prisma.sellerNotification.create).toHaveBeenCalledTimes(1);
    expect(email.send).toHaveBeenCalledWith(expect.objectContaining({ email: "a@example.com", oldRateBps: 1200, newRateBps: 900 }));
  });

  it("schedules a future store rate with the store attached", async () => {
    const effectiveAt = new Date(Date.now() + 3_600_000);
    prisma.sellerProfile.findUnique.mockResolvedValue({ id: "store-a", storeName: "A", commissionRateBps: 1200 });
    prisma.commissionSchedule.create.mockResolvedValue({ id: "sched-2", effectiveAt });

    const result = await service.setStore(undefined, "store-a", { rateBps: 1000, effectiveAt: effectiveAt.toISOString() });

    expect(result).toMatchObject({ scheduled: true });
    expect(prisma.commissionSchedule.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ scope: "STORE", sellerProfileId: "store-a", rateBps: 1000 }),
    }));
    expect(prisma.sellerProfile.update).not.toHaveBeenCalled();
  });

  it("applies a due store schedule and notifies the seller", async () => {
    prisma.commissionSchedule.findMany
      .mockResolvedValueOnce([{
        id: "sched-3", scope: "STORE", sellerProfileId: "store-a", rateBps: 700, reason: "Annual review", effectiveAt: new Date(Date.now() - 1000),
      }])
      .mockResolvedValueOnce([]);
    prisma.commissionSchedule.updateMany.mockResolvedValue({ count: 1 });
    prisma.sellerProfile.findUnique
      .mockResolvedValueOnce({ id: "store-a", storeName: "A", commissionRateBps: 1200 })
      .mockResolvedValueOnce({ storeName: "A", user: { email: "a@example.com" } });

    const result = await service.runDueSchedules();

    expect(result.applied).toBe(1);
    expect(prisma.sellerProfile.update).toHaveBeenCalledWith({ where: { id: "store-a" }, data: { commissionRateBps: 700 } });
    expect(prisma.sellerNotification.create).toHaveBeenCalledTimes(1);
    expect(email.send).toHaveBeenCalledWith(expect.objectContaining({ oldRateBps: 1200, newRateBps: 700 }));
  });

  it("applies a due default schedule without touching stores", async () => {
    prisma.commissionSchedule.findMany
      .mockResolvedValueOnce([{
        id: "sched-4", scope: "DEFAULT", sellerProfileId: null, rateBps: 1100, reason: null, effectiveAt: new Date(Date.now() - 1000),
      }])
      .mockResolvedValueOnce([]);
    prisma.commissionSchedule.updateMany.mockResolvedValue({ count: 1 });
    prisma.commissionPolicy.upsert.mockResolvedValue({ defaultRateBps: 1300 });

    const result = await service.runDueSchedules();

    expect(result.applied).toBe(1);
    expect(prisma.commissionPolicy.update).toHaveBeenCalledWith({ where: { id: "platform" }, data: { defaultRateBps: 1100 } });
    expect(prisma.sellerProfile.update).not.toHaveBeenCalled();
    expect(email.send).not.toHaveBeenCalled();
  });

  it("sends one reminder a day before a store schedule starts", async () => {
    prisma.commissionSchedule.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: "sched-5", sellerProfileId: "store-a", rateBps: 800, effectiveAt: new Date(Date.now() + 3_600_000), reason: null, reminderAttempts: 0 }]);
    prisma.commissionSchedule.updateMany.mockResolvedValue({ count: 1 });
    prisma.sellerProfile.findUnique.mockResolvedValue({ storeName: "A", user: { email: "a@example.com" } });

    const result = await service.runDueSchedules();

    expect(result).toEqual({ applied: 0, reminders: 1 });
    expect(email.sendReminder).toHaveBeenCalledTimes(1);
    expect(email.send).not.toHaveBeenCalled();
  });

  it("clears the reminder mark when the email cannot be sent", async () => {
    prisma.commissionSchedule.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: "sched-6", sellerProfileId: "store-a", rateBps: 800, effectiveAt: new Date(Date.now() + 3_600_000), reason: null, reminderAttempts: 0 }]);
    prisma.commissionSchedule.updateMany.mockResolvedValue({ count: 1 });
    prisma.sellerProfile.findUnique.mockResolvedValue({ storeName: "A", user: { email: "a@example.com" } });
    email.sendReminder.mockResolvedValueOnce({ sent: false, reason: "http-500" });

    const result = await service.runDueSchedules();

    expect(result.reminders).toBe(0);
    expect(prisma.commissionSchedule.updateMany).toHaveBeenLastCalledWith({
      where: { id: "sched-6", reminderSentAt: { not: null } },
      data: { reminderSentAt: null, reminderAttempts: 1 },
    });
    expect(prisma.adminNotification.createMany).not.toHaveBeenCalled();
  });

  it("stops retrying after the third failure and alerts the Admin once", async () => {
    prisma.commissionSchedule.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: "sched-7", sellerProfileId: "store-a", rateBps: 800, effectiveAt: new Date(Date.now() + 3_600_000), reason: null, reminderAttempts: 2 }]);
    prisma.commissionSchedule.updateMany.mockResolvedValue({ count: 1 });
    prisma.sellerProfile.findUnique.mockResolvedValue({ storeName: "Store A", user: { email: "a@example.com" } });
    email.sendReminder.mockResolvedValueOnce({ sent: false, reason: "http-500" });

    await service.runDueSchedules();

    expect(prisma.commissionSchedule.updateMany).toHaveBeenLastCalledWith({
      where: { id: "sched-7", reminderSentAt: { not: null } },
      data: { reminderSentAt: null, reminderAttempts: 3 },
    });
    const alert = prisma.adminNotification.createMany.mock.calls[0][0];
    expect(alert.skipDuplicates).toBe(true);
    expect(alert.data[0]).toEqual(expect.objectContaining({
      type: "COMMISSION_REMINDER_FAILED",
      targetId: "sched-7",
      dedupeKey: "commission-reminder-failed:sched-7",
    }));
  });

  it("never picks a row that already used all reminder attempts", async () => {
    prisma.commissionSchedule.findMany.mockResolvedValue([]);

    await service.runDueSchedules();

    const reminderQuery = prisma.commissionSchedule.findMany.mock.calls[1][0];
    expect(reminderQuery.where).toEqual(expect.objectContaining({ reminderAttempts: { lt: 3 } }));
  });

  it("keeps one replica out when the advisory lock is taken", async () => {
    prisma.$queryRaw.mockResolvedValue([{ locked: false }]);

    const result = await service.runDueSchedules();

    expect(result.applied).toBe(0);
    expect(prisma.commissionSchedule.findMany).not.toHaveBeenCalled();
  });
});
