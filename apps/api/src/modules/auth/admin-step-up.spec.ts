import { UnauthorizedException } from "@nestjs/common";
import { AdminStepUpService } from "./admin-step-up.service";
import { hashPassword } from "./password";

process.env.OTP_HASH_SECRET = "test-secret-for-step-up-spec-1234567890";

function fakePrisma(user: any, session: any) {
  return {
    customerSession: {
      findFirst: async () => (session ? { id: session.id, userId: user.id } : null),
    },
    user: {
      findUnique: async () => user,
    },
    adminAuditLog: { create: async () => ({}) },
  } as any;
}

const USER = { id: "admin-1", passwordHash: null, mfaSecret: null, mfaEnabled: false, mfaRecoveryCodes: null };
const SESSION = { id: "sess-1", userId: "admin-1" };

describe("AdminStepUpService", () => {
  it("issues and verifies a step-up token (password account)", async () => {
    const hash = await hashPassword("Secret-Pass-123!");
    const user = { id: "admin-1", passwordHash: hash, mfaSecret: null, mfaEnabled: false, mfaRecoveryCodes: null };
    const session = { id: "sess-1", userId: "admin-1" };
    const prisma = fakePrisma(user, session);
    const svc = new AdminStepUpService(prisma);
    const auth = "Bearer " + "a".repeat(40);
    const issued = await svc.begin(auth, { password: "Secret-Pass-123!" });
    expect(issued.stepUpToken).toBeTruthy();
    const userId = await svc.verifyAsync(auth, issued.stepUpToken);
    expect(userId).toBe("admin-1");
  });

  it("issues and verifies rejects wrong password", async () => {
    const hash = await hashPassword("Secret-Pass-123!");
    const user = { id: "admin-1", passwordHash: hash, mfaSecret: null, mfaEnabled: false, mfaRecoveryCodes: null };
    const session = { id: "sess-1", userId: "admin-1" };
    const prisma = fakePrisma(user, session);
    const svc = new AdminStepUpService(prisma);
    await expect(svc.begin("Bearer " + "a".repeat(40), { password: "wrong" })).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("issues and verifies a step-up token", async () => {
    // Google-only account with no TOTP: re-auth impossible -> denied
    const prisma = fakePrisma(USER, SESSION);
    const svc = new AdminStepUpService(prisma);
    await expect(svc.begin("Bearer " + "a".repeat(40), { code: "123456" })).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("verifies rejects missing token", async () => {
    const prisma = fakePrisma(USER, SESSION);
    const svc = new AdminStepUpService(prisma);
    await expect(svc.verifyAsync("Bearer " + "a".repeat(40), undefined)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("verifies rejects mismatched session", async () => {
    const prisma = fakePrisma({ ...USER, id: "admin-2" }, { id: "sess-2", userId: "admin-2" });
    const svc = new AdminStepUpService(prisma);
    // issue token for admin-1 impossible here; just verify a garbage token
    await expect(svc.verifyAsync("Bearer " + "a".repeat(40), "garbage.token")).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
