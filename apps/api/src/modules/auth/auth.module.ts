import { Module } from "@nestjs/common";
import { AuthController } from "./auth.controller";
import { DemoLoginService } from "./demo-login.service";
import { OtpDeliveryService } from "./otp-delivery.service";
import { OtpService } from "./otp.service";
import { SessionService } from "./session.service";

@Module({
  controllers: [AuthController],
  providers: [OtpDeliveryService, OtpService, SessionService, DemoLoginService],
})
export class AuthModule {}
