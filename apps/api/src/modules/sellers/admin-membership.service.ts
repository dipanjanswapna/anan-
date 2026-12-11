import { BadRequestException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";

const RETENTION_PERMISSION = "CUSTOMER_RETENTION_VIEW";

@Injectable()
export class AdminMembershipService {
  constructor(private readonly prisma: PrismaService) {}

  private async authorize(authorization?: string): Promise<string> {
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
    return session.userId;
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

  /**
   * Audited manual points adjustment. Positive points are a goodwill credit,
   * negative points a correction. A deduction can never take the balance below
   * zero, and every move writes one ADMIN_ADJUSTMENT ledger row inside the same
   * serializable transaction as the audit entry.
   */
  async adjustPoints(
    authorization: string | undefined,
    userId: string,
    input: { points: number; reason: string },
  ) {
    const actorUserId = await this.authorize(authorization);
    if (!Number.isInteger(input.points) || input.points === 0) {
      throw new BadRequestException("Points must be a non-zero whole number.");
    }
    const reason = String(input.reason ?? "").trim();
    if (reason.length < 3 || reason.length > 200) {
      throw new BadRequestException("A reason between 3 and 200 characters is required.");
    }
    const points = input.points;

    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true, role: true } });
      if (!user) throw new NotFoundException("Customer not found.");
      if (user.role !== "CUSTOMER") throw new BadRequestException("Points can only be adjusted for customer accounts.");

      const account = await tx.loyaltyAccount.upsert({
        where: { userId },
        create: { userId, pointsBalance: 0, lifetimeSpendPaisa: 0n, tier: "BRONZE" },
        update: {},
        select: { id: true, pointsBalance: true },
      });

      if (points < 0) {
        const debited = await tx.loyaltyAccount.updateMany({
          where: { id: account.id, pointsBalance: { gte: -points } },
          data: { pointsBalance: { decrement: -points } },
        });
        if (debited.count !== 1) throw new BadRequestException("The member does not have enough points for this deduction.");
      } else {
        await tx.loyaltyAccount.update({ where: { id: account.id }, data: { pointsBalance: { increment: points } } });
      }

      await tx.loyaltyLedger.create({
        data: {
          accountId: account.id,
          userId,
          type: "ADMIN_ADJUSTMENT",
          points,
          amountPaisa: 0n,
          description: `Admin adjustment: ${reason}`,
        },
      });
      await tx.adminAuditLog.create({
        data: {
          actorUserId,
          action: "LOYALTY_POINTS_ADJUSTMENT",
          targetType: "USER",
          targetId: userId,
          metadata: { points, reason, pointsBalanceBefore: account.pointsBalance } as Prisma.InputJsonValue,
        },
      });
      const fresh = await tx.loyaltyAccount.findUnique({ where: { id: account.id }, select: { pointsBalance: true } });
      return { userId, adjustedPoints: points, pointsBalance: fresh?.pointsBalance ?? account.pointsBalance + points };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
}
