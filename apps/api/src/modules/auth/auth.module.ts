import { Module } from "@nestjs/common";
import { AuthController } from "./auth.controller";
import { AuthRateLimitService } from "./auth-rate-limit.service";
import { DemoLoginService } from "./demo-login.service";
import { OtpDeliveryService } from "./otp-delivery.service";
import { OtpService } from "./otp.service";
import { SessionService } from "./session.service";

@Module({
  controllers: [AuthController],
  providers: [
    OtpDeliveryService,
    OtpService,
    SessionService,
    DemoLoginService,
    AuthRateLimitService,
  ],
})
export class AuthModule {}
