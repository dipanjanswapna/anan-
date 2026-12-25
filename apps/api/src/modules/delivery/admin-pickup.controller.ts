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

  private async actor(authorization?: string): Promise<string> {
    const admin = await this.access.require(authorization, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
    return admin.id;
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
    const actorUserId = await this.actor(authorization);
    return this.pickups.review(actorUserId, id, input.decision ?? "", input.note);
  }
}
