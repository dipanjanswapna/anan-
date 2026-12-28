import { Body, Controller, Get, Headers, Param, Post, Query } from "@nestjs/common";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { AdminAccessService } from "../auth/admin-access.service";
import { AdminPickupService } from "./admin-pickup.service";

/**
 * Admin → Delivery → Seller pickup addresses. All routes need PLATFORM_MANAGE.
 */
@Controller("admin/delivery/pickup-addresses")
export class AdminPickupController {
  constructor(
    private readonly pickups: AdminPickupService,
    private readonly access: AdminAccessService,
  ) {}

  private async actor(authorization?: string) {
    const admin = await this.access.require(authorization, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
    return { userId: admin.id, sessionId: admin.sessionId };
  }

  @Get()
  async list(@Headers("authorization") authorization?: string, @Query("status") status?: string) {
    await this.actor(authorization);
    return this.pickups.list(status);
  }

  @Post(":id/review")
  async review(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: { decision?: string; note?: string },
  ) {
    const actor = await this.actor(authorization);
    return this.pickups.review(actor, id, input.decision ?? "", input.note);
  }
}
