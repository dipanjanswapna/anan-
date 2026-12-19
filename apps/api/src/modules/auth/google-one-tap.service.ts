import {
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { UserRole } from "@prisma/client";
import { createHash, createPublicKey, randomBytes, verify as verifySignature, type JsonWebKey } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { ensureCreatorProfile } from "../social-studio/creator-profile";
import { auditAuth } from "./auth-audit";
import { isEmailShape, maskIdentifier, normalizeEmail } from "./identity";
import { AuthSettingsService } from "./auth-settings.service";
import { AuthEmailsService } from "./auth-emails.service";
import { CustomerTotpService } from "./customer-totp.service";
import { issueSession, MAX_CUSTOMER_ACTIVE_SESSIONS } from "./session-issue";
import { verifyPassword } from "./password";

const CERTS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 5000;
const DEFAULT_CACHE_MS = 60 * 60 * 1000;
const MIN_CACHE_MS = 60 * 1000;
const ISSUERS = new Set(["accounts.google.com", "https://accounts.google.com"]);

type GoogleKey = JsonWebKey & { kid?: string };
type GoogleJwtHeader = { alg?: string; kid?: string };
type GoogleJwtPayload = {
  iss?: string;
  aud?: string;
  sub?: string;
  email?: string;
  email_verified?: boolean | string;
  name?: string;
  exp?: number;
  iat?: number;
  nonce?: string;
};

type GoogleUser = {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  role: UserRole;
  isSuperAdmin: boolean;
  emailVerifiedAt: Date | null;
  phoneVerifiedAt: Date | null;
  googleSub?: string | null;
  isActive: boolean;
  sellerProfile?: { status: string } | null;
  mfaEnabled?: boolean;
  mfaSecret?: string | null;
  passwordHash?: string | null;
};

function invalidCredential(): UnauthorizedException {
  return new UnauthorizedException("Google sign-in could not be verified. Try again.");
}

function publicUser(user: GoogleUser) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    isSuperAdmin: user.isSuperAdmin,
    emailVerified: Boolean(user.emailVerifiedAt),
    phoneVerified: Boolean(user.phoneVerifiedAt),
  };
}

/**
 * Google One Tap sign-in.
 *
 * The browser receives a Google ID token (a short-lived RS256 JWT) and sends
 * it to `POST /auth/google/one-tap`. The server verifies the signature against
 * Google's published keys, checks issuer, audience and expiry, then finds or
 * creates the single ANAN User row for that email and issues the same opaque
 * `anan_session` token as the other sign-in paths. Google never sees an ANAN
 * session, and the browser never sees a Supabase or database credential.
 */
