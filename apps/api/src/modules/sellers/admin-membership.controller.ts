import { Body, Controller, Get, Headers, Param, Post, Query } from "@nestjs/common";
import { AdminMembershipService } from "./admin-membership.service";
import { AdjustPointsDto } from "./dto/adjust-points.dto";

@Controller("admin/membership")
export class AdminMembershipController {
  constructor(private readonly membership: AdminMembershipService) {}

  @Get("segments")
  segments(
    @Headers("authorization") authorization?: string,
    @Query("segment") segment?: string,
    @Query("days") days?: string,
    @Query("page") page?: string,
  ) {
    return this.membership.segments(authorization, segment, days, page);
  }

  @Post("customers/:userId/points")
  adjustPoints(
    @Headers("authorization") authorization: string | undefined,
    @Param("userId") userId: string,
    @Body() body: AdjustPointsDto,
  ) {
    return this.membership.adjustPoints(authorization, userId, body);
  }
}
