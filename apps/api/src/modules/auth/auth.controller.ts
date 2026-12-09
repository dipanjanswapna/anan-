import { Body, Controller, Get, Headers, HttpCode, HttpException, HttpStatus, NotFoundException, Post, Query, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { AdminLoginService } from "./admin-login.service";
import { AuthRateLimitService, type AuthRateLimitScope } from "./auth-rate-limit.service";
import { AdminPasswordLoginDto } from "./dto/admin-password-login.dto";
import { DemoLoginDto } from "./dto/demo-login.dto";
import { DevInboxQueryDto } from "./dto/dev-inbox-query.dto";
import { RequestOtpDto } from "./dto/request-otp.dto";
import { VerifyOtpDto } from "./dto/verify-otp.dto";
import { DemoLoginService } from "./demo-login.service";
import { OtpDeliveryService } from "./otp-delivery.service";
import { OtpService } from "./otp.service";
import { toE164Bd } from "./phone";
import { SessionService } from "./session.service";

@Controller("auth")
export class AuthController {
  constructor(
    private readonly otp: OtpService,
    private readonly sessions: SessionService,
    private readonly demo: DemoLoginService,
    private readonly rateLimits: AuthRateLimitService,
    private readonly delivery: OtpDeliveryService,
    private readonly adminLogin: AdminLoginService,
  ) {}

  /**
   * Apply the IP limit for an authentication action. Uses only the client
   * address resolved through the trusted-proxy policy, and answers with a
   * generic message plus `Retry-After` so the response never reveals whether an
   * account or phone number is eligible.
   */
  private async enforceIpLimit(
    request: Request,
    response: Response,
    scope: AuthRateLimitScope,
    limit: number,
  ): Promise<void> {
    const ip = this.rateLimits.clientIp(request);
    const decision = await this.rateLimits.consume(scope, ip ?? "unknown", limit);
    if (decision.allowed) return;
    response.setHeader("Retry-After", String(decision.retryAfterSeconds));
    throw new HttpException(
      {
        message: "Too many attempts. Please wait a little and try again.",
        retryAfterSeconds: decision.retryAfterSeconds,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  /**
   * Send a code. `request`, `send` and `resend` are aliases: the resend rules
   * (cooldown, per-purpose and per-phone windows) live in `OtpService` and
   * apply to all three.
   */
  @Post(["otp/request", "otp/send", "otp/resend"])
  @HttpCode(HttpStatus.ACCEPTED)
  async request(
    @Body() input: RequestOtpDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.enforceIpLimit(request, response, "otp.request.ip", this.rateLimits.limits.otpRequestIp);
    return this.otp.request(input.phone, input.purpose);
  }

  /**
   * Development only: read the last mocked SMS for a phone number.
   *
   * Returns 404 unless the mock provider is active (never in production), so a
   * deployed API cannot leak a code. The mock message is held in process
   * memory and disappears on restart.
   */
  @Get("otp/dev-inbox")
  devInbox(@Query() query: DevInboxQueryDto) {
    const message = this.delivery.lastMockMessage(toE164Bd(query.phone));
    if (!message) {
      throw new NotFoundException("No mocked verification message for this number.");
    }
    return {
      mocked: true,
      phone: message.phone,
      message: message.message,
      createdAt: message.createdAt.toISOString(),
    };
  }

  @Post("otp/verify")
  @HttpCode(HttpStatus.OK)
  async verify(
    @Body() input: VerifyOtpDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.enforceIpLimit(request, response, "otp.verify.ip", this.rateLimits.limits.otpVerifyIp);
    return this.otp.verify(input.phone, input.purpose, input.code);
  }

  /**
   * Email + password sign-in for administrators and staff.
   * Customers and sellers never use this route; they stay on phone OTP.
   */
  @Post("admin/login")
  @HttpCode(HttpStatus.OK)
  async adminPasswordLogin(
    @Body() input: AdminPasswordLoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.enforceIpLimit(request, response, "admin.login.ip", this.rateLimits.limits.adminLoginIp);
    return this.adminLogin.login(input.email, input.password);
  }

  @Post("demo")
  @HttpCode(HttpStatus.OK)
  async demoSignIn(
    @Body() input: DemoLoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.enforceIpLimit(request, response, "demo.signin.ip", this.rateLimits.limits.demoLoginIp);
    return this.demo.signIn(input.role);
  }

  @Get("session")
  current(@Headers("authorization") authorization?: string) {
    return this.sessions.current(authorization);
  }

  @Post("logout")
  @HttpCode(HttpStatus.OK)
  logout(@Headers("authorization") authorization?: string) {
    return this.sessions.revoke(authorization);
  }
}
