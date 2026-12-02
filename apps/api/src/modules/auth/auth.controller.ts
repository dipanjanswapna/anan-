import { Body, Controller, Get, Headers, HttpCode, HttpException, HttpStatus, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { AuthRateLimitService, type AuthRateLimitScope } from "./auth-rate-limit.service";
import { DemoLoginDto } from "./dto/demo-login.dto";
import { RequestOtpDto } from "./dto/request-otp.dto";
import { VerifyOtpDto } from "./dto/verify-otp.dto";
import { DemoLoginService } from "./demo-login.service";
import { OtpService } from "./otp.service";
import { SessionService } from "./session.service";

@Controller("auth")
export class AuthController {
  constructor(
    private readonly otp: OtpService,
    private readonly sessions: SessionService,
    private readonly demo: DemoLoginService,
    private readonly rateLimits: AuthRateLimitService,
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

  @Post("otp/request")
  @HttpCode(HttpStatus.ACCEPTED)
  async request(
    @Body() input: RequestOtpDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.enforceIpLimit(request, response, "otp.request.ip", this.rateLimits.limits.otpRequestIp);
    return this.otp.request(input.phone, input.purpose);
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
