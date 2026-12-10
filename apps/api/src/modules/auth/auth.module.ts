import { Module } from "@nestjs/common";
import { AdminLoginService } from "./admin-login.service";
import { AdminProvisioningService } from "./admin-provisioning.service";
import { AdminSessionsController } from "./admin-sessions.controller";
import { AuthController } from "./auth.controller";
import { AuthRateLimitService } from "./auth-rate-limit.service";
import { DemoLoginService } from "./demo-login.service";
import { OtpDeliveryService } from "./otp-delivery.service";
import { OtpService } from "./otp.service";
import { PasswordAuthService } from "./password-auth.service";
import { SessionService } from "./session.service";

@Module({
  controllers: [AuthController, AdminSessionsController],
  providers: [
    AdminLoginService,
    AdminProvisioningService,
    OtpDeliveryService,
    OtpService,
    PasswordAuthService,
    SessionService,
    DemoLoginService,
    AuthRateLimitService,
  ],
  exports: [AdminProvisioningService, OtpService],
})
export class AuthModule {}
