process.env.COURIER_CREDENTIAL_SECRET = "pathao-accounts-spec-secret";

import { BadRequestException, ConflictException } from "@nestjs/common";
import { encryptCredentials } from "../seller-courier-crypto";
import { PathaoAccountsService, parseStoreRow } from "./pathao-accounts.service";

const encrypted = encryptCredentials({
  PATHAO_API_KEY: "key-value",
  PATHAO_API_SECRET: "secret-value",
  PATHAO_USERNAME: "merchant-user",
  PATHAO_PASSWORD: "super-secret-password",
});

function accountRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "acc_1",
    provider: "PATHAO",
    name: "ANAN Pathao",
    isCentral: true,
    isActive: true,
    isDefault: true,
    environment: "production",
    credentialsEncrypted: encrypted.encrypted,
    encryptedFields: encrypted.fields.join(","),
    lastTestedAt: null,
    lastTestError: null,
    createdAt: new Date("2026-12-26T08:00:00.000Z"),
    updatedAt: new Date("2026-12-26T08:00:00.000Z"),
    ...overrides,
  };
}

function serviceWith(prisma: Record<string, unknown>) {
  const http = { refreshToken: jest.fn(), stores: jest.fn(), issueToken: jest.fn() };
  const tokens = { state: jest.fn().mockResolvedValue({ health: "MISSING", expiresAt: null, refreshExpiresAt: null, lastRefreshedAt: null, failureReason: null }) };
  return {
    service: new PathaoAccountsService(prisma as never, http as never, tokens as never),
    tokens,
    http,
  };
}

describe("central account view", () => {
  it("lists an account without any credential value", async () => {
    const prisma = {
      courierAccount: {
        findMany: jest.fn().mockResolvedValue([
          accountRow({
            encryptedFields: "PATHAO_API_KEY,PATHAO_API_SECRET,PATHAO_USERNAME,PATHAO_PASSWORD",
          }),
        ]),
      },
      pathaoStore: { count: jest.fn().mockResolvedValue(0) },
    };
    const { service } = serviceWith(prisma);
    const result = await service.list();
    const text = JSON.stringify(result);
    expect(text).not.toContain("super-secret-password");
    expect(text).not.toContain("secret-value");
    expect(text).not.toContain("merchant-user");
    expect(result.accounts[0].savedFields).toEqual([
      "PATHAO_API_KEY",
      "PATHAO_API_SECRET",
      "PATHAO_USERNAME",
      "PATHAO_PASSWORD",
    ]);
    expect(result.accounts[0].hasCredentials).toBe(true);
  });
});

describe("central account creation", () => {
  it("refuses an incomplete credential set before touching the database", async () => {
    const prisma = { courierAccount: { findFirst: jest.fn(), findMany: jest.fn() } };
    const { service } = serviceWith(prisma);
    await expect(service.create({ userId: "admin_1", sessionId: "session-1" }, { name: "ANAN Pathao", PATHAO_API_KEY: "k" })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(prisma.courierAccount.findFirst).not.toHaveBeenCalled();
  });

  it("refuses a second central account", async () => {
    const prisma = {
      courierAccount: { findFirst: jest.fn().mockResolvedValue(accountRow()), findMany: jest.fn() },
    };
    const { service } = serviceWith(prisma);
    await expect(
      service.create({ userId: "admin_1", sessionId: "session-1" }, {
        name: "Second",
        PATHAO_API_KEY: "k",
        PATHAO_API_SECRET: "s",
        PATHAO_USERNAME: "u",
        PATHAO_PASSWORD: "p",
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe("parseStoreRow", () => {
  it("reads the documented store fields", () => {
    expect(
      parseStoreRow({
        store_id: 130820,
        store_name: "Main Store",
        store_address: "House 1, Uttara, Dhaka",
        is_active: 1,
        city_id: 1,
        zone_id: 298,
        hub_id: 12,
        is_default_store: 1,
        is_default_return_store: 0,
      }),
    ).toEqual({
      storeId: "130820",
      name: "Main Store",
      address: "House 1, Uttara, Dhaka",
      cityId: 1,
      zoneId: 298,
      hubId: 12,
      isActive: true,
      isDefaultStore: true,
      isDefaultReturnStore: false,
    });
  });

  it("treats a non-active store as not active", () => {
    const parsed = parseStoreRow({
      store_id: "7",
      store_name: "Old Store",
      store_address: "",
      is_active: 0,
    });
    expect(parsed?.isActive).toBe(false);
    expect(parsed?.cityId).toBeNull();
  });

  it("skips a row without a store id or name", () => {
    expect(parseStoreRow({ store_name: "No id", store_address: "", is_active: 1 } as never)).toBeNull();
    expect(parseStoreRow({ store_id: 3, store_name: "", store_address: "", is_active: 1 } as never)).toBeNull();
  });
});
