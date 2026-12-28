import { BadRequestException, ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { SellerApplicationsService } from "./seller-applications.service";
import { AdminSellerApplicationsService } from "./admin-seller-applications.service";
import { PasswordAuthService } from "../auth/password-auth.service";
import { hashPassword, verifyPassword } from "../auth/password";

const PASSWORD = "Seller-Password-2026!";

function onboardingMock() {
  return {
    enforceCapacityAndDuplicates: jest.fn(async () => ({
      phoneRequired: false,
      otpEnabled: false,
      maxPending: 50,
    })),
  };
}

describe("Seller application password", () => {
  it("rejects a weak password before creating the application", async () => {
    const create = jest.fn();
    const prisma: any = {
      sellerApplication: { count: jest.fn(), create },
      $transaction: jest.fn(async (cb: any) => cb(prisma)),
    };
    const service = new SellerApplicationsService(prisma, onboardingMock() as never);
    await expect(service.create({
      contactName: "Ayesha Rahman",
      email: "ayesha@example.com",
      storeName: "Ayesha Store",
      businessType: "General",
      password: "short",
    })).rejects.toBeInstanceOf(BadRequestException);
    expect(create).not.toHaveBeenCalled();
  });

  it("stores an Argon2id hash with the application and never returns it", async () => {
    let saved: any = null;
    const prisma: any = {
      sellerApplication: {
        count: jest.fn(async () => 0),
        create: jest.fn(async ({ data }: any) => {
          saved = data;
          return { id: "app-1", storeName: data.storeName, status: "PENDING", createdAt: new Date() };
        }),
      },
      $transaction: jest.fn(async (cb: any) => cb(prisma)),
    };
    const service = new SellerApplicationsService(prisma, onboardingMock() as never);
    const result: any = await service.create({
      contactName: "Ayesha Rahman",
      email: "Ayesha@Example.com",
      storeName: "Ayesha Store",
      businessType: "General",
      password: PASSWORD,
    });
    expect(saved.passwordHash).toMatch(/^\$argon2id\$/);
    expect(await verifyPassword(PASSWORD, saved.passwordHash)).toBe(true);
    expect(result.application).not.toHaveProperty("passwordHash");
    expect(prisma.sellerApplication.create.mock.calls[0][0].select).not.toHaveProperty("passwordHash", true);
  });
});

describe("Admin approval hands the password to the seller user", () => {
  function reviewPrisma(options: { existing?: any; application?: any } = {}) {
    const application = {
      id: "app-1",
      contactName: "Ayesha Rahman",
      email: "ayesha@example.com",
      phone: null,
      storeName: "Ayesha Store",
      storeSlug: "ayesha-store",
      status: "PENDING",
      passwordHash: "$argon2id$application-hash",
      ...options.application,
    };
    const createdUsers: any[] = [];
    const updatedUsers: any[] = [];
    const tx: any = {
      sellerApplication: {
        findUnique: jest.fn(async () => application),
        update: jest.fn(async ({ data }: any) => ({ id: "app-1", ...data })),
      },
      user: {
        findUnique: jest.fn(async () => options.existing ?? null),
        create: jest.fn(async ({ data }: any) => { createdUsers.push(data); return { id: "seller-1" }; }),
        update: jest.fn(async ({ data }: any) => { updatedUsers.push(data); return { id: "seller-1" }; }),
      },
      commissionPolicy: { upsert: jest.fn(async () => ({ defaultRateBps: 1000 })) },
      sellerProfile: { create: jest.fn(async () => ({})) },
      adminAuditLog: { create: jest.fn(async () => ({})) },
      $executeRaw: jest.fn(async () => 1),
      customerSession: {
        findFirst: jest.fn(async () => ({
          userId: "admin-1",
          user: { role: "ADMIN", isActive: true, isSuperAdmin: true, adminPermissions: [] },
        })),
      },
    };
    const prisma: any = { $transaction: jest.fn(async (cb: any) => cb(tx)) };
    const access: any = { require: jest.fn(async () => ({ id: "admin-1", role: "ADMIN", sessionId: "sess-admin" })) };
    return { prisma, access, tx, createdUsers, updatedUsers, application };
  }

  it("copies the application password hash to a newly provisioned seller", async () => {
    const { prisma, access, createdUsers, application } = reviewPrisma();
    const service = new AdminSellerApplicationsService(prisma, access);
    const result: any = await service.review("Bearer admin", "app-1", { action: "APPROVED" } as never);
    expect(createdUsers[0]).toMatchObject({
      role: "SELLER",
      email: "ayesha@example.com",
      passwordHash: application.passwordHash,
    });
    expect(result.sellerAccountProvisioned).toBe(true);
    expect(result.message).toContain("password set during application");
  });

  it("adds the hash to an existing passwordless seller account and keeps an existing password", async () => {
    const { prisma, access, updatedUsers, application } = reviewPrisma({
      existing: { id: "seller-old", role: "SELLER", sellerProfile: null, email: "ayesha@example.com", phone: null, name: null, passwordHash: null },
    });
    await new AdminSellerApplicationsService(prisma, access).review("Bearer admin", "app-1", { action: "APPROVED" } as never);
    expect(updatedUsers[0].passwordHash).toBe(application.passwordHash);

    const withPassword = reviewPrisma({
      existing: { id: "seller-old", role: "SELLER", sellerProfile: null, email: "ayesha@example.com", phone: null, name: null, passwordHash: "$argon2id$existing" },
    });
    await new AdminSellerApplicationsService(withPassword.prisma, withPassword.access).review("Bearer admin", "app-1", { action: "APPROVED" } as never);
    expect(withPassword.updatedUsers[0]).not.toHaveProperty("passwordHash");
  });
});

describe("Seller password login waits for admin approval", () => {
  function loginPrisma(options: { user?: any; application?: any } = {}) {
    const sessions: any[] = [];
    const prisma: any = {
      user: {
        findFirst: jest.fn(async () => options.user ?? null),
        update: jest.fn(async () => ({})),
      },
      sellerApplication: { findFirst: jest.fn(async () => options.application ?? null) },
      customerSession: { create: jest.fn(async ({ data }: any) => { sessions.push(data); return data; }) },
      authIdentityLog: { create: jest.fn(async () => ({})) },
    };
    const service = new PasswordAuthService(prisma, { get: () => undefined } as never, {} as never);
    return { prisma, sessions, service };
  }

  it("refuses a pending application with a clear message and no session", async () => {
    const { prisma, sessions, service } = loginPrisma({
      application: { status: "PENDING", passwordHash: await hashPassword(PASSWORD) },
    });
    await expect(service.login({ identifier: "ayesha@example.com", password: PASSWORD, workspace: "SELLER" }))
      .rejects.toMatchObject({ message: "Your seller application is still waiting for ANAN approval. You can sign in after approval." });
    expect(prisma.sellerApplication.findFirst).toHaveBeenCalled();
    expect(sessions).toHaveLength(0);
  });

  it("refuses a rejected application and a wrong password", async () => {
    const rejected = loginPrisma({
      application: { status: "REJECTED", passwordHash: await hashPassword(PASSWORD) },
    });
    await expect(rejected.service.login({ identifier: "ayesha@example.com", password: PASSWORD, workspace: "SELLER" }))
      .rejects.toBeInstanceOf(ForbiddenException);

    const wrong = loginPrisma({
      application: { status: "PENDING", passwordHash: await hashPassword(PASSWORD) },
    });
    await expect(wrong.service.login({ identifier: "ayesha@example.com", password: "Wrong-Password-2026!", workspace: "SELLER" }))
      .rejects.toBeInstanceOf(UnauthorizedException);
    expect(wrong.sessions).toHaveLength(0);
  });

  it("allows an approved seller to sign in with the password set at application", async () => {
    const passwordHash = await hashPassword(PASSWORD);
    const { prisma, sessions, service } = loginPrisma({
      user: {
        id: "seller-1",
        name: "Ayesha Rahman",
        email: "ayesha@example.com",
        phone: null,
        normalizedEmail: "ayesha@example.com",
        normalizedPhone: null,
        passwordHash,
        role: "SELLER",
        isActive: true,
        isSuperAdmin: false,
        emailVerifiedAt: null,
        phoneVerifiedAt: null,
        failedLoginCount: 0,
        lockedUntil: null,
        sellerProfile: { status: "APPROVED" },
        adminPermissions: [],
      },
    });
    const result = await service.login({ identifier: "ayesha@example.com", password: PASSWORD, workspace: "SELLER" });
    expect(result.authenticated).toBe(true);
    expect(result.user.role).toBe("SELLER");
    expect(sessions).toHaveLength(1);
    expect(prisma.sellerApplication.findFirst).not.toHaveBeenCalled();
  });
});
