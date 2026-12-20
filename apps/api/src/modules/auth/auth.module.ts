import { Module } from "@nestjs/common";
import { EmailDeliveryModule } from "../outbox/email-delivery.module";
import { AdminAccessService } from "./admin-access.service";
import { AdminStepUpController } from "./admin-step-up.controller";
import { AdminStepUpGuard } from "./admin-step-up.guard";
import { AdminStepUpService } from "./admin-step-up.service";
import { AdminBootstrapService } from "./admin-bootstrap.service";
import { AdminLoginService } from "./admin-login.service";
import { AdminProvisioningService } from "./admin-provisioning.service";
import { AdminSessionsController } from "./admin-sessions.controller";
import { AdminTotpController } from "./admin-totp.controller";
import { AdminTotpService } from "./admin-totp.service";
import { AuthController } from "./auth.controller";
import { AuthEmailsService } from "./auth-emails.service";
import { AuthRateLimitService } from "./auth-rate-limit.service";
import { AuthSettingsService } from "./auth-settings.service";
import { CustomerTotpController } from "./customer-totp.controller";
import { CustomerTotpService } from "./customer-totp.service";
import { EmailVerificationService } from "./email-verification.service";
import { GoogleOneTapService } from "./google-one-tap.service";
import { OtpDeliveryService } from "./otp-delivery.service";
import { OtpService } from "./otp.service";
import { PasswordAuthService } from "./password-auth.service";
import { SessionService } from "./session.service";

@Module({
  imports: [EmailDeliveryModule],
  controllers: [AuthController, AdminSessionsController, AdminTotpController, CustomerTotpController, AdminStepUpController],
  providers: [
    AdminAccessService,
    AdminLoginService,
    AdminStepUpService,
    AdminStepUpGuard,
    AdminBootstrapService,
    AdminProvisioningService,
    AdminTotpService,
    AuthEmailsService,
    CustomerTotpService,
    EmailVerificationService,
    GoogleOneTapService,
    OtpDeliveryService,
    OtpService,
    PasswordAuthService,
    SessionService,
    AuthRateLimitService,
    AuthSettingsService,
  ],
  exports: [AdminProvisioningService, AdminBootstrapService, AdminTotpService, AuthEmailsService, CustomerTotpService, EmailVerificationService, OtpService, OtpDeliveryService, AuthRateLimitService, AuthSettingsService, SessionService, AdminAccessService, AdminStepUpService, AdminStepUpGuard],
})
export class AuthModule {}
