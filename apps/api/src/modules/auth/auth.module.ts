import { Module } from "@nestjs/common";
import { AdminBootstrapService } from "./admin-bootstrap.service";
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
    AdminBootstrapService,
    AdminProvisioningService,
    OtpDeliveryService,
    OtpService,
    PasswordAuthService,
    SessionService,
    DemoLoginService,
    AuthRateLimitService,
  ],
  exports: [AdminProvisioningService, AdminBootstrapService, OtpService, AuthRateLimitService],
})
export class AuthModule {}
