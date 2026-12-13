import { ForbiddenException, Injectable, Logger, UnauthorizedException } from "@nestjs/common";
import { createHash } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { auditAuth } from "./auth-audit";
import {
  ADMIN_PERMISSIONS,
  hasAdminPermission,
  permissionAliases,
  type AdminActor,
  type AdminPermissionName,
} from "./admin-permissions";

export type AdminSession = AdminActor & { sessionId: string };

/**
 * The single admin-console guard. Every admin service resolves its actor
 * here instead of re-implementing the Bearer → session → permission lookup:
 *
 * - `anyAdmin`: an active ADMIN/STAFF session only (read-only surfaces where
 *   any console account may look).
 * - `require(permission)`: the session plus `hasAdminPermission` — super
 *   admins pass with no rows, everyone else needs a granted row (canonical
 *   name or a legacy alias, see admin-permissions.ts).
 * - `anyOf(permissions)`: any one of several permissions (e.g. CMS needs
 *   manage, review or publish).
 *
 * Both paths are fail-closed: a malformed header, an unknown/revoked/expired
 * session, a non-admin role or a missing permission row all refuse. The
 * session's `lastUsedAt` is touched on success, as the old per-service
 * checks did.
 */
@Injectable()
export class AdminAccessService {
  private readonly logger = new Logger(AdminAccessService.name);

  constructor(private readonly prisma: PrismaService) {}

  private token(authorization?: string): string {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("A valid session is required.");
    return createHash("sha256").update(match[1]).digest("hex");
  }

  /**
   * Resolve the session by token hash without a role filter. Used only to
   * distinguish "authenticated but not an admin" (403) from "no valid admin
   * session" (401): a signed-in customer or seller reaching an admin route
   * is refused, but the response keeps the HTTP semantics the storefront
   * relies on (401 = sign in, 403 = signed in but not permitted).
   */
  private async anySessionRole(authorization?: string): Promise<string | null> {
    const tokenHash = this.token(authorization);
    const session = await this.prisma.customerSession.findFirst({
      where: { tokenHash, revokedAt: null, expiresAt: { gt: new Date() }, user: { isActive: true } },
      select: { user: { select: { role: true } } },
    });
    return session?.user?.role ?? null;
  }

  /** Resolve an active admin/staff session, with no permission requirement. */
  async anyAdmin(authorization?: string): Promise<AdminSession> {
    const tokenHash = this.token(authorization);
    const session = await this.prisma.customerSession.findFirst({
      where: {
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { isActive: true, role: { in: ["ADMIN", "STAFF"] } },
      },
      select: {
        id: true,
        user: {
          select: {
            id: true,
            role: true,
            isSuperAdmin: true,
            adminPermissions: { select: { permission: true } },
          },
        },
      },
    });
    if (!session) {
      // A valid non-admin session keeps its identity semantics: 403, not 401.
      // Only a missing, revoked, expired or malformed one is 401.
      const role = await this.anySessionRole(authorization);
      if (role) throw new ForbiddenException("This action needs an admin session.");
      throw new UnauthorizedException("A valid session is required.");
    }
    await this.prisma.customerSession.updateMany({
      where: { id: session.id, revokedAt: null },
      data: { lastUsedAt: new Date() },
    });
    return {
      id: session.user.id,
      role: session.user.role,
      isSuperAdmin: session.user.isSuperAdmin,
      permissions: (session.user.adminPermissions ?? []).map((row) => row.permission),
      sessionId: session.id,
    };
  }

  /** Resolve the session and require every listed permission. */
  async require(authorization: string | undefined, ...permissions: AdminPermissionName[]): Promise<AdminSession> {
    const actor = await this.anyAdmin(authorization);
    for (const permission of permissions) {
      if (!hasAdminPermission(actor, permission)) {
        auditAuth(this.logger, "session.admin_permission", "denied", {
          userId: actor.id,
          permission,
          reason: "missing-permission",
        });
        throw new ForbiddenException(`This action needs the ${permission} permission.`);
      }
    }
    return actor;
  }

  /** Resolve the session and require at least one of the permissions. */
  async anyOf(authorization: string | undefined, ...permissions: AdminPermissionName[]): Promise<AdminSession> {
    const actor = await this.anyAdmin(authorization);
    if (!permissions.some((permission) => hasAdminPermission(actor, permission))) {
      auditAuth(this.logger, "session.admin_permission", "denied", {
        userId: actor.id,
        permission: permissions.join(","),
        reason: "missing-permission",
      });
      throw new ForbiddenException(`This action needs one of these permissions: ${permissions.join(", ")}.`);
    }
    return actor;
  }

  /** The ADMIN_PERMISSIONS constants plus legacy alias rows, for queries. */
  static permissionStrings(permission: AdminPermissionName): string[] {
    return permissionAliases(permission);
  }

  /** Convenience re-export so callers need one import for the constants. */
  static readonly PERMISSIONS = ADMIN_PERMISSIONS;
}
