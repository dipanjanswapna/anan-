import { ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import { createHash } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";

const ADMIN_PERMISSIONS = ["SELLER_APPLICATIONS_REVIEW", "STORE_MANAGE"];

export type SellerContext = { id: string; userId: string; storeName: string; storeSlug: string };

@Injectable()
export class StoreAuth {
  constructor(private readonly prisma: PrismaService) {}

  private hash(token: string) {
    return createHash("sha256").update(token).digest("hex");
  }

  async seller(authorization?: string): Promise<SellerContext> {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("An approved seller session is required.");
    const tokenHash = this.hash(match[1]);
    const session = await this.prisma.customerSession.findFirst({
      where: {
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { role: "SELLER", isActive: true, sellerProfile: { is: { status: "APPROVED" } } },
      },
      select: {
        id: true,
        userId: true,
        user: { select: { sellerProfile: { select: { id: true, storeName: true, storeSlug: true } } } },
      },
    });
    const seller = session?.user.sellerProfile;
    if (!seller) throw new UnauthorizedException("An approved seller session is required.");
    await this.prisma.customerSession.updateMany({
      where: { id: session.id, revokedAt: null },
      data: { lastUsedAt: new Date() },
    });
    return { id: seller.id, userId: session.userId, storeName: seller.storeName, storeSlug: seller.storeSlug };
  }

  async admin(authorization?: string): Promise<{ userId: string; role: string }> {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("An administrator session is required.");
    const tokenHash = this.hash(match[1]);
    const session = await this.prisma.customerSession.findFirst({
      where: {
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { isActive: true, role: { in: ["ADMIN", "STAFF"] } },
      },
      select: { id: true, userId: true, user: { select: { role: true } } },
    });
    if (!session) throw new UnauthorizedException("An active administrator session is required.");
    if (session.user.role !== "ADMIN") {
      const permission = await this.prisma.adminPermission.findFirst({
        where: { userId: session.userId, permission: { in: ADMIN_PERMISSIONS } },
        select: { id: true },
      });
      if (!permission) throw new ForbiddenException("You do not have permission to manage stores.");
    }
    await this.prisma.customerSession.updateMany({
      where: { id: session.id, revokedAt: null },
      data: { lastUsedAt: new Date() },
    });
    return { userId: session.userId, role: session.user.role };
  }
}
