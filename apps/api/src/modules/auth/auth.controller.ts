import { Body, Controller, Get, Headers, HttpCode, HttpException, HttpStatus, NotFoundException, Param, Post, Query, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { AdminLoginService } from "./admin-login.service";
import { AuthRateLimitService, type AuthRateLimitScope } from "./auth-rate-limit.service";
import { AuthSettingsService } from "./auth-settings.service";
import { AdminMfaVerifyDto } from "./dto/admin-mfa.dto";
import { AdminPasswordLoginDto } from "./dto/admin-password-login.dto";
import { AdminGoogleLoginDto } from "./dto/admin-google-login.dto";
import { AdminTotpSetupBeginDto, AdminTotpSetupConfirmDto } from "./dto/admin-totp.dto";

import { DevInboxQueryDto } from "./dto/dev-inbox-query.dto";
import {
  AddEmailDto,
  ChangePasswordDto,
  ChangePhoneDto,
  SetPasswordDto,
  PasswordLoginDto,
  PasswordLoginMfaDto,
  PasswordResetDto,
  PasswordResetRequestDto,
  SignupDto,
  ValidatePasswordResetDto,
  VerifyEmailTokenDto,
  VerifyPhoneDto,
} from "./dto/password-auth.dto";
import { RequestOtpDto } from "./dto/request-otp.dto";
import { VerifyOtpDto } from "./dto/verify-otp.dto";

import { OtpDeliveryService } from "./otp-delivery.service";
import { OtpService } from "./otp.service";
import { PasswordAuthService } from "./password-auth.service";
import { EmailVerificationService } from "./email-verification.service";
import { GoogleOneTapDto } from "./dto/google-one-tap.dto";
import { GoogleOneTapService } from "./google-one-tap.service";
import { toE164Bd } from "./phone";
import { SessionService } from "./session.service";

@Controller("auth")
export class AuthController {
  constructor(
    private readonly otp: OtpService,
    private readonly sessions: SessionService,
    private readonly rateLimits: AuthRateLimitService,
    private readonly delivery: OtpDeliveryService,
    private readonly adminLogin: AdminLoginService,
    private readonly passwordAuth: PasswordAuthService,
    private readonly emailVerification: EmailVerificationService,
    private readonly googleOneTap: GoogleOneTapService,
    private readonly authSettings: AuthSettingsService,
  ) {}

  /** Public: tells the login, signup and checkout screens whether SMS OTP is on. */
  @Get("sms-policy")
  smsPolicy() {
    return this.authSettings.status();
  }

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
  ): Promise<string> {
    const ip = this.rateLimits.clientIp(request) ?? "unknown";
    const decision = await this.rateLimits.consume(scope, ip, limit);
    if (decision.allowed) return ip;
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
    const ip = await this.enforceIpLimit(request, response, "otp.request.ip", this.rateLimits.limits.otpRequestIp);
    const sent = await this.otp.request(input.phone, input.purpose);
    // A code that was actually sent is not an attack; hand the slot back so
    // normal sign-ins never trip the "too many attempts" lockout.
    await this.rateLimits.refund("otp.request.ip", ip);
    return sent;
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
    const ip = await this.enforceIpLimit(request, response, "otp.verify.ip", this.rateLimits.limits.otpVerifyIp);
    const verified = await this.otp.verify(input.phone, input.purpose, input.code);
    await this.rateLimits.refund("otp.verify.ip", ip);
    return verified;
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
    const ip = await this.enforceIpLimit(request, response, "admin.login.ip", this.rateLimits.limits.adminLoginIp);
    const loggedIn = await this.adminLogin.login(input.email, input.password, this.rateLimits.clientIp(request), request.headers?.["user-agent"] as string | undefined);
    await this.rateLimits.refund("admin.login.ip", ip);
    return loggedIn;
  }

  /**
   * Google sign-in for administrators. The Google ID token is verified on the
   * backend and matched to an existing active ADMIN/STAFF account, then the
   * same 2FA policy gate runs. Google never creates an admin account.
   */
  @Post("admin/google")
  @HttpCode(HttpStatus.OK)
  async adminGoogleLogin(
    @Body() input: AdminGoogleLoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const ip = await this.enforceIpLimit(request, response, "admin.login.ip", this.rateLimits.limits.adminLoginIp);
    const loggedIn = await this.adminLogin.loginWithGoogle(input.credential, this.rateLimits.clientIp(request), request.headers?.["user-agent"] as string | undefined);
    await this.rateLimits.refund("admin.login.ip", ip);
    return loggedIn;
  }

  /**
   * First-time authenticator setup for an ADMIN/STAFF account that has no
   * second factor yet. Reachable only with the short-lived setup token from
   * a successful password step, plus the password again. No session exists
   * until the first TOTP code is confirmed.
   */
  @Post("admin/totp/setup/begin")
  @HttpCode(HttpStatus.OK)
  async adminTotpSetupBegin(
    @Body() input: AdminTotpSetupBeginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const ip = await this.enforceIpLimit(request, response, "admin.login.ip", this.rateLimits.limits.adminLoginIp);
    const result = await this.adminLogin.beginSetup(input.setupToken, input.password);
    await this.rateLimits.refund("admin.login.ip", ip);
    return result;
  }

  @Post("admin/totp/setup/confirm")
  @HttpCode(HttpStatus.OK)
  async adminTotpSetupConfirm(
    @Body() input: AdminTotpSetupConfirmDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const ip = await this.enforceIpLimit(request, response, "admin.login.ip", this.rateLimits.limits.adminLoginIp);
    const result = await this.adminLogin.confirmSetup(input.setupToken, input.password, input.code, this.rateLimits.clientIp(request), request.headers?.["user-agent"] as string | undefined);
    await this.rateLimits.refund("admin.login.ip", ip);
    return result;
  }

  /**
   * Second factor for admin sign-in. Only reachable with the short-lived
   * challenge token from the password step. The challenge records whether
   * it expects a TOTP code or a phone code; a recovery code works for both.
   * The same IP limit as the password step applies, so codes cannot be
   * guessed faster than passwords.
   */
  @Post("admin/login/mfa")
  @HttpCode(HttpStatus.OK)
  async adminMfaVerify(
    @Body() input: AdminMfaVerifyDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const ip = await this.enforceIpLimit(request, response, "admin.login.ip", this.rateLimits.limits.adminLoginIp);
    const verified = await this.adminLogin.verifyMfa(input.challengeToken, input.code, this.rateLimits.clientIp(request), request.headers?.["user-agent"] as string | undefined);
    await this.rateLimits.refund("admin.login.ip", ip);
    return verified;
  }


  /** Public customer sign-up. The server always creates a CUSTOMER. */
  @Post("signup")
  @HttpCode(HttpStatus.CREATED)
  async signup(
    @Body() input: SignupDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.enforceIpLimit(request, response, "password.signup.ip", this.rateLimits.limits.passwordSignupIp);
    return this.passwordAuth.signup(input, this.rateLimits.clientIp(request));
  }

  /**
   * Email-or-phone + password sign-in for every role. `expectRole` lets a
   * workspace screen refuse a session that belongs to another role, while the
   * server still checks the role again on every protected request.
   */
  @Post("login")
  @HttpCode(HttpStatus.OK)
  async passwordLogin(
    @Body() input: PasswordLoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const ip = await this.enforceIpLimit(request, response, "password.login.ip", this.rateLimits.limits.passwordLoginIp);
    const loggedIn = await this.passwordAuth.login(input, this.rateLimits.clientIp(request));
    await this.rateLimits.refund("password.login.ip", ip);
    return loggedIn;
  }

  /**
   * Google One Tap sign-in. The browser sends the Google ID token; the API
   * verifies it and issues the same opaque session token as password login.
   */
  /** Second step for customer/seller sign-in after password or Google when 2FA is on. */
  @Post("login/mfa")
  @HttpCode(HttpStatus.OK)
  async passwordLoginMfa(
    @Body() input: PasswordLoginMfaDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const ip = await this.enforceIpLimit(request, response, "password.login.ip", this.rateLimits.limits.passwordLoginIp);
    const loggedIn = await this.passwordAuth.verifyLoginMfa(input.challengeToken, input.code, this.rateLimits.clientIp(request));
    await this.rateLimits.refund("password.login.ip", ip);
    return loggedIn;
  }

  @Post("google/one-tap")
  @HttpCode(HttpStatus.OK)
  async googleOneTapLogin(
    @Body() input: GoogleOneTapDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const ip = await this.enforceIpLimit(request, response, "password.login.ip", this.rateLimits.limits.passwordLoginIp);
    const loggedIn = await this.googleOneTap.login(input.credential, this.rateLimits.clientIp(request), input.password, input.nonce);
    await this.rateLimits.refund("password.login.ip", ip);
    return loggedIn;
  }

  @Post("password/reset/request")
  @HttpCode(HttpStatus.ACCEPTED)
  async passwordResetRequest(
    @Body() input: PasswordResetRequestDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.enforceIpLimit(request, response, "password.reset.ip", this.rateLimits.limits.passwordResetIp);
    return this.passwordAuth.requestPasswordReset(input.email, this.rateLimits.clientIp(request));
  }

  @Post("password/reset/validate")
  @HttpCode(HttpStatus.OK)
  async passwordResetValidate(
    @Body() input: ValidatePasswordResetDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.enforceIpLimit(request, response, "password.reset.ip", this.rateLimits.limits.passwordResetIp);
    return this.passwordAuth.validatePasswordResetToken(input.token);
  }

  @Post("password/reset")
  @HttpCode(HttpStatus.OK)
  async passwordReset(
    @Body() input: PasswordResetDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.enforceIpLimit(request, response, "password.reset.ip", this.rateLimits.limits.passwordResetIp);
    return this.passwordAuth.resetPassword(input, this.rateLimits.clientIp(request));
  }

  /** Ask for a code for the signed-in account's own number. */
  @Post("phone/request")
  @HttpCode(HttpStatus.ACCEPTED)
  async requestPhoneVerification(
    @Headers("authorization") authorization: string | undefined,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.enforceIpLimit(request, response, "otp.request.ip", this.rateLimits.limits.otpRequestIp);
    const { sessionId, user } = await this.passwordAuth.sessionAccount(authorization);
    return this.passwordAuth.requestOwnPhoneCode(user.id, sessionId);
  }

  /** Prove the saved number; this is what unlocks a first purchase. */
  @Post("phone/verify")
  @HttpCode(HttpStatus.OK)
  async verifyPhone(
    @Headers("authorization") authorization: string | undefined,
    @Body() input: VerifyPhoneDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.enforceIpLimit(request, response, "otp.verify.ip", this.rateLimits.limits.otpVerifyIp);
    const { sessionId, user } = await this.passwordAuth.sessionAccount(authorization);
    return this.passwordAuth.verifyPhone(user.id, input.code, this.rateLimits.clientIp(request), sessionId);
  }

  @Post("phone/change")
  @HttpCode(HttpStatus.OK)
  async changePhone(@Headers("authorization") authorization: string | undefined, @Body() input: ChangePhoneDto) {
    const { sessionId, user } = await this.passwordAuth.sessionAccount(authorization);
    return this.passwordAuth.changePhone(user.id, input, null, sessionId);
  }

  @Post("password/change")
  @HttpCode(HttpStatus.OK)
  async changePassword(
    @Headers("authorization") authorization: string | undefined,
    @Body() input: ChangePasswordDto,
    @Req() request: Request,
  ) {
    return this.passwordAuth.changePassword(authorization, input, this.rateLimits.clientIp(request));
  }

  @Post("password/set")
  @HttpCode(HttpStatus.OK)
  async setPassword(
    @Headers("authorization") authorization: string | undefined,
    @Body() input: SetPasswordDto,
    @Req() request: Request,
  ) {
    return this.passwordAuth.setPassword(authorization, input, this.rateLimits.clientIp(request));
  }

  @Get("login-history")
  loginHistory(@Headers("authorization") authorization?: string) {
    return this.passwordAuth.loginHistory(authorization);
  }

  @Post("email/verify/request")
  @HttpCode(HttpStatus.ACCEPTED)
  async requestEmailVerification(
    @Headers("authorization") authorization: string | undefined,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.enforceIpLimit(request, response, "password.reset.ip", this.rateLimits.limits.passwordResetIp);
    const { sessionId, user } = await this.passwordAuth.sessionAccount(authorization);
    return this.passwordAuth.requestEmailVerification(user.id, sessionId);
  }

  @Post("email/verify")
  @HttpCode(HttpStatus.OK)
  async verifyEmailToken(@Body() input: VerifyEmailTokenDto) {
    return this.emailVerification.verifyToken(input.token);
  }

  @Post("email/add")
  @HttpCode(HttpStatus.OK)
  async addEmail(@Headers("authorization") authorization: string | undefined, @Body() input: AddEmailDto) {
    const { sessionId, user } = await this.passwordAuth.sessionAccount(authorization);
    return this.passwordAuth.addEmail(user.id, input, null, sessionId);
  }

  @Get("session")
  current(@Headers("authorization") authorization: string | undefined, @Req() request: Request) {
    return this.sessions.current(authorization, request);
  }

  /** Devices signed in to this account, with the device and network seen. */
  @Get("sessions")
  listSessions(@Headers("authorization") authorization: string | undefined, @Req() request: Request) {
    return this.sessions.list(authorization, request);
  }

  @Post("sessions/revoke-others")
  @HttpCode(HttpStatus.OK)
  revokeOtherSessions(@Headers("authorization") authorization?: string) {
    return this.sessions.revokeOtherSessions(authorization);
  }

  @Post("sessions/:id/revoke")
  @HttpCode(HttpStatus.OK)
  revokeSession(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.sessions.revokeOne(authorization, id);
  }

  @Post("logout")
  @HttpCode(HttpStatus.OK)
  logout(@Headers("authorization") authorization?: string) {
    return this.sessions.revoke(authorization);
  }

  /** List the sign-in identities linked to the signed-in account. */
  @Get("identities")
  identities(@Headers("authorization") authorization?: string) {
    return this.passwordAuth.listIdentities(authorization);
  }

  /** Unlink Google from the signed-in account. Refused when it is the only sign-in method. */
  @Post("identities/google/unlink")
  @HttpCode(HttpStatus.OK)
  unlinkGoogle(
    @Headers("authorization") authorization: string | undefined,
    @Body() input: { password?: string },
    @Req() request: Request,
  ) {
    return this.passwordAuth.unlinkGoogle(authorization, this.rateLimits.clientIp(request), input?.password);
  }
}
