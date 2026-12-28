import { UnauthorizedException } from "@nestjs/common";
import { PasswordAuthService } from "./password-auth.service";

function makeService(user: { id: string; passwordHash: string | null; isActive: boolean }) {
  const update = jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
    id: user.id,
    name: "Ayesha Rahman",
    email: "ayesha@example.com",
    phone: data.phone,
    role: "CUSTOMER",
    isSuperAdmin: false,
    emailVerifiedAt: new Date(),
    phoneVerifiedAt: null,
  }));
  const prisma: any = {
    user: {
      findUnique: jest.fn().mockResolvedValue(user),
      findFirst: jest.fn().mockResolvedValue(null),
      update,
    },
    authIdentityLog: { create: jest.fn().mockResolvedValue({}) },
    $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma)),
  };
  const config = { get: jest.fn() };
  const service = new PasswordAuthService(prisma as never, config as never, {} as never);
  return { service, update };
}

describe("changePhone for Google-only accounts", () => {
  it("lets a passwordless (Google) customer add a number with only a valid session", async () => {
    const { service, update } = makeService({ id: "cust-1", passwordHash: null, isActive: true });
    const result = await service.changePhone("cust-1", { phone: "01712345678" });
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "cust-1" },
        data: expect.objectContaining({ phone: "+8801712345678", phoneVerifiedAt: null }),
      }),
    );
    expect(result.user.phone).toBe("+8801712345678");
    expect(result.user.phoneVerified).toBe(false);
  });

  it("still requires the password when the account has one", async () => {
    const { service, update } = makeService({ id: "cust-2", passwordHash: "scrypt$stored", isActive: true });
    await expect(service.changePhone("cust-2", { phone: "01712345678" })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(update).not.toHaveBeenCalled();
  });
});
