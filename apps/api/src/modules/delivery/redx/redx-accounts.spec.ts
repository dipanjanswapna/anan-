process.env.COURIER_CREDENTIAL_SECRET = "redx-accounts-spec-secret";

import { BadRequestException, ConflictException } from "@nestjs/common";
import { encryptCredentials } from "../seller-courier-crypto";
import { RedxAccountsService } from "./redx-accounts.service";

// Created on first use: the env var above must be set before encrypting.
let encryptedCache: { encrypted: string; fields: string[] } | null = null;
function encryptedCredentials() {
  if (!encryptedCache) encryptedCache = encryptCredentials({ REDX_API_KEY: "token-value", REDX_ENVIRONMENT: "sandbox" });
  return encryptedCache;
}

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: "redx_acc_1",
    provider: "REDX",
    name: "ANAN RedX",
    isCentral: true,
    isActive: true,
    isDefault: false,
    environment: "sandbox",
    credentialsEncrypted: encryptedCredentials().encrypted,
    encryptedFields: encryptedCredentials().fields.join(","),
    lastTestedAt: null,
    lastTestError: null,
    createdByUserId: null,
    createdAt: new Date("2026-12-26T08:00:00Z"),
    updatedAt: new Date("2026-12-26T08:00:00Z"),
    ...overrides,
  };
}

function make(options: { existing?: Record<string, unknown> | null; stores?: unknown[] } = {}) {
  const prisma: Record<string, any> = {
    courierAccount: {
      findMany: jest.fn().mockResolvedValue(options.existing === null ? [] : [row(options.existing ?? {})]),
      findFirst: jest.fn().mockResolvedValue(options.existing === undefined ? row() : options.existing),
      create: jest.fn(async ({ data }: any) => row(data)),
      update: jest.fn(async ({ data }: any) => row(data)),
    },
    redxStore: {
      count: jest.fn().mockResolvedValue(0),
      findMany: jest.fn().mockResolvedValue(options.stores ?? []),
      upsert: jest.fn().mockResolvedValue({}),
    },
    courierApiHealthLog: { create: jest.fn().mockResolvedValue({}), findMany: jest.fn().mockResolvedValue([]) },
    adminAuditLog: { create: jest.fn().mockResolvedValue({}) },
    $executeRaw: jest.fn(async () => [{ locked: true }]),
    customerSession: {
      findFirst: jest.fn(async () => ({
        id: "session-1",
        userId: "admin_1",
        user: { id: "admin_1", role: "ADMIN", isSuperAdmin: false, adminPermissions: [{ permission: "platform:manage" }] },
      })),
    },
    $transaction: async (fn: (tx: typeof prisma) => Promise<unknown>) => fn(prisma),
  };
  const client = { redxStores: jest.fn() };
  return { prisma, client, service: new RedxAccountsService(prisma as never, client as never) };
}

describe("RedX central account", () => {
  it("lists the account without any token value", async () => {
    const { service } = make();
    const result = await service.list();
    expect(result.accounts).toHaveLength(1);
    expect(result.accounts[0]).toMatchObject({
      provider: "REDX",
      environment: "sandbox",
      hasToken: true,
      savedFields: ["REDX_API_KEY", "REDX_ENVIRONMENT"],
      token: { health: "UNTESTED" },
    });
    expect(JSON.stringify(result)).not.toContain("token-value");
  });

  it("refuses a missing token and a second central account", async () => {
    const { service } = make({ existing: null });
    await expect(service.create({ userId: "admin_1", sessionId: "session-1" }, { name: "ANAN RedX", REDX_API_KEY: "" })).rejects.toBeInstanceOf(BadRequestException);
    const withOne = make().service;
    await expect(withOne.create({ userId: "admin_1", sessionId: "session-1" }, { name: "ANAN RedX", REDX_API_KEY: "secret-token-value-123456" })).rejects.toBeInstanceOf(ConflictException);
  });

  it("creates the account encrypted and audits it", async () => {
    const { service, prisma } = make({ existing: null });
    const result = await service.create({ userId: "admin_1", sessionId: "session-1" }, { name: "ANAN RedX", environment: "production", REDX_API_KEY: "secret-token-value-123456" });
    expect(result.account.hasToken).toBe(true);
    expect(JSON.stringify(result)).not.toContain("secret-token-value-123456");
    const created = prisma.courierAccount.create.mock.calls[0][0].data;
    expect(created.credentialsEncrypted).not.toContain("secret-token-value-123456");
    expect(prisma.adminAuditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: "COURIER_ACCOUNT_CREATED" }) }),
    );
  });

  it("tests the token by reading pickup stores with the account environment and logs health", async () => {
    const { service, client, prisma } = make();
    client.redxStores.mockResolvedValue([{ id: 1, name: "Dhaka" }]);
    const result = await service.test({ userId: "admin_1", sessionId: "session-1" }, "redx_acc_1");
    expect(result.ok).toBe(true);
    expect(client.redxStores).toHaveBeenCalledWith({ REDX: { REDX_API_KEY: "token-value", REDX_ENVIRONMENT: "sandbox" } });
    expect(prisma.courierApiHealthLog.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ provider: "REDX", action: "ACCOUNT_TEST", ok: true }) }),
    );
    expect(prisma.adminAuditLog.create).toHaveBeenCalled();
  });

  it("records a refused token as FAILED without throwing away the reason", async () => {
    const { service, client, prisma } = make();
    client.redxStores.mockRejectedValue(new Error("redx rejected the request (HTTP 401): Unauthorized"));
    const result = await service.test({ userId: "admin_1", sessionId: "session-1" }, "redx_acc_1");
    expect(result.ok).toBe(false);
    expect(prisma.courierAccount.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ lastTestError: expect.stringContaining("401") }) }),
    );
  });

  it("syncs provider stores into RedxStore and reports the count", async () => {
    const { service, client, prisma } = make();
    client.redxStores.mockResolvedValue([
      { id: 7, name: "Savar Store", address: "Savar", areaName: "Savar", areaId: 3, phone: "01700000000" },
    ]);
    const result = await service.syncStores({ userId: "admin_1", sessionId: "session-1" }, "redx_acc_1");
    expect(result.message).toContain("1 store");
    expect(prisma.redxStore.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { accountId_storeId: { accountId: "redx_acc_1", storeId: "7" } },
        create: expect.objectContaining({ name: "Savar Store", areaId: 3 }),
      }),
    );
    expect(prisma.courierApiHealthLog.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: "STORE_SYNC", ok: true }) }),
    );
  });
});
