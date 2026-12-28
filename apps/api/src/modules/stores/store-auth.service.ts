import { Injectable, Optional, UnauthorizedException } from "@nestjs/common";
import { createHash } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { AdminAccessService } from "../auth/admin-access.service";

export type SellerContext = { id: string; userId: string; sessionId: string; storeName: string; storeSlug: string };

@Injectable()
export class StoreAuth {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly access?: AdminAccessService,
  ) {}

  private adminAccess(): AdminAccessService {
    return this.access ?? new AdminAccessService(this.prisma);
  }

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
    return { id: seller.id, userId: session.userId, sessionId: session.id, storeName: seller.storeName, storeSlug: seller.storeSlug };
  }

  async admin(authorization?: string): Promise<{ userId: string; role: string; sessionId: string }> {
    const actor = await this.adminAccess().anyAdmin(authorization);
    return { userId: actor.id, role: actor.role, sessionId: actor.sessionId };
  }

}
