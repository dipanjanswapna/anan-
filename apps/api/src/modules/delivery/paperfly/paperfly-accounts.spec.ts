process.env.COURIER_CREDENTIAL_SECRET = "paperfly-accounts-spec-secret";

import { BadRequestException, ConflictException } from "@nestjs/common";
import { encryptCredentials } from "../seller-courier-crypto";
import { PaperflyAccountsService } from "./paperfly-accounts.service";

const CREDS = { PAPERFLY_USERNAME: "merchant-user", PAPERFLY_PASSWORD: "merchant-pass", PAPERFLY_API_KEY: "key-value-123" };

let encryptedCache: { encrypted: string; fields: string[] } | null = null;
function encryptedCredentials() {
  if (!encryptedCache) encryptedCache = encryptCredentials(CREDS);
  return encryptedCache;
}

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: "pfl_acc_1",
    provider: "PAPERFLY",
    name: "ANAN Paperfly",
    isCentral: true,
    isActive: true,
    isDefault: false,
    environment: "production",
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

function make(options: { existing?: Record<string, unknown> | null } = {}) {
  const prisma: Record<string, any> = {
    courierAccount: {
      findMany: jest.fn().mockResolvedValue(options.existing === null ? [] : [row(options.existing ?? {})]),
      findFirst: jest.fn().mockResolvedValue(options.existing === undefined ? row() : options.existing),
      create: jest.fn(async ({ data }: any) => row(data)),
      update: jest.fn(async ({ data }: any) => row(data)),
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
  const client = { probeConnection: jest.fn() };
  return { prisma, client, service: new PaperflyAccountsService(prisma as never, client as never) };
}

describe("Paperfly central account", () => {
  it("lists the account without any credential value", async () => {
    const { service } = make();
    const result = await service.list();
    expect(result.accounts).toHaveLength(1);
    expect(result.accounts[0]).toMatchObject({
      provider: "PAPERFLY",
      hasCredentials: true,
      savedFields: ["PAPERFLY_API_KEY", "PAPERFLY_PASSWORD", "PAPERFLY_USERNAME"],
      token: { health: "UNTESTED" },
    });
    const json = JSON.stringify(result);
    expect(json).not.toContain(CREDS.PAPERFLY_USERNAME);
    expect(json).not.toContain(CREDS.PAPERFLY_PASSWORD);
    expect(json).not.toContain(CREDS.PAPERFLY_API_KEY);
  });

  it("refuses a missing credential field and a second central account", async () => {
    const { service } = make({ existing: null });
    await expect(service.create({ userId: "admin_1", sessionId: "session-1" }, { name: "ANAN", PAPERFLY_USERNAME: "u", PAPERFLY_PASSWORD: "p" })).rejects.toBeInstanceOf(BadRequestException);
    const withOne = make().service;
    await expect(withOne.create({ userId: "admin_1", sessionId: "session-1" }, { name: "ANAN", ...CREDS })).rejects.toBeInstanceOf(ConflictException);
  });

  it("creates the account encrypted and audits field names only", async () => {
    const { service, prisma } = make({ existing: null });
    const result = await service.create({ userId: "admin_1", sessionId: "session-1" }, { name: "ANAN Paperfly", ...CREDS });
    expect(result.account.hasCredentials).toBe(true);
    const json = JSON.stringify(result);
    expect(json).not.toContain(CREDS.PAPERFLY_API_KEY);
    expect(json).not.toContain(CREDS.PAPERFLY_PASSWORD);
    const created = prisma.courierAccount.create.mock.calls[0][0].data;
    expect(created.credentialsEncrypted).not.toContain(CREDS.PAPERFLY_API_KEY);
    const audit = prisma.adminAuditLog.create.mock.calls[0][0].data;
    expect(audit.action).toBe("COURIER_ACCOUNT_CREATED");
    expect(JSON.stringify(audit.metadata)).not.toContain(CREDS.PAPERFLY_PASSWORD);
  });

  it("rotates credentials only when all three fields arrive, with an audit row", async () => {
    const { service, prisma } = make();
    await expect(service.update({ userId: "admin_1", sessionId: "session-1" }, "pfl_acc_1", { PAPERFLY_API_KEY: "new-key-value" })).rejects.toBeInstanceOf(BadRequestException);
    await service.update({ userId: "admin_1", sessionId: "session-1" }, "pfl_acc_1", { PAPERFLY_USERNAME: "u2", PAPERFLY_PASSWORD: "p2", PAPERFLY_API_KEY: "key2-value-123" });
    const audit = prisma.adminAuditLog.create.mock.calls.at(-1)![0].data;
    expect(audit.action).toBe("COURIER_ACCOUNT_CREDENTIALS_UPDATED");
    expect(audit.metadata.rotatedFields).toEqual(["PAPERFLY_API_KEY", "PAPERFLY_PASSWORD", "PAPERFLY_USERNAME"]);
    expect(JSON.stringify(audit)).not.toContain("key2-value-123");
  });

  it("tests the connection with the stored credentials and writes an API health row", async () => {
    const { service, client, prisma } = make();
    client.probeConnection.mockResolvedValue(undefined);
    const result = await service.test({ userId: "admin_1", sessionId: "session-1" }, "pfl_acc_1");
    expect(result.ok).toBe(true);
    expect(client.probeConnection).toHaveBeenCalledWith("PAPERFLY", { PAPERFLY: CREDS });
    const log = prisma.courierApiHealthLog.create.mock.calls[0][0].data;
    expect(log).toMatchObject({ provider: "PAPERFLY", action: "ACCOUNT_TEST", ok: true, accountId: "pfl_acc_1" });
    expect(JSON.stringify(log)).not.toContain(CREDS.PAPERFLY_PASSWORD);
    expect(JSON.stringify(log)).not.toContain(CREDS.PAPERFLY_API_KEY);
  });

  it("records a refused test as FAILED and keeps the reason", async () => {
    const { service, client, prisma } = make();
    client.probeConnection.mockRejectedValue(new Error("Paperfly rejected the request (HTTP 401): Unauthorized"));
    const result = await service.test({ userId: "admin_1", sessionId: "session-1" }, "pfl_acc_1");
    expect(result.ok).toBe(false);
    expect(prisma.courierAccount.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ lastTestError: expect.stringContaining("401") }) }),
    );
    expect(prisma.courierApiHealthLog.create.mock.calls[0][0].data).toMatchObject({ ok: false, errorCode: "PAPERFLY_TEST_FAILED" });
  });
});
