import { Body, Controller, Get, Headers, Param, Patch, Query, UseGuards } from "@nestjs/common";
import { ReviewAdminReturnDto } from "./dto/return-review.dto";
import { AdminNotificationsService } from "./admin-notifications.service";
import { AdminStepUpGuard } from "../auth/admin-step-up.guard";

@Controller("admin/returns")
export class AdminReturnsController {
  constructor(private readonly admin: AdminNotificationsService) {}

  @Get()
  list(@Headers("authorization") authorization?: string, @Query("status") status?: string) {
    return this.admin.listReturns(authorization, status);
  }

  @Get(":id/refund-eligibility")
  refundEligibility(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.admin.gatewayRefundEligibility(authorization, id);
  }

  @Patch(":id/review")
  @UseGuards(AdminStepUpGuard)
  review(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: ReviewAdminReturnDto,
  ) {
    return this.admin.reviewReturn(authorization, id, input);
  }
}