@Injectable()
export class GoogleOneTapService {
  private readonly logger = new Logger(GoogleOneTapService.name);
  private keys: GoogleKey[] = [];
  private keysExpireAt = 0;
  private keysRequest: Promise<GoogleKey[]> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly authSettings?: AuthSettingsService,
    private readonly customerTotp?: CustomerTotpService,
    private readonly authEmails?: AuthEmailsService,
  ) {}

  /** The OAuth web client id from Google Cloud, shared by web and API. */
  get clientId(): string {
    return (this.config.get<string>("GOOGLE_CLIENT_ID") ?? process.env.GOOGLE_CLIENT_ID ?? "").trim();
  }

  private async loadKeys(force = false): Promise<GoogleKey[]> {
    const now = Date.now();
    if (!force && this.keys.length && now < this.keysExpireAt) return this.keys;
    if (this.keysRequest) return this.keysRequest;
    this.keysRequest = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
      try {
        const response = await fetch(CERTS_URL, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error(`Google certs answered ${response.status}`);
        const body = (await response.json()) as { keys?: GoogleKey[] };
        const keys = Array.isArray(body.keys) ? body.keys.filter((key) => typeof key.kid === "string") : [];
        if (!keys.length) throw new Error("Google certs response had no keys");
        const maxAge = Number((response.headers.get("cache-control") ?? "").match(/max-age=(\d+)/)?.[1]);
        const ttl = Number.isFinite(maxAge) && maxAge > 0 ? Math.max(maxAge * 1000, MIN_CACHE_MS) : DEFAULT_CACHE_MS;
        this.keys = keys;
        this.keysExpireAt = Date.now() + ttl;
        return keys;
      } catch (error) {
        auditAuth(this.logger, "google.one_tap.keys", "failure", { reason: "certs-unavailable" });
        throw new ServiceUnavailableException("Google sign-in is temporarily unavailable. Try again.");
      } finally {
        clearTimeout(timer);
        this.keysRequest = null;
      }
    })();
    return this.keysRequest;
  }

  private decodePart<T>(part: string): T {
    try {
      return JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as T;
    } catch {
      throw invalidCredential();
    }
  }

  async verifyCredential(credential: string, nowMs = Date.now(), expectedNonce?: string): Promise<GoogleJwtPayload> {
    const clientId = this.clientId;
    if (!clientId) throw new ServiceUnavailableException("Google sign-in is not configured.");
    const parts = credential.split(".");
    if (parts.length !== 3 || parts.some((part) => !/^[A-Za-z0-9_-]+$/.test(part))) throw invalidCredential();
    const header = this.decodePart<GoogleJwtHeader>(parts[0]);
    if (header.alg !== "RS256" || typeof header.kid !== "string") throw invalidCredential();

    let key = (await this.loadKeys()).find((candidate) => candidate.kid === header.kid);
    if (!key) key = (await this.loadKeys(true)).find((candidate) => candidate.kid === header.kid);
    if (!key) throw invalidCredential();

    let signatureOk = false;
    try {
      const publicKey = createPublicKey({ key, format: "jwk" });
      signatureOk = verifySignature(
        "RSA-SHA256",
        Buffer.from(`${parts[0]}.${parts[1]}`),
        publicKey,
        Buffer.from(parts[2], "base64url"),
      );
    } catch {
      signatureOk = false;
    }
    if (!signatureOk) throw invalidCredential();

    const payload = this.decodePart<GoogleJwtPayload>(parts[1]);
    if (!payload.iss || !ISSUERS.has(payload.iss)) throw invalidCredential();
    if (payload.aud !== clientId) throw invalidCredential();
    if (typeof payload.exp !== "number" || payload.exp * 1000 <= nowMs) throw invalidCredential();
    if (typeof payload.iat === "number" && payload.iat * 1000 > nowMs + 5 * 60 * 1000) throw invalidCredential();
    if (typeof payload.sub !== "string" || !payload.sub) throw invalidCredential();
    if (typeof payload.email !== "string" || !isEmailShape(payload.email)) throw invalidCredential();
    if (payload.email_verified !== true && payload.email_verified !== "true") {
      throw new ForbiddenException("Your Google email address is not verified.");
    }
    // Nonce replay protection: when the browser sends a nonce, the JWT must
    // carry the same value. This prevents a captured token from being replayed.
    if (expectedNonce) {
      if (typeof payload.nonce !== "string" || payload.nonce !== expectedNonce) throw invalidCredential();
    }
    return payload;
  }

  private async issueSession(userId: string, role: string, ip?: string | null) {
    return issueSession(this.prisma, userId, {
      rememberDevice: true,
      maxActiveSessions: role === "CUSTOMER" ? MAX_CUSTOMER_ACTIVE_SESSIONS : MAX_CUSTOMER_ACTIVE_SESSIONS,
      ipAddress: ip ?? null,
    });
  }

  private async logIdentity(input: {
    userId?: string | null;
    action: string;
    outcome: "success" | "failure";
    identifier?: string | null;
    ip?: string | null;
    detail?: string;
  }): Promise<void> {
    await this.prisma.authIdentityLog
      .create({
        data: {
          userId: input.userId ?? null,
          action: input.action,
          outcome: input.outcome,
          identifier: input.identifier ? maskIdentifier(input.identifier) : null,
          ipAddress: input.ip ?? null,
          detail: input.detail ?? null,
        },
      })
      .catch(() => undefined);
  }

  async login(credential: string, ip?: string | null, password?: string, nonce?: string) {
    const payload = await this.verifyCredential(credential, Date.now(), nonce);
    const email = normalizeEmail(payload.email ?? "");
    const include = { sellerProfile: { select: { status: true } } } as const;

    let user = await this.prisma.user.findFirst({ where: { normalizedEmail: email }, include });
    let created = false;
    if (!user) {
      const name = typeof payload.name === "string" ? payload.name.trim().slice(0, 100) || null : null;
      try {
        user = await this.prisma.user.create({
          data: {
            name,
            email,
            normalizedEmail: email,
            googleSub: payload.sub,
            role: UserRole.CUSTOMER,
            isActive: true,
            emailVerifiedAt: new Date(),
          },
          include,
        });
        created = true;
      } catch (error) {
        // Two first sign-ins can race. The unique email constraint picks one
        // winner; the other request reuses that account instead of failing.
        if ((error as { code?: string }).code !== "P2002") throw error;
        user = await this.prisma.user.findFirst({ where: { normalizedEmail: email }, include });
        if (!user) throw error;
      }
      if (created) {
        await ensureCreatorProfile(this.prisma, { id: user.id, phone: user.phone, name: user.name, email: user.email }).catch(() => undefined);
      }
    }
    if (!created) {
      if (!user.isActive) {
        await this.logIdentity({ userId: user.id, action: "GOOGLE_ONE_TAP", outcome: "failure", identifier: email, ip, detail: "inactive" });
        throw new ForbiddenException("This account is not active. Contact ANAN support.");
      }
      // Admin and staff sessions are only created after the admin MFA flow.
      // One Tap must never mint a full admin session from a Google email.
      if (user.role === UserRole.ADMIN || user.role === UserRole.STAFF) {
        await this.logIdentity({ userId: user.id, action: "GOOGLE_ONE_TAP", outcome: "failure", identifier: email, ip, detail: "privileged-role" });
        throw new ForbiddenException("Use the ANAN admin sign-in page for this account.");
      }
      if (user.role === UserRole.SELLER && user.sellerProfile?.status !== "APPROVED") {
        await this.logIdentity({ userId: user.id, action: "GOOGLE_ONE_TAP", outcome: "failure", identifier: email, ip, detail: "seller-not-approved" });
        throw new ForbiddenException("Your seller account is still awaiting approval.");
      }
      if (!user.emailVerifiedAt) {
        const verifiedAt = new Date();
        await this.prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: verifiedAt } }).catch(() => undefined);
        user = { ...user, emailVerifiedAt: verifiedAt };
      }
      // Safe linking: when an existing account already has a password but no
      // Google subject, require the account password as proof of ownership
      // before linking Google. This prevents a stranger with a matching Google
      // email from taking over a password-protected account.
      if (user.passwordHash && !user.googleSub) {
        if (!password) {
          await this.logIdentity({ userId: user.id, action: "GOOGLE_ONE_TAP", outcome: "failure", identifier: email, ip, detail: "linking-required" });
          return {
            authenticated: false,
            linkingRequired: true,
            user: publicUser(user),
            message: "Enter your ANAN password to link this Google account.",
          };
        }
        if (!(await verifyPassword(password, user.passwordHash))) {
          await this.logIdentity({ userId: user.id, action: "GOOGLE_ONE_TAP", outcome: "failure", identifier: email, ip, detail: "linking-wrong-password" });
          throw new UnauthorizedException("The account password is incorrect.");
        }
      }

      // Record the Google subject so identity linking is stable and one Google
      // account can never be linked to two ANAN accounts. Only set it when the
      // account does not already have a different Google subject linked.
      if (!user.googleSub) {
        const wasPasswordAccount = Boolean(user.passwordHash);
        await this.prisma.user.update({ where: { id: user.id }, data: { googleSub: payload.sub } }).catch(() => undefined);
        user = { ...user!, googleSub: payload.sub ?? null };
        if (wasPasswordAccount) {
          await this.authEmails?.sendGoogleLinked(user!.id);
        }
      }
    }

    if (this.customerTotp) {
      const challenge = await this.customerTotp.createLoginChallenge(
        { id: user!.id, mfaEnabled: Boolean(user!.mfaEnabled), mfaSecret: user!.mfaSecret ?? null },
        true,
      );
      if (challenge) {
        await this.logIdentity({ userId: user!.id, action: "GOOGLE_ONE_TAP", outcome: "success", identifier: email, ip, detail: "mfa-pending" });
        return {
          authenticated: false,
          mfaRequired: true,
          mfaMethod: challenge.mfaMethod,
          mfaChallengeToken: challenge.mfaChallengeToken,
          mfaExpiresAt: challenge.mfaExpiresAt,
          user: publicUser(user!),
          message: challenge.message,
        };
      }
    }

    const session = await this.issueSession(user!.id, user!.role, ip);
    await this.logIdentity({
      userId: user!.id,
      action: "GOOGLE_ONE_TAP",
      outcome: "success",
      identifier: email,
      ip,
      detail: created ? "account-created" : "linked-existing-account",
    });
    auditAuth(this.logger, "google.one_tap", "success", { role: user!.role, userId: user!.id, created });
    if (!created) await this.authEmails?.sendLoginAlert(user!.id, { ip, method: "Google" });

    return {
      sessionToken: session.sessionToken,
      expiresAt: session.expiresAt,
      authenticated: true,
      user: publicUser(user!),
      requiresPhoneVerification: false,
      message: created ? "Your ANAN account is ready. You are signed in with Google." : "You are signed in with Google.",
    };
  }
}
