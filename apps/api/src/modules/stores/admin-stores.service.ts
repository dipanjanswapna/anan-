import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";
import {
  AdminStoreCommissionDto,
  AdminStoreFeatureDto,
  AdminStoreQueryDto,
  AdminStoreStatusDto,
  AdminStoreVerificationDto,
} from "./dto/store.dto";
import { StoreAuth } from "./store-auth.service";
import { lockAdminSessionForWrite } from "../customers/customer-session";

const storeSelect = {
  id: true, storeName: true, storeSlug: true, status: true, tagline: true, description: true,
  logoUrl: true, bannerUrl: true, businessCategory: true, contactEmail: true, contactPhone: true,
  address: true, city: true, division: true, district: true, upazila: true, postalCode: true, divisionId: true, districtId: true, upazilaId: true, postcodeId: true, socialLinks: true, themeColor: true, productLayout: true,
  isPublished: true, featured: true, verifiedAt: true, commissionRateBps: true, verificationNotes: true,
  createdAt: true, updatedAt: true,
  user: { select: { id: true, name: true, email: true, phone: true, isActive: true } },
  _count: { select: { products: true, digitalProducts: true, followers: true, orders: true, collections: true } },
} satisfies Prisma.SellerProfileSelect;

@Injectable()
export class AdminStoresService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: StoreAuth,
  ) {}

  async list(authorization: string | undefined, query: AdminStoreQueryDto) {
    await this.auth.admin(authorization);
    const where: Prisma.SellerProfileWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.featured ? { featured: query.featured === "true" } : {}),
      ...(query.search
        ? {
            OR: [
              { storeName: { contains: query.search, mode: "insensitive" } },
              { storeSlug: { contains: query.search, mode: "insensitive" } },
              { businessCategory: { contains: query.search, mode: "insensitive" } },
              { city: { contains: query.search, mode: "insensitive" } },
              { user: { email: { contains: query.search, mode: "insensitive" } } },
              { user: { phone: { contains: query.search } } },
            ],
          }
        : {}),
      ...(query.verification === "verified" ? { verifiedAt: { not: null } } : {}),
      ...(query.verification === "pending" ? { verifications: { some: { status: "PENDING" } } } : {}),
      ...(query.verification === "rejected"
        ? { verifiedAt: null, verifications: { some: { status: "REJECTED" } } }
        : {}),
    };
    const [total, stores, statusCounts, pendingVerifications] = await Promise.all([
      this.prisma.sellerProfile.count({ where }),
      this.prisma.sellerProfile.findMany({
        where,
        orderBy: [{ featured: "desc" }, { createdAt: "desc" }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        select: {
          ...storeSelect,
          verifications: { orderBy: { submittedAt: "desc" }, take: 1, select: { id: true, status: true, submittedAt: true, businessName: true } },
        },
      }),
      this.prisma.sellerProfile.groupBy({ by: ["status"], _count: { _all: true } }),
      this.prisma.storeVerification.count({ where: { status: "PENDING" } }),
    ]);
    return {
      stores,
      pagination: { page: query.page, limit: query.limit, total, pages: Math.max(1, Math.ceil(total / query.limit)) },
      summary: {
        total: statusCounts.reduce((sum, row) => sum + row._count._all, 0),
        byStatus: Object.fromEntries(statusCounts.map((row) => [row.status, row._count._all])),
        pendingVerifications,
      },
    };
  }

  async detail(authorization: string | undefined, id: string) {
    await this.auth.admin(authorization);
    const store = await this.prisma.sellerProfile.findUnique({ where: { id }, select: storeSelect });
    if (!store) throw new NotFoundException("Store not found.");
    const [verification, history, policies, followers, orders, rating, collections, announcements] = await Promise.all([
      this.prisma.storeVerification.findFirst({ where: { sellerId: id }, orderBy: { submittedAt: "desc" } }),
      this.prisma.storeVerification.findMany({ where: { sellerId: id }, orderBy: { submittedAt: "desc" }, take: 10 }),
      this.prisma.storePolicy.findMany({ where: { sellerId: id }, orderBy: { type: "asc" } }),
      this.prisma.storeFollower.count({ where: { sellerId: id } }),
      this.prisma.sellerOrder.aggregate({ where: { sellerId: id, status: "DELIVERED" }, _sum: { subtotalPaisa: true }, _count: { _all: true } }),
      this.prisma.productReview.aggregate({ where: { product: { sellerId: id }, status: "PUBLISHED" }, _avg: { rating: true }, _count: { _all: true } }),
      this.prisma.storeCollection.count({ where: { sellerId: id } }),
      this.prisma.storeAnnouncement.count({ where: { sellerId: id } }),
    ]);
    return {
      store,
      verification,
      verificationHistory: history,
      policies,
      collections,
      announcements,
      followers,
      stats: {
        deliveredOrders: orders._count._all,
        deliveredRevenuePaisa: (orders._sum.subtotalPaisa ?? 0n).toString(),
        rating: { average: rating._avg.rating ? Math.round(rating._avg.rating * 10) / 10 : 0, count: rating._count._all },
      },
    };
  }

  async updateStatus(authorization: string | undefined, id: string, input: AdminStoreStatusDto) {
    const actor = await this.auth.admin(authorization);
    const store = await this.prisma.sellerProfile.findUnique({ where: { id }, select: { id: true } });
    if (!store) throw new NotFoundException("Store not found.");
    const hidden = ["SUSPENDED", "RESTRICTED", "CLOSED"].includes(input.status);
    const updated = await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId);
      const next = await tx.sellerProfile.update({
        where: { id },
        data: {
          status: input.status,
          ...(hidden ? { isPublished: false } : {}),
          ...(input.note?.trim() ? { verificationNotes: input.note.trim() } : {}),
        },
        select: { id: true, storeName: true, storeSlug: true, status: true, isPublished: true },
      });
      await tx.adminAuditLog.create({
        data: {
          actorUserId: actor.userId,
          action: `STORE_STATUS_${input.status}`,
          targetType: "SELLER_STORE",
          targetId: id,
          metadata: { note: input.note?.trim() || null },
        },
      });
      return next;
    });
    return { store: updated, message: `Store status changed to ${input.status}.` };
  }

  async decideVerification(authorization: string | undefined, id: string, input: AdminStoreVerificationDto) {
    const actor = await this.auth.admin(authorization);
    const latest = await this.prisma.storeVerification.findFirst({
      where: { sellerId: id, status: "PENDING" },
      orderBy: { submittedAt: "desc" },
    });
    if (!latest) throw new ConflictException("This store has no verification request waiting for review.");
    const note = input.note?.trim() || null;
    const result = await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId);
      const verification = await tx.storeVerification.update({
        where: { id: latest.id },
        data: {
          status: input.decision,
          decisionNote: note,
          reviewedAt: new Date(),
          reviewedByUserId: actor.userId,
        },
      });
      const store = await tx.sellerProfile.update({
        where: { id },
        data:
          input.decision === "APPROVED"
            ? { status: "APPROVED", verifiedAt: new Date(), verificationNotes: null }
            : { verifiedAt: null, verificationNotes: note || "Verification rejected." },
        select: { id: true, storeName: true, storeSlug: true, status: true, verifiedAt: true },
      });
      await tx.adminAuditLog.create({
        data: {
          actorUserId: actor.userId,
          action: input.decision === "APPROVED" ? "STORE_VERIFIED" : "STORE_VERIFICATION_REJECTED",
          targetType: "SELLER_STORE",
          targetId: id,
          metadata: { verificationId: latest.id, note },
        },
      });
      return { verification, store };
    });
    return {
      ...result,
      message: input.decision === "APPROVED" ? "Store verified. The badge is now public." : "Verification rejected with the seller-visible reason.",
    };
  }

  async setFeatured(authorization: string | undefined, id: string, input: AdminStoreFeatureDto) {
    const actor = await this.auth.admin(authorization);
    const store = await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId);
      const saved = await tx.sellerProfile.update({
        where: { id },
        data: { featured: input.featured },
        select: { id: true, storeName: true, storeSlug: true, featured: true },
      });
      await tx.adminAuditLog.create({
        data: {
          actorUserId: actor.userId,
          action: input.featured ? "STORE_FEATURED" : "STORE_UNFEATURED",
          targetType: "SELLER_STORE",
          targetId: id,
        },
      });
      return saved;
    });
    return { store, message: input.featured ? "Store featured." : "Store removed from featured." };
  }

  async setCommission(authorization: string | undefined, id: string, input: AdminStoreCommissionDto) {
    const actor = await this.auth.admin(authorization);
    const before = await this.prisma.sellerProfile.findUnique({
      where: { id },
      select: { commissionRateBps: true },
    });
    if (!before) throw new NotFoundException("Store not found.");
    const store = await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId);
      const saved = await tx.sellerProfile.update({
        where: { id },
        data: { commissionRateBps: input.commissionRateBps },
        select: { id: true, storeName: true, commissionRateBps: true },
      });
      await tx.storeCommissionChange.create({
      data: {
        scope: "STORE",
        sellerProfileId: id,
        storeName: saved.storeName,
        oldRateBps: before.commissionRateBps,
        newRateBps: input.commissionRateBps,
        reason: "Changed from store management",
        actorUserId: actor.userId,
      },
      });
      await tx.adminAuditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "STORE_COMMISSION_UPDATED",
          targetType: "SELLER_STORE",
          targetId: id,
          metadata: { commissionRateBps: input.commissionRateBps },
        },
      });
      return saved;
    });
    return {
      store,
      message: input.commissionRateBps > 0
        ? `Commission set to ${(input.commissionRateBps / 100).toFixed(2)}%.`
        : "0% saved. A zero store rate means this store follows the platform default commission, not free orders.",
    };
  }
}
