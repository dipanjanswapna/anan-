import { BadRequestException, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import { createHash } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";

const RETENTION_PERMISSION = "CUSTOMER_RETENTION_VIEW";

@Injectable()
export class AdminMembershipService {
  constructor(private readonly prisma: PrismaService) {}

  private async authorize(authorization?: string) {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("An administrator session is required.");
    const tokenHash = createHash("sha256").update(match[1]).digest("hex");
    const session = await this.prisma.customerSession.findFirst({
      where: { tokenHash, revokedAt: null, expiresAt: { gt: new Date() }, user: { isActive: true, role: { in: ["ADMIN", "STAFF"] } } },
      select: { id: true, userId: true, user: { select: { role: true } } },
    });
    if (!session) throw new UnauthorizedException("An active administrator session is required.");
    if (session.user.role !== "ADMIN") {
      const permission = await this.prisma.adminPermission.findUnique({
        where: { userId_permission: { userId: session.userId, permission: RETENTION_PERMISSION } },
        select: { id: true },
      });
      if (!permission) throw new ForbiddenException("Customer retention reporting permission is required.");
    }
    await this.prisma.customerSession.updateMany({ where: { id: session.id, revokedAt: null }, data: { lastUsedAt: new Date() } });
  }

  async segments(authorization: string | undefined, segmentValue = "ALL", daysValue = "30", pageValue = "1") {
    const segment = String(segmentValue).toUpperCase();
    await this.authorize(authorization);
    const days = Number(daysValue);
    const page = Number(pageValue);
    if (!Number.isInteger(days) || days < 7 || days > 365) throw new BadRequestException("Inactivity days must be between 7 and 365.");
    if (!Number.isInteger(page) || page < 1) throw new BadRequestException("Page must be a positive integer.");
    if (!["ALL", "AT_RISK", "DORMANT"].includes(segment)) throw new BadRequestException("Unknown retention segment.");
    const now = new Date();
    const atRiskCutoff = new Date(now.getTime() - days * 86_400_000);
    const dormantCutoff = new Date(now.getTime() - days * 2 * 86_400_000);
    const inactivityWhere = segment === "DORMANT"
      ? { updatedAt: { lt: dormantCutoff } }
      : segment === "AT_RISK"
        ? { updatedAt: { lt: atRiskCutoff, gte: dormantCutoff } }
        : {};
    const where = { ...(segment === "ALL" ? {} : inactivityWhere) };
    const limit = 25;
    const [accounts, total, tierGroups, atRiskCount, dormantCount] = await Promise.all([
      this.prisma.loyaltyAccount.findMany({
        where,
        orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true, tier: true, pointsBalance: true, lifetimeSpendPaisa: true, updatedAt: true,
          user: { select: { id: true, name: true, email: true, phone: true, isActive: true } },
        },
      }),
      this.prisma.loyaltyAccount.count({ where }),
      this.prisma.loyaltyAccount.groupBy({ by: ["tier"], _count: { _all: true } }),
      this.prisma.loyaltyAccount.count({ where: { updatedAt: { lt: atRiskCutoff, gte: dormantCutoff } } }),
      this.prisma.loyaltyAccount.count({ where: { updatedAt: { lt: dormantCutoff } } }),
    ]);
    return {
      segment,
      inactivityDays: days,
      summary: {
        totalMembers: tierGroups.reduce((sum, row) => sum + row._count._all, 0),
        atRiskMembers: atRiskCount,
        dormantMembers: dormantCount,
        tiers: Object.fromEntries(["BRONZE", "SILVER", "GOLD", "PLATINUM"].map((tier) => [tier, tierGroups.find((row) => row.tier === tier)?._count._all ?? 0])),
      },
      customers: accounts.map((account) => ({
        membershipId: account.id,
        customer: account.user,
        tier: account.tier,
        pointsBalance: account.pointsBalance,
        lifetimeSpendPaisa: account.lifetimeSpendPaisa.toString(),
        lastLoyaltyActivityAt: account.updatedAt.toISOString(),
        inactiveDays: Math.max(0, Math.floor((now.getTime() - account.updatedAt.getTime()) / 86_400_000)),
      })),
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
      notice: "This is a reporting-only segment. No customer messages or campaigns are sent.",
    };
  }
}
