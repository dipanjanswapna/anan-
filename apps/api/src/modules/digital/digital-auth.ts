import { Injectable, Optional, UnauthorizedException } from "@nestjs/common";
import { createHash } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { AdminAccessService } from "../auth/admin-access.service";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";

/** Bearer-token lookup shared by the digital storefront and the admin console. */
@Injectable()
export class DigitalAuth {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly access?: AdminAccessService,
  ) {}

  private adminAccess(): AdminAccessService {
    return this.access ?? new AdminAccessService(this.prisma);
  }

  private async session(authorization?: string) {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("Sign in to continue.");
    const tokenHash = createHash("sha256").update(match[1]).digest("hex");
    const session = await this.prisma.customerSession.findFirst({
      where: { tokenHash, revokedAt: null, expiresAt: { gt: new Date() }, user: { isActive: true } },
      select: { id: true, userId: true, user: { select: { role: true, name: true, phone: true, email: true } } },
    });
    if (!session) throw new UnauthorizedException("Your session has expired. Please sign in again.");
    await this.prisma.customerSession.updateMany({ where: { id: session.id, revokedAt: null }, data: { lastUsedAt: new Date() } });
    return session;
  }

  async customer(authorization?: string) {
    const session = await this.session(authorization);
    return { userId: session.userId, sessionId: session.id, role: session.user.role, name: session.user.name, phone: session.user.phone, email: session.user.email };
  }

  async admin(authorization?: string) {
    const actor = await this.adminAccess().require(authorization, ADMIN_PERMISSIONS.DIGITAL_MANAGE);
    return { userId: actor.id, role: actor.role, sessionId: actor.sessionId };
  }

  optionalTokenPresent(authorization?: string): boolean {
    return Boolean(authorization && /^Bearer\s+\S+$/.test(authorization));
  }
}
