import { Module } from "@nestjs/common";
import { AdminBootstrapService } from "./admin-bootstrap.service";
import { AdminLoginService } from "./admin-login.service";
import { AdminProvisioningService } from "./admin-provisioning.service";
import { AdminSessionsController } from "./admin-sessions.controller";
import { AdminTotpController } from "./admin-totp.controller";
import { AdminTotpService } from "./admin-totp.service";
import { AuthController } from "./auth.controller";
import { AuthRateLimitService } from "./auth-rate-limit.service";
import { DemoLoginService } from "./demo-login.service";
import { OtpDeliveryService } from "./otp-delivery.service";
import { OtpService } from "./otp.service";
import { PasswordAuthService } from "./password-auth.service";
import { SessionService } from "./session.service";

@Module({
  controllers: [AuthController, AdminSessionsController, AdminTotpController],
  providers: [
    AdminLoginService,
    AdminBootstrapService,
    AdminProvisioningService,
    AdminTotpService,
    OtpDeliveryService,
    OtpService,
    PasswordAuthService,
    SessionService,
    DemoLoginService,
    AuthRateLimitService,
  ],
  exports: [AdminProvisioningService, AdminBootstrapService, AdminTotpService, OtpService, AuthRateLimitService, SessionService],
})
export class AuthModule {}
