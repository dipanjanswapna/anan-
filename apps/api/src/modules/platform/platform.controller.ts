import { Controller, Get } from "@nestjs/common";
import { PlatformService } from "./platform.service";

@Controller("platform")
export class PlatformController {
  constructor(private readonly platform: PlatformService) {}

  @Get()
  getPlatform() {
    return this.platform.getPublic();
  }
}
