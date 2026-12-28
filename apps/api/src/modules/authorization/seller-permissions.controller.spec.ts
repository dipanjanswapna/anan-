import { UnauthorizedException } from "@nestjs/common";
import { SellerPermissionsController } from "./seller-permissions.controller";
import { SellerPermissionsService } from "./seller-permissions.service";

describe("SellerPermissionsController.me", () => {
  const service = new SellerPermissionsService();

  it("rejects anonymous callers", async () => {
    const auth = {
      seller: jest.fn().mockRejectedValue(new UnauthorizedException("An approved seller session is required.")),
    };
    const controller = new SellerPermissionsController(service, auth as never);
    await expect(controller.me(undefined)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(auth.seller).toHaveBeenCalledWith(undefined);
  });

  it("returns owner permissions for an approved seller session", async () => {
    const auth = { seller: jest.fn().mockResolvedValue({ id: "seller-1" }) };
    const controller = new SellerPermissionsController(service, auth as never);
    const result = await controller.me("Bearer valid-token");
    expect(auth.seller).toHaveBeenCalledWith("Bearer valid-token");
    expect(result.permissions).toContain("dashboard.view");
  });
});
