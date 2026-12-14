import { BadRequestException, ConflictException, ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AdminProvisioningService } from "./admin-provisioning.service";
import { checkPasswordStrength, hashPassword, verifyPassword } from "./password";

const STRONG = "Founder-Keys-2026!";

type UserRow = {
  id: string;
  email: string | null;
  role: string;
  isActive: boolean;
  isSuperAdmin: boolean;
  passwordHash: string | null;
};

/** Minimal Prisma double for the provisioning rules. No database needed. */
function fakePrisma(users: UserRow[] = []) {
  const audits: Array<{ actorUserId: string; action: string; targetId: string }> = [];
  const created: Array<Record<string, unknown>> = [];
  const state = { users: [...users] };

  const prisma = {
    user: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) =>
        state.users.find(
          (user) =>
            (where.role === undefined || user.role === where.role) &&
            (where.isSuperAdmin === undefined || user.isSuperAdmin === where.isSuperAdmin),
        ) ?? null,
      findUnique: async ({ where }: { where: { id?: string; email?: string } }) =>
        state.users.find(
          (user) => (where.id !== undefined && user.id === where.id) || (where.email !== undefined && user.email === where.email),
        ) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        created.push(data);
        const row: UserRow = {
          id: `user-${state.users.length + 1}`,
          email: (data.email as string) ?? null,
          role: data.role as string,
          isActive: true,
          isSuperAdmin: Boolean(data.isSuperAdmin),
          passwordHash: (data.passwordHash as string) ?? null,
        };
        state.users.push(row);
        return { id: row.id, email: row.email };
      },
    },
    adminAuditLog: {
      create: async ({ data }: { data: { actorUserId: string; action: string; targetId: string } }) => {
        audits.push(data);
        return data;
      },
    },
  };
  return { prisma: prisma as never, created, audits, state };
}

function service(prisma: unknown, env: Record<string, string | undefined> = {}): AdminProvisioningService {
  const config = { get: (key: string) => env[key] } as unknown as ConfigService;
  return new AdminProvisioningService(prisma as never, config);
}

describe("password hashing", () => {
  it("stores a salted hash, never the password", async () => {
    const hash = await hashPassword(STRONG);
    expect(hash).not.toContain(STRONG);
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=65536,t=3,p=4\$/);
    expect(await verifyPassword(STRONG, hash)).toBe(true);
    expect(await verifyPassword(`${STRONG}x`, hash)).toBe(false);
  });

  it("salts each hash differently", async () => {
    expect(await hashPassword(STRONG)).not.toBe(await hashPassword(STRONG));
  });

  it("enforces the administrator password policy", () => {
    expect(checkPasswordStrength(STRONG, "owner@anan.test").ok).toBe(true);
    expect(checkPasswordStrength("short1!A", "owner@anan.test").ok).toBe(false);
    expect(checkPasswordStrength("alllowercase123!", "owner@anan.test").ok).toBe(false);
    expect(checkPasswordStrength("NoNumbersHere!!", "owner@anan.test").ok).toBe(false);
    expect(checkPasswordStrength("NoSymbols12345", "owner@anan.test").ok).toBe(false);
    expect(checkPasswordStrength("OwnerName-2026!", "owner@anan.test").ok).toBe(false);
  });
});

