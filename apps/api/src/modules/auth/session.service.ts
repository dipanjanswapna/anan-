import { ForbiddenException, Injectable, Logger, NotFoundException, UnauthorizedException } from "@nestjs/common";
import type { Request } from "express";
import { createHash } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { auditAuth } from "./auth-audit";
import { ADMIN_PERMISSIONS, type AdminActor } from "./admin-permissions";
import { AdminAccessService } from "./admin-access.service";
import {
  lockAdminSessionForWrite,
  lockSessionKey,
  lockSessionsForRevoke,
  lockUserSessionsForWrite,
} from "../customers/customer-session";

type SessionMeta = { ip: string | null; userAgent: string | null };

/**
 * Request facts that make a session recognisable later. The chain is read from
 * `x-forwarded-for` first because the web app is the reverse proxy in front of
 * the API; values are length-capped so a hostile header cannot bloat a row.
 */
function metaFrom(request?: Request): SessionMeta {
  const forwarded = request?.headers["x-forwarded-for"];
  const rawIp = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const ip = (rawIp?.split(",")[0]?.trim() || request?.ip || "").slice(0, 64) || null;
  const rawAgent = request?.headers["user-agent"];
  const userAgent = (Array.isArray(rawAgent) ? rawAgent[0] : rawAgent)?.slice(0, 300) || null;
  return { ip, userAgent };
}

@Injectable()
export class SessionService {
  private readonly logger = new Logger(SessionService.name);

  constructor(private readonly prisma: PrismaService) {}

