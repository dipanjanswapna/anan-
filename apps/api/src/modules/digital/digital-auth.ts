import { ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import { createHash } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";

const DIGITAL_PERMISSION = "DIGITAL_MANAGE";

/** Bearer-token lookup shared by the digital storefront and the admin console. */
@Injectable()
export class DigitalAuth {
  constructor(private readonly prisma: PrismaService) {}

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
    return { userId: session.userId, role: session.user.role, name: session.user.name, phone: session.user.phone, email: session.user.email };
  }

  async admin(authorization?: string) {
    const session = await this.session(authorization);
    if (session.user.role !== "ADMIN") {
      if (session.user.role !== "STAFF") throw new ForbiddenException("Digital commerce is managed by ANAN staff.");
      const permission = await this.prisma.adminPermission.findUnique({
        where: { userId_permission: { userId: session.userId, permission: DIGITAL_PERMISSION } },
        select: { id: true },
      });
      if (!permission) throw new ForbiddenException("You do not have the DIGITAL_MANAGE permission.");
    }
    return { userId: session.userId, role: session.user.role };
  }

  optionalTokenPresent(authorization?: string): boolean {
    return Boolean(authorization && /^Bearer\s+\S+$/.test(authorization));
  }
}