describe("AdminProvisioningService initial admin", () => {
  it("creates the first super admin with a hashed password and an audit row", async () => {
    const { prisma, created, audits } = fakePrisma();
    const result = await service(prisma).provisionInitialAdmin({ email: "Owner@ANAN.test", password: STRONG });
    expect(result.created).toBe(true);
    expect(result.superAdmin).toBe(true);
    expect(created).toHaveLength(1);
    expect(created[0].role).toBe("ADMIN");
    expect(created[0].isSuperAdmin).toBe(true);
    expect(created[0].email).toBe("owner@anan.test");
    expect(String(created[0].passwordHash)).not.toContain(STRONG);
    expect(audits[0].action).toBe("ADMIN_PROVISION_BOOTSTRAP");
  });

  it("is idempotent and never resets the password", async () => {
    const hash = await hashPassword(STRONG);
    const existing = {
      id: "admin-1",
      email: "owner@anan.test",
      role: "ADMIN",
      isActive: true,
      isSuperAdmin: true,
      passwordHash: hash,
    };
    const { prisma, created } = fakePrisma([existing]);
    const result = await service(prisma).provisionInitialAdmin({ email: "owner@anan.test", password: "Another-Pass-2026!" });
    expect(result.created).toBe(false);
    expect(created).toHaveLength(0);
    expect(existing.passwordHash).toBe(hash);
  });

  it("refuses to promote an existing customer", async () => {
    const customer = { id: "cust-1", email: "buyer@anan.test", role: "CUSTOMER", isActive: true, isSuperAdmin: false, passwordHash: null };
    const { prisma, created } = fakePrisma([customer]);
    await expect(service(prisma).provisionInitialAdmin({ email: "buyer@anan.test", password: STRONG })).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(created).toHaveLength(0);
  });

  it("refuses to promote an existing seller", async () => {
    const seller = { id: "sell-1", email: "store@anan.test", role: "SELLER", isActive: true, isSuperAdmin: false, passwordHash: null };
    const { prisma, created } = fakePrisma([seller]);
    await expect(service(prisma).provisionInitialAdmin({ email: "store@anan.test", password: STRONG })).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(created).toHaveLength(0);
  });

  it("stops when a different super admin already exists", async () => {
    const owner = { id: "admin-1", email: "owner@anan.test", role: "ADMIN", isActive: true, isSuperAdmin: true, passwordHash: "x" };
    const { prisma } = fakePrisma([owner]);
    await expect(service(prisma).provisionInitialAdmin({ email: "second@anan.test", password: STRONG })).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it("needs ALLOW_INITIAL_ADMIN_SEED in production", async () => {
    const { prisma, created } = fakePrisma();
    await expect(
      service(prisma, { NODE_ENV: "production" }).provisionInitialAdmin({ email: "owner@anan.test", password: STRONG }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(created).toHaveLength(0);
  });

  it("allows production when the one-run flag is set", async () => {
    const { prisma } = fakePrisma();
    const result = await service(prisma, { NODE_ENV: "production", ALLOW_INITIAL_ADMIN_SEED: "true" }).provisionInitialAdmin({
      email: "owner@anan.test",
      password: STRONG,
    });
    expect(result.created).toBe(true);
  });

  it("rejects a weak password and an invalid email", async () => {
    const { prisma } = fakePrisma();
    await expect(service(prisma).provisionInitialAdmin({ email: "owner@anan.test", password: "short" })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(service(prisma).provisionInitialAdmin({ email: "not-an-email", password: STRONG })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});

describe("AdminProvisioningService additional admins", () => {
  const owner = {
    id: "admin-1",
    email: "owner@anan.test",
    role: "ADMIN",
    isActive: true,
    isSuperAdmin: true,
    passwordHash: "stored",
  };
  const plainAdmin = { ...owner, id: "admin-2", email: "staff@anan.test", isSuperAdmin: false };

  it("creates a normal admin and records the actor", async () => {
    const { prisma, created, audits } = fakePrisma([owner]);
    const result = await service(prisma).createAdmin({
      actorUserId: owner.id,
      email: "new@anan.test",
      password: STRONG,
    });
    expect(result.created).toBe(true);
    expect(result.superAdmin).toBe(false);
    expect(created[0].isSuperAdmin).toBe(false);
    expect(audits[0]).toMatchObject({ actorUserId: owner.id, action: "ADMIN_PROVISION_CREATE" });
  });

  it("refuses an actor who is not a super admin", async () => {
    const { prisma, created } = fakePrisma([owner, plainAdmin]);
    await expect(
      service(prisma).createAdmin({ actorUserId: plainAdmin.id, email: "new@anan.test", password: STRONG }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(created).toHaveLength(0);
  });

  it("refuses a customer or an inactive actor", async () => {
    const customer = { ...owner, id: "cust-1", role: "CUSTOMER", isSuperAdmin: false };
    const inactive = { ...owner, id: "admin-9", isActive: false };
    const { prisma } = fakePrisma([customer, inactive]);
    await expect(
      service(prisma).createAdmin({ actorUserId: customer.id, email: "new@anan.test", password: STRONG }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service(prisma).createAdmin({ actorUserId: inactive.id, email: "new@anan.test", password: STRONG }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("refuses a duplicate or already-used email", async () => {
    const buyer = { id: "cust-1", email: "buyer@anan.test", role: "CUSTOMER", isActive: true, isSuperAdmin: false, passwordHash: null };
    const { prisma } = fakePrisma([owner, buyer]);
    await expect(
      service(prisma).createAdmin({ actorUserId: owner.id, email: "buyer@anan.test", password: STRONG }),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      service(prisma).createAdmin({ actorUserId: owner.id, email: "owner@anan.test", password: STRONG }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("authorizes the CLI actor with a real password check", async () => {
    const hash = await hashPassword(STRONG);
    const realOwner = { ...owner, passwordHash: hash };
    const { prisma } = fakePrisma([realOwner]);
    const svc = service(prisma);
    await expect(svc.authorizeActor("owner@anan.test", "Wrong-Password-2026!")).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(svc.authorizeActor("owner@anan.test", STRONG)).resolves.toMatchObject({ id: owner.id });
  });

  it("refuses a non-admin actor in the CLI path", async () => {
    const hash = await hashPassword(STRONG);
    const seller = { id: "sell-1", email: "store@anan.test", role: "SELLER", isActive: true, isSuperAdmin: false, passwordHash: hash };
    const { prisma } = fakePrisma([seller]);
    await expect(service(prisma).authorizeActor("store@anan.test", STRONG)).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