  private tokenFromHeader(authorization?: string): string {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) {
      auditAuth(this.logger, "session.read", "denied", { reason: "malformed-token" });
      throw new UnauthorizedException("A valid customer session is required.");
    }
    return match[1];
  }

  private hashToken(token: string): string {
    return createHash("sha256").update(token).digest("hex");
  }

  async current(authorization?: string, request?: Request) {
    const token = this.tokenFromHeader(authorization);
    const tokenHash = this.hashToken(token);
    const now = new Date();
    const session = await this.prisma.customerSession.findFirst({
      // An admin console session is a normal session row. Without ADMIN and
      // STAFF here, an admin could sign in and still be told the session had
      // expired on every page.
      where: {
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: now },
        user: { isActive: true, role: { in: ["CUSTOMER", "SELLER", "ADMIN", "STAFF"] } },
      },
      select: {
        id: true,
        expiresAt: true,
        userAgent: true,
        ipAddress: true,
        user: {
          select: {
            id: true,
            phone: true,
            email: true,
            name: true,
            role: true,
            isSuperAdmin: true,
            emailVerifiedAt: true,
            phoneVerifiedAt: true,
            createdAt: true,
            sellerProfile: { select: { status: true } },
          },
        },
      },
    });
    if (!session || (session.user.role === "SELLER" && session.user.sellerProfile?.status !== "APPROVED")) {
      auditAuth(this.logger, "session.read", "denied", { reason: "unknown-expired-or-ineligible" });
      throw new UnauthorizedException("Your session has expired. Please sign in again.");
    }
    const meta = metaFrom(request);
    await this.prisma.customerSession.updateMany({
      where: { id: session.id, revokedAt: null, expiresAt: { gt: now } },
      data: {
        lastUsedAt: now,
        // First contact wins for the "created from" facts, so a later request
        // cannot rewrite where the session started.
        ...(meta.ip && !session.ipAddress ? { ipAddress: meta.ip } : {}),
        ...(meta.userAgent && !session.userAgent ? { userAgent: meta.userAgent } : {}),
        ...(meta.ip ? { lastUsedIp: meta.ip } : {}),
      },
    });
    return {
      authenticated: true,
      user: {
        id: session.user.id,
        phone: session.user.phone,
        email: session.user.email,
        name: session.user.name,
        role: session.user.role,
        isSuperAdmin: session.user.isSuperAdmin,
        emailVerified: Boolean(session.user.emailVerifiedAt),
        emailVerifiedAt: session.user.emailVerifiedAt,
        phoneVerified: Boolean(session.user.phoneVerifiedAt),
        phoneVerifiedAt: session.user.phoneVerifiedAt,
        createdAt: session.user.createdAt,
      },
      session: { expiresAt: session.expiresAt },
    };
  }

  async revoke(authorization?: string) {
    const token = this.tokenFromHeader(authorization);
    const tokenHash = this.hashToken(token);
    const now = new Date();
    // One transaction behind the per-session lock: a write that passed its
    // earlier session check either finishes before this revoke or sees the
    // revoked row and stops.
    const result = await this.prisma.$transaction(async (tx) => {
      const found = await tx.customerSession.findFirst({ where: { tokenHash }, select: { id: true } });
      if (found) await lockSessionKey(tx, found.id);
      return tx.customerSession.updateMany({
        where: { tokenHash, revokedAt: null },
        data: { revokedAt: now },
      });
    });
    auditAuth(this.logger, "session.revoke", result.count === 1 ? "success" : "failure", {
      reason: result.count === 1 ? "revoked" : "no-active-session",
    });
    return { authenticated: false, revoked: result.count === 1, message: "You have been signed out." };
  }

  /** Sessions that belong to the signed-in account, newest activity first. */
  async list(authorization?: string, request?: Request) {
    const token = this.tokenFromHeader(authorization);
    const tokenHash = this.hashToken(token);
    const now = new Date();
    const session = await this.prisma.customerSession.findFirst({
      where: { tokenHash, revokedAt: null, expiresAt: { gt: now }, user: { isActive: true } },
      select: { id: true, userId: true },
    });
    if (!session) throw new UnauthorizedException("Your session has expired. Please sign in again.");

    const meta = metaFrom(request);
    await this.prisma.customerSession.updateMany({
      where: { id: session.id, revokedAt: null },
      data: { lastUsedAt: now, ...(meta.ip ? { lastUsedIp: meta.ip } : {}) },
    });

    const sessions = await this.prisma.customerSession.findMany({
      where: { userId: session.userId, revokedAt: null, expiresAt: { gt: now } },
      orderBy: { lastUsedAt: "desc" },
      take: 25,
      select: { id: true, userAgent: true, ipAddress: true, lastUsedIp: true, lastUsedAt: true, createdAt: true, expiresAt: true },
    });
    return {
      sessions: sessions.map((item) => ({
        id: item.id,
        current: item.id === session.id,
        device: item.userAgent,
        firstIp: item.ipAddress,
        lastIp: item.lastUsedIp,
        createdAt: item.createdAt.toISOString(),
        lastUsedAt: item.lastUsedAt.toISOString(),
        expiresAt: item.expiresAt.toISOString(),
      })),
    };
  }

  /** Sign out one of the account's own sessions, for example a lost phone. */
  async revokeOne(authorization: string | undefined, sessionId: string) {
    const token = this.tokenFromHeader(authorization);
    const tokenHash = this.hashToken(token);
    const own = await this.prisma.customerSession.findFirst({
      where: { tokenHash, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, userId: true },
    });
    if (!own) throw new UnauthorizedException("Your session has expired. Please sign in again.");
    const result = await this.prisma.$transaction(async (tx) => {
      // Sorted locks (own + target), then re-check the caller's session is
      // still live before ending the other device.
      await lockSessionsForRevoke(tx, [own.id, sessionId]);
      const live = await tx.customerSession.findFirst({
        where: { id: own.id, revokedAt: null, expiresAt: { gt: new Date() } },
        select: { id: true },
      });
      if (!live) throw new UnauthorizedException("Your session has expired. Please sign in again.");
      return tx.customerSession.updateMany({
        where: { id: sessionId, userId: own.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });
    if (!result.count) throw new NotFoundException("That session is not active on this account.");
    auditAuth(this.logger, "session.revoke_one", "success", { sessionId });
    return { revoked: true, message: "That device has been signed out." };
  }

  async revokeOtherSessions(authorization: string | undefined) {
    const token = this.tokenFromHeader(authorization);
    const tokenHash = this.hashToken(token);
    const own = await this.prisma.customerSession.findFirst({
      where: { tokenHash, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, userId: true },
    });
    if (!own) throw new UnauthorizedException("Your session has expired. Please sign in again.");
    const count = await this.prisma.$transaction(async (tx) => {
      await lockUserSessionsForWrite(tx, own.id, own.userId);
      const result = await tx.customerSession.updateMany({
        where: { userId: own.userId, id: { not: own.id }, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return result.count;
    });
    auditAuth(this.logger, "session.revoke_others", "success", { count });
    return { revoked: count, message: `${count} other session(s) signed out.` };
  }

  /**
   * Resolve the signed-in admin/staff actor and require one permission.
   * ADMIN and super-admin accounts pass with no rows; STAFF needs the
   * explicit `AdminPermission` row (see admin-permissions.ts, and
   * AdminAccessService for the guard every admin service now uses).
   */
  private adminAccess(): AdminAccessService {
    return new AdminAccessService(this.prisma);
  }

  async requireAdminPermission(authorization: string | undefined, permission: (typeof ADMIN_PERMISSIONS)[keyof typeof ADMIN_PERMISSIONS]): Promise<AdminActor & { sessionId: string }> {
    const actor = await this.adminAccess().require(authorization, permission);
    return actor;
  }

  private async adminContext(authorization?: string) {
    const actor = await this.requireAdminPermission(authorization, ADMIN_PERMISSIONS.SESSIONS_MANAGE);
    return { id: actor.sessionId, userId: actor.id };
  }

  /** Admin console: every active session across all accounts. */
  async adminList(authorization?: string, request?: Request) {
    await this.adminContext(authorization);
    const now = new Date();
    const meta = metaFrom(request);
    const sessions = await this.prisma.customerSession.findMany({
      where: { revokedAt: null, expiresAt: { gt: now }, user: { isActive: true } },
      orderBy: { lastUsedAt: "desc" },
      take: 100,
      select: {
        id: true,
        userAgent: true,
        ipAddress: true,
        lastUsedIp: true,
        createdAt: true,
        lastUsedAt: true,
        expiresAt: true,
        user: { select: { id: true, name: true, email: true, phone: true, role: true } },
      },
    });
    void meta;
    return {
      sessions: sessions.map((item) => ({
        id: item.id,
        user: item.user,
        device: item.userAgent,
        firstIp: item.ipAddress,
        lastIp: item.lastUsedIp,
        createdAt: item.createdAt.toISOString(),
        lastUsedAt: item.lastUsedAt.toISOString(),
        expiresAt: item.expiresAt.toISOString(),
      })),
    };
  }

  /** Admin console: sign out one session after a lost-device or abuse report. */
  async adminRevoke(authorization: string | undefined, sessionId: string) {
    const admin = await this.adminContext(authorization);
    if (sessionId === admin.id) throw new ForbiddenException("Sign out your own session from the account menu.");
    const result = await this.prisma.$transaction(async (tx) => {
      await lockSessionsForRevoke(tx, [admin.id, sessionId]);
      await lockAdminSessionForWrite(tx, admin.id, ADMIN_PERMISSIONS.SESSIONS_MANAGE);
      const revoked = await tx.customerSession.updateMany({
        where: { id: sessionId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (revoked.count) {
        await tx.adminAuditLog.create({
          data: { actorUserId: admin.userId, action: "SESSION_REVOKE", targetType: "CUSTOMER_SESSION", targetId: sessionId },
        });
      }
      return revoked;
    });
    if (!result.count) throw new NotFoundException("That session is not active.");
    auditAuth(this.logger, "session.admin_revoke", "success", { sessionId, adminUserId: admin.userId });
    return { revoked: true, message: "Session signed out." };
  }
}
