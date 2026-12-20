import { Controller, Get } from "@nestjs/common";
import { SellerPermissionsService } from "./seller-permissions.service";

@Controller("seller/permissions")
export class SellerPermissionsController {
  constructor(private readonly service: SellerPermissionsService) {}

  @Get("me")
  me() {
    // Effective permissions for a seller owner. Session-based role resolution
    // will replace the hardcoded role once the session guard is wired.
    return { permissions: this.service.permissionsForUser("SELLER") };
  }
}