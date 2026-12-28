import { Controller, Get, Headers } from "@nestjs/common";
import { StoreAuth } from "../stores/store-auth.service";
import { SellerPermissionsService } from "./seller-permissions.service";

@Controller("seller/permissions")
export class SellerPermissionsController {
  constructor(
    private readonly service: SellerPermissionsService,
    private readonly auth: StoreAuth,
  ) {}

  @Get("me")
  async me(@Headers("authorization") authorization?: string) {
    // Only an approved seller session may read its effective permissions.
    // StoreAuth.seller throws 401 for missing, revoked, expired or
    // non-seller sessions, so anonymous callers get nothing.
    await this.auth.seller(authorization);
    return { permissions: this.service.permissionsForUser("SELLER") };
  }
}
