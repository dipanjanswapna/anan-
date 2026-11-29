import { Controller, Get, Headers, Query } from "@nestjs/common";
import { AdminMembershipService } from "./admin-membership.service";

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
}
