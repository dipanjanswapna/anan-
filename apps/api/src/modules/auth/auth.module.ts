import { Module } from "@nestjs/common";
import { EmailDeliveryModule } from "../outbox/email-delivery.module";
import { AdminAccessService } from "./admin-access.service";
import { AdminBootstrapService } from "./admin-bootstrap.service";
import { AdminLoginService } from "./admin-login.service";
import { AdminProvisioningService } from "./admin-provisioning.service";
import { AdminSessionsController } from "./admin-sessions.controller";
import { AdminTotpController } from "./admin-totp.controller";
import { AdminTotpService } from "./admin-totp.service";
import { AuthController } from "./auth.controller";
import { AuthRateLimitService } from "./auth-rate-limit.service";
import { AuthSettingsService } from "./auth-settings.service";
import { EmailVerificationService } from "./email-verification.service";
import { GoogleOneTapService } from "./google-one-tap.service";
import { OtpDeliveryService } from "./otp-delivery.service";
import { OtpService } from "./otp.service";
import { PasswordAuthService } from "./password-auth.service";
import { SessionService } from "./session.service";

@Module({
  imports: [EmailDeliveryModule],
  controllers: [AuthController, AdminSessionsController, AdminTotpController],
  providers: [
    AdminAccessService,
    AdminLoginService,
    AdminBootstrapService,
    AdminProvisioningService,
    AdminTotpService,
    EmailVerificationService,
    GoogleOneTapService,
    OtpDeliveryService,
    OtpService,
    PasswordAuthService,
    SessionService,
    AuthRateLimitService,
    AuthSettingsService,
  ],
  exports: [AdminProvisioningService, AdminBootstrapService, AdminTotpService, EmailVerificationService, OtpService, OtpDeliveryService, AuthRateLimitService, AuthSettingsService, SessionService, AdminAccessService],
})
export class AuthModule {}
