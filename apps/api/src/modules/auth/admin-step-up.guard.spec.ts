import { ExecutionContext } from "@nestjs/common";
import { UnauthorizedException } from "@nestjs/common";
import { AdminStepUpGuard } from "./admin-step-up.guard";

describe("AdminStepUpGuard", () => {
  function ctx(headers: Record<string, string>) {
    return {
      switchToHttp: () => ({
        getRequest: () => ({ headers }),
      }),
    } as unknown as ExecutionContext;
  }

  it("allows when step-up verifies", async () => {
    const service = { verifyAsync: jest.fn().mockResolvedValue("admin-1") } as any;
    const guard = new AdminStepUpGuard(service);
    await expect(guard.canActivate(ctx({ authorization: "Bearer " + "a".repeat(40), "x-admin-step-up": "tok" }))).resolves.toBe(true);
    expect(service.verifyAsync).toHaveBeenCalled();
  });

  it("blocks when no step-up token", async () => {
    const service = { verifyAsync: jest.fn().mockRejectedValue(new UnauthorizedException("missing")) } as any;
    const guard = new AdminStepUpGuard(service);
    await expect(guard.canActivate(ctx({ authorization: "Bearer " + "a".repeat(40) }))).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("blocks when verification fails", async () => {
    const service = { verifyAsync: jest.fn().mockRejectedValue(new UnauthorizedException("bad")) } as any;
    const guard = new AdminStepUpGuard(service);
    await expect(guard.canActivate(ctx({ authorization: "Bearer " + "a".repeat(40), "x-admin-step-up": "bad" }))).rejects.toBeInstanceOf(UnauthorizedException);
  });
});