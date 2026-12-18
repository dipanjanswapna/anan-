import { Body, Controller, Get, Headers, Param, Patch, Query } from "@nestjs/common";
import { PlatformService } from "./platform.service";

@Controller("admin")
export class AdminPlatformController {
  constructor(private readonly platform: PlatformService) {}

  @Get("platform")
  getOverview(@Headers("authorization") authorization?: string) {
    return this.platform.getAdmin(authorization);
  }

  @Get("audit")
  getAuditLog(@Headers("authorization") authorization?: string, @Query("page") page?: string, @Query("limit") limit?: string) {
    return this.platform.getAuditLog(authorization, Number(page) || 1, Math.min(Number(limit) || 50, 200));
  }

  @Patch("platform/auth/sms")
  updateSmsOtp(
    @Headers("authorization") authorization: string | undefined,
    @Body() input: { enabled?: boolean },
  ) {
    return this.platform.updateSmsOtp(authorization, input?.enabled === true);
  }

  @Patch("platform/capabilities/:key")
  updateCapability(
    @Headers("authorization") authorization: string | undefined,
    @Param("key") key: string,
    @Body() input: { status?: string; summary?: string },
  ) {
    return this.platform.updateCapability(authorization, key, input ?? {});
  }
}
