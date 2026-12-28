import { ConflictException, ForbiddenException, Injectable, NotFoundException, Optional, UnauthorizedException } from "@nestjs/common";
import { createHash } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { CreateProductReviewDto, ModerateReviewDto } from "../sellers/dto/product.dto";
import { AdminAccessService } from "../auth/admin-access.service";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { lockAdminSessionForWrite, lockSessionForWrite } from "../customers/customer-session";


function maskName(name: string | null): string {
  if (!name) return "ANAN customer";
  const parts = name.trim().split(/\s+/);
  const first = parts[0] ?? "";
  const last = parts.length > 1 ? parts[parts.length - 1] : "";
  return last ? `${first} ${last.charAt(0)}.` : first;
}

@Injectable()
export class ReviewsService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly access?: AdminAccessService,
  ) {}

  private adminAccess(): AdminAccessService {
    return this.access ?? new AdminAccessService(this.prisma);
  }

  /** Optional viewer: no token simply means "not eligible, sign in to review". */
  private async viewerId(authorization?: string): Promise<string | null> {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) return null;
    const tokenHash = createHash("sha256").update(match[1]).digest("hex");
    const session = await this.prisma.customerSession.findFirst({
      where: { tokenHash, revokedAt: null, expiresAt: { gt: new Date() }, user: { isActive: true } },
      select: { id: true, userId: true },
    });
    if (!session) return null;
    await this.prisma.customerSession.updateMany({ where: { id: session.id, revokedAt: null }, data: { lastUsedAt: new Date() } });
    return session.userId;
  }

  /** Viewer with its session id, for writes that re-check in-transaction. */
  private async viewerSession(authorization?: string): Promise<{ sessionId: string; userId: string } | null> {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) return null;
    const tokenHash = createHash("sha256").update(match[1]).digest("hex");
    const session = await this.prisma.customerSession.findFirst({
      where: { tokenHash, revokedAt: null, expiresAt: { gt: new Date() }, user: { isActive: true } },
      select: { id: true, userId: true },
    });
    if (!session) return null;
    await this.prisma.customerSession.updateMany({ where: { id: session.id, revokedAt: null }, data: { lastUsedAt: new Date() } });
    return { sessionId: session.id, userId: session.userId };
  }

  private async deliveredPurchase(userId: string, productId: string) {
    return this.prisma.orderItem.findFirst({
      where: {
        productId,
        order: { userId },
        sellerOrder: { status: "DELIVERED" },
      },
      orderBy: { createdAt: "desc" },
      select: { orderId: true, sellerOrderId: true, sellerOrder: { select: { updatedAt: true } } },
    });
  }

  private async summary(productId: string) {
    const [aggregate, buckets] = await Promise.all([
      this.prisma.productReview.aggregate({
        where: { productId, status: "PUBLISHED" },
        _avg: { rating: true },
        _count: { _all: true },
      }),
      this.prisma.productReview.groupBy({ by: ["rating"], where: { productId, status: "PUBLISHED" }, _count: { _all: true } }),
    ]);
    const distribution = [5, 4, 3, 2, 1].map((rating) => ({
      rating,
      count: buckets.find((bucket) => bucket.rating === rating)?._count._all ?? 0,
    }));
    return {
      average: aggregate._avg.rating ? Math.round(aggregate._avg.rating * 10) / 10 : 0,
      total: aggregate._count._all,
      distribution,
    };
  }

  private serialize(review: {
    id: string;
    rating: number;
    title: string | null;
    body: string | null;
    createdAt: Date;
    verifiedPurchaseAt: Date;
    user: { name: string | null };
    storeReply?: { body: string; createdAt: Date } | null;
  }) {
    return {
      id: review.id,
      rating: review.rating,
      title: review.title,
      body: review.body,
      createdAt: review.createdAt.toISOString(),
      verifiedPurchaseAt: review.verifiedPurchaseAt.toISOString(),
      author: maskName(review.user.name),
      verified: true,
      reply: review.storeReply
        ? { body: review.storeReply.body, createdAt: review.storeReply.createdAt.toISOString() }
        : null,
    };
  }

  async list(productId: string, take = 20, skip = 0, sort: "newest" | "highest" | "lowest" = "newest") {
    const product = await this.prisma.product.findFirst({ where: { id: productId, status: "APPROVED" }, select: { id: true } });
    if (!product) throw new NotFoundException("Product not found");
    const orderBy =
      sort === "highest" ? { rating: "desc" as const }
      : sort === "lowest" ? { rating: "asc" as const }
      : { createdAt: "desc" as const };
    const [reviews, total] = await Promise.all([
      this.prisma.productReview.findMany({
        where: { productId, status: "PUBLISHED" },
        orderBy,
        skip: Math.max(0, skip),
        take: Math.min(Math.max(take, 1), 50),
        select: {
          id: true, rating: true, title: true, body: true, createdAt: true, verifiedPurchaseAt: true,
          user: { select: { name: true } },
          storeReply: { select: { body: true, createdAt: true } },
        },
      }),
      this.prisma.productReview.count({ where: { productId, status: "PUBLISHED" } }),
    ]);
    return {
      summary: await this.summary(productId),
      total,
      skip: Math.max(0, skip),
      take: Math.min(Math.max(take, 1), 50),
      reviews: reviews.map((review) => this.serialize(review)),
    };
  }

  /** Drives the "write a review" panel: only delivered buyers may post, and only
   * once per product. Reviews are never faked, seeded or bought. */
  async eligibility(authorization: string | undefined, productId: string) {
    const userId = await this.viewerId(authorization);
    const summary = await this.summary(productId);
    if (!userId) {
      return { summary, eligible: false, reason: "SIGN_IN", review: null };
    }
    const existing = await this.prisma.productReview.findUnique({
      where: { productId_userId: { productId, userId } },
      select: { id: true, rating: true, title: true, body: true, status: true, createdAt: true },
    });
    const purchase = await this.deliveredPurchase(userId, productId);
    return {
      summary,
      eligible: Boolean(purchase) && !existing,
      reason: existing ? "ALREADY_REVIEWED" : purchase ? "ELIGIBLE" : "NOT_PURCHASED",
      review: existing,
    };
  }

  async create(authorization: string | undefined, productId: string, input: CreateProductReviewDto) {
    const viewer = await this.viewerSession(authorization);
    if (!viewer) throw new UnauthorizedException("Sign in with the account you ordered from to review this product.");
    const userId = viewer.userId;
    if (!input.rating || input.rating < 1 || input.rating > 5) throw new ConflictException("Choose a rating from 1 to 5 stars.");
    const product = await this.prisma.product.findFirst({ where: { id: productId, status: "APPROVED" }, select: { id: true } });
    if (!product) throw new NotFoundException("Product not found");
    const purchase = await this.deliveredPurchase(userId, productId);
    if (!purchase) throw new ForbiddenException("Only customers with a delivered order can review this product.");
    try {
      const review = await this.prisma.$transaction(async (tx) => {
        // KI-116: a session revoked after the upfront check must not post.
        // No role filter: the upfront viewer check accepts any active role
        // with a delivered purchase, and the guard must not narrow it.
        await lockSessionForWrite(tx, viewer.sessionId);
        return tx.productReview.create({
        data: {
          productId,
          userId,
          orderId: purchase.orderId,
          sellerOrderId: purchase.sellerOrderId,
          rating: input.rating,
          title: input.title?.trim().slice(0, 120) || null,
          body: input.body?.trim().slice(0, 2000) || null,
          verifiedPurchaseAt: purchase.sellerOrder.updatedAt,
        },
        select: { id: true, rating: true, title: true, body: true, createdAt: true, verifiedPurchaseAt: true, user: { select: { name: true } } },
        });
      });
      return { review: this.serialize(review), summary: await this.summary(productId), message: "Thanks — your verified review is live." };
    } catch (error) {
      if (error && typeof error === "object" && (error as { code?: string }).code === "P2002") {
        throw new ConflictException("You have already reviewed this product.");
      }
      throw error;
    }
  }

  private async adminContext(authorization?: string) {
    return this.adminAccess().require(authorization, ADMIN_PERMISSIONS.CATALOG_MANAGE);
  }

  async adminList(authorization: string | undefined, status: string | undefined) {
    await this.adminContext(authorization);
    const where = status === "HIDDEN" || status === "PUBLISHED" ? { status: status as "HIDDEN" | "PUBLISHED" } : {};
    const reviews = await this.prisma.productReview.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 60,
      select: {
        id: true, rating: true, title: true, body: true, status: true, createdAt: true, verifiedPurchaseAt: true, adminNote: true,
        user: { select: { name: true, phone: true } },
        product: { select: { id: true, nameEn: true, slug: true, productCode: true, seller: { select: { id: true, storeName: true, storeSlug: true } } } },
        storeReply: { select: { body: true, createdAt: true } },
      },
    });
    return {
      reviews: reviews.map((review) => ({
        ...review,
        createdAt: review.createdAt.toISOString(),
        verifiedPurchaseAt: review.verifiedPurchaseAt.toISOString(),
      })),
    };
  }

  async moderate(authorization: string | undefined, reviewId: string, input: ModerateReviewDto) {
    const actor = await this.adminContext(authorization);
    const actorUserId = actor.id;
    const review = await this.prisma.productReview.findUnique({ where: { id: reviewId }, select: { id: true, productId: true } });
    if (!review) throw new NotFoundException("Review not found");
    const updated = await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
      const saved = await tx.productReview.update({
        where: { id: reviewId },
        data: { status: input.action === "HIDE" ? "HIDDEN" : "PUBLISHED", adminNote: input.note?.trim().slice(0, 500) || null },
        select: { id: true, status: true },
      });
      await tx.adminAuditLog.create({
        data: {
          actorUserId,
          action: input.action === "HIDE" ? "PRODUCT_REVIEW_HIDE" : "PRODUCT_REVIEW_PUBLISH",
          targetType: "PRODUCT_REVIEW",
          targetId: reviewId,
          metadata: { productId: review.productId, note: input.note?.trim() ?? null },
        },
      });
      return saved;
    });
    return { review: updated, message: updated.status === "HIDDEN" ? "Review hidden from the product page." : "Review published again." };
  }
}
