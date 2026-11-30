import { Module } from "@nestjs/common";
import { AdminPlatformController } from "./admin-platform.controller";
import { PlatformController } from "./platform.controller";
import { PlatformService } from "./platform.service";

@Module({
  controllers: [PlatformController, AdminPlatformController],
  providers: [PlatformService],
})
export class PlatformModule {}
