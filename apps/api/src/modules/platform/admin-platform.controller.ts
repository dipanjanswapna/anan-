import { Body, Controller, Get, Headers, Param, Patch } from "@nestjs/common";
import { PlatformService } from "./platform.service";

@Controller("admin/platform")
export class AdminPlatformController {
  constructor(private readonly platform: PlatformService) {}

  @Get()
  getOverview(@Headers("authorization") authorization?: string) {
    return this.platform.getAdmin(authorization);
  }

  @Patch("capabilities/:key")
  updateCapability(
    @Headers("authorization") authorization: string | undefined,
    @Param("key") key: string,
    @Body() input: { status?: string; summary?: string },
  ) {
    return this.platform.updateCapability(authorization, key, input ?? {});
  }
}
