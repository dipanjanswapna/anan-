import { Controller, Get } from "@nestjs/common";
import { PlatformService } from "./platform.service";

@Controller("platform")
export class PlatformController {
  constructor(private readonly platform: PlatformService) {}

  @Get()
  getPlatform() {
    return this.platform.getPublic();
  }

  /** Live payment and delivery choices. Public pages read this instead of fixed text. */
  @Get("commerce-policy")
  getCommercePolicy() {
    return this.platform.getPublicCommercePolicy();
  }
}
