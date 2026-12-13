import { AuthModule } from "../auth/auth.module";
import { Module } from "@nestjs/common";
import { AdminPlatformController } from "./admin-platform.controller";
import { PlatformController } from "./platform.controller";
import { PlatformService } from "./platform.service";
import { PaymentsModule } from "../payments/payments.module";

@Module({
  imports: [AuthModule, PaymentsModule],
  controllers: [PlatformController, AdminPlatformController],
  providers: [PlatformService],
})
export class PlatformModule {}
