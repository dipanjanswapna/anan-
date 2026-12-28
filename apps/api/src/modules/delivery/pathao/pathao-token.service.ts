import { Injectable, Logger, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { PrismaService } from "../../../database/prisma.service";
import { decryptCredentials, encryptCredentials } from "../seller-courier-crypto";
import { PathaoHttp } from "./pathao-http";
import { ADMIN_PERMISSIONS } from "../../auth/admin-permissions";
import { lockAdminSessionForWrite, lockSellerSessionForWrite } from "../../customers/customer-session";
import {
  expiresInSeconds,
  pathaoBaseUrl,
  refreshTokenUsable,
  shouldReuseAccessToken,
  tokenHealth,
  type PathaoTokenHealth,
} from "./pathao-rules";

/**
 * Pathao token lifecycle for one account scope.
 *
 * What this guarantees:
 * - One stored token pair per scope (`CENTRAL:<accountId>` or
 *   `SELLER:<sellerCourierAccountId>`). A seller token is never used for a
 *   central booking, or the other way round.
 * - The access token is reused while it has more than 60 seconds left.
 * - A refresh happens under a row lock (`SELECT … FOR UPDATE`), because the
 *   Pathao refresh token works exactly once. Two workers cannot both spend it.
 * - A refresh failure is stored as the account's health state and reported as
 *   `PATHAO_REAUTH_REQUIRED`, so an Admin sees a real problem, not a retry loop.
 * - Tokens are stored AES-256-GCM encrypted and are never returned by a route.
 *
 * Known limit: the provider lock is held while the refresh call runs. A very
 * slow provider therefore holds one database transaction open until the 10 s
 * HTTP timeout ends. That is the price of never rotating the same refresh token
 * twice; it is recorded in the phase notes.
 */

export type TokenScope = {
  /** CENTRAL:<accountId> | SELLER:<sellerCourierAccountId> */
  accountKey: string;
  /** Set for a central account row; null for a seller scope. */
  accountId: string | null;
  environment: string;
  /** Encrypted credential blob used for the login fallback. */
  credentialsEncrypted: string;
};

/**
 * Actor session to re-check inside the token transaction. Admin routes pass
 * their PLATFORM_MANAGE session, seller booking passes the seller session;
 * tracking workers pass nothing (no user session exists there).
 */
export type TokenSessionGuard =
  | { kind: "admin"; sessionId: string }
  | { kind: "seller"; sessionId: string };

export type TokenState = {
  health: PathaoTokenHealth;
  expiresAt: string | null;
  refreshExpiresAt: string | null;
  lastRefreshedAt: string | null;
  failureReason: string | null;
};

type TokenRow = {
  accountKey: string;
  accessTokenEncrypted: string;
  refreshTokenEncrypted: string;
  expiresAt: Date | null;
  refreshExpiresAt: Date | null;
  lastRefreshedAt: Date | null;
  lastFailedAt: Date | null;
  failureReason: string | null;
  version: number;
};

export function centralScopeKey(accountId: string): string {
  return `CENTRAL:${accountId}`;
}

export function sellerScopeKey(sellerCourierAccountId: string): string {
  return `SELLER:${sellerCourierAccountId}`;
}

@Injectable()
export class PathaoTokenService {
  private readonly logger = new Logger(PathaoTokenService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly http: PathaoHttp,
  ) {}

  /** Health of the stored token. Reads only; never refreshes as a side effect. */
  async state(scope: TokenScope): Promise<TokenState> {
    const row = await this.prisma.pathaoToken.findUnique({ where: { accountKey: scope.accountKey } });
    return tokenState(row);
  }

  /**
   * A usable access token for this scope. Refreshes or signs in when needed.
   * Throws `PATHAO_REAUTH_REQUIRED` when the provider refuses the refresh and
   * `PATHAO_LOGIN_FAILED` when the stored credentials cannot sign in.
   */
  async accessToken(scope: TokenScope, guard?: TokenSessionGuard): Promise<{ token: string; health: PathaoTokenHealth }> {
    const baseUrl = pathaoBaseUrl(scope.environment);
    return this.prisma.$transaction(
      async (tx) => {
        // Re-check the actor session first, behind its lock: a session
        // revoked after the upfront check must not spend a refresh token or
        // sign in with the stored merchant credentials.
        if (guard?.kind === "admin") {
          await lockAdminSessionForWrite(tx, guard.sessionId, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
        } else if (guard?.kind === "seller") {
          await lockSellerSessionForWrite(tx, guard.sessionId);
        }
        // Claim the scope row before any network call. A second worker waits
        // here and then finds the rotated token instead of spending the same
        // single-use refresh token again.
        await tx.$queryRaw`SELECT "id" FROM "PathaoToken" WHERE "accountKey" = ${scope.accountKey} FOR UPDATE`;
        let row = (await tx.pathaoToken.findUnique({ where: { accountKey: scope.accountKey } })) as TokenRow | null;
        if (!row) {
          row = (await tx.pathaoToken.create({
            data: { accountKey: scope.accountKey, accountId: scope.accountId },
          })) as TokenRow;
        }

        const now = new Date();
        if (row.accessTokenEncrypted && shouldReuseAccessToken(row.expiresAt, now)) {
          return { token: decryptCredentials(row.accessTokenEncrypted).PATHAO_ACCESS_TOKEN ?? "", health: "VALID" as const };
        }

        if (row.refreshTokenEncrypted && refreshTokenUsable(row.refreshExpiresAt, now)) {
          const refreshToken = decryptCredentials(row.refreshTokenEncrypted).PATHAO_REFRESH_TOKEN ?? "";
          const result = await this.http.refreshToken(baseUrl, refreshToken);
          if (result.ok && result.data?.api_token) {
            const nextAccess = encryptCredentials({ PATHAO_ACCESS_TOKEN: result.data.api_token }).encrypted;
            const nextRefresh = encryptCredentials({
              PATHAO_REFRESH_TOKEN: String(result.data.refresh_token ?? ""),
            }).encrypted;
            const expiresAt = new Date(now.getTime() + expiresInSeconds(result.data.expires_in) * 1000);
            const refreshExpiresAt = result.data.refresh_token_expires_in
              ? new Date(now.getTime() + expiresInSeconds(result.data.refresh_token_expires_in) * 1000)
              : row.refreshExpiresAt;
            await tx.pathaoToken.update({
              where: { accountKey: scope.accountKey },
              data: {
                accessTokenEncrypted: nextAccess,
                refreshTokenEncrypted: nextRefresh,
                expiresAt,
                refreshExpiresAt,
                lastRefreshedAt: now,
                lastFailedAt: null,
                failureReason: null,
                version: { increment: 1 },
              },
            });
            return { token: result.data.api_token, health: "VALID" as const };
          }
          // The provider refused the rotation: the old refresh token is spent
          // or the account was re-created in the Pathao panel. Record it.
          await tx.pathaoToken.update({
            where: { accountKey: scope.accountKey },
            data: {
              lastFailedAt: now,
              failureReason: "Pathao refused the token refresh. Re-enter the merchant credentials.",
            },
          });
          throw new UnauthorizedException({
            code: "PATHAO_REAUTH_REQUIRED",
            message: "Pathao refused the token refresh. An Admin must re-enter the merchant credentials.",
          });
        }

        // No usable refresh token: sign in with the stored merchant credentials.
        const credentials = decryptCredentials(scope.credentialsEncrypted);
        if (!credentials.PATHAO_USERNAME || !credentials.PATHAO_PASSWORD) {
          await tx.pathaoToken.update({
            where: { accountKey: scope.accountKey },
            data: { lastFailedAt: now, failureReason: "No merchant credentials are saved for this account." },
          });
          throw new UnauthorizedException({
            code: "PATHAO_REAUTH_REQUIRED",
            message: "No Pathao merchant credentials are saved for this account.",
          });
        }
        const login = await this.http.issueToken(baseUrl, credentials);
        const token = login.data?.access_token ? String(login.data.access_token) : "";
        if (!login.ok || !token) {
          const message = (login.message ?? "Pathao did not return an access token.").slice(0, 300);
          this.logger.warn(`Pathao sign-in failed for ${scope.accountKey}: ${message}`);
          await tx.pathaoToken.update({
            where: { accountKey: scope.accountKey },
            data: { lastFailedAt: now, failureReason: message },
          });
          throw new ServiceUnavailableException({
            code: "PATHAO_LOGIN_FAILED",
            message: "Pathao did not accept the merchant credentials.",
          });
        }
        // A refresh token is stored only when the provider actually returned
        // one. No expiry or refresh token is guessed.
        const refreshToken = login.data?.refresh_token ? String(login.data.refresh_token) : "";
        const refreshExpiresAt = refreshToken && login.data?.refresh_token_expires_in
          ? new Date(now.getTime() + expiresInSeconds(login.data.refresh_token_expires_in) * 1000)
          : refreshToken
            ? row.refreshExpiresAt
            : null;
        await tx.pathaoToken.update({
          where: { accountKey: scope.accountKey },
          data: {
            accessTokenEncrypted: encryptCredentials({ PATHAO_ACCESS_TOKEN: token }).encrypted,
            ...(refreshToken
              ? {
                  refreshTokenEncrypted: encryptCredentials({ PATHAO_REFRESH_TOKEN: refreshToken }).encrypted,
                  refreshExpiresAt,
                }
              : {}),
            expiresAt: new Date(now.getTime() + expiresInSeconds(login.data?.expires_in) * 1000),
            lastRefreshedAt: now,
            lastFailedAt: null,
            failureReason: null,
            version: { increment: 1 },
          },
        });
        return { token, health: "VALID" as const };
      },
      { timeout: 20_000, maxWait: 10_000 },
    );
  }
}

/** Map a stored row to the health the Admin screen shows. */
export function tokenState(row: Partial<TokenRow> | null | undefined): TokenState {
  if (!row) {
    return { health: "MISSING", expiresAt: null, refreshExpiresAt: null, lastRefreshedAt: null, failureReason: null };
  }
  return {
    health: tokenHealth({
      hasAccessToken: Boolean(row.accessTokenEncrypted),
      expiresAt: row.expiresAt ?? null,
      refreshFailedAt: row.failureReason ? new Date(row.lastFailedAt ?? Date.now()) : null,
    }),
    expiresAt: row.expiresAt?.toISOString() ?? null,
    refreshExpiresAt: row.refreshExpiresAt?.toISOString() ?? null,
    lastRefreshedAt: row.lastRefreshedAt?.toISOString() ?? null,
    failureReason: row.failureReason ?? null,
  };
}
