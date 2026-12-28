import { ConflictException, ForbiddenException, Injectable, NotFoundException, Optional, UnauthorizedException } from "@nestjs/common";
import { createHash } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { AdminCreateProductDto, AdminProductQueryDto, PRODUCT_STATUSES, ReviewProductDto, UpdateProductDto } from "./dto/product.dto";
import { AdminAccessService } from "../auth/admin-access.service";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { SellerProductsService } from "./seller-products.service";
import { lockAdminSessionForWrite } from "../customers/customer-session";

const REVIEW_PERMISSION = "PRODUCT_REVIEW";

@Injectable()
export class AdminProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sellerProducts: SellerProductsService,
    @Optional() private readonly access?: AdminAccessService,
  ) {}

private adminAccess(): AdminAccessService {
    return this.access ?? new AdminAccessService(this.prisma);
  }

  private async adminContext(authorization?: string) {
    const actor = await this.adminAccess().require(authorization, ADMIN_PERMISSIONS.CATALOG_MANAGE);
    return { userId: actor.id, sessionId: actor.sessionId };
  }

  /** In-transaction re-check: a session revoked (or CATALOG_MANAGE removed)
   * after the upfront check must not finish the write. */
  private async guardWrite(tx: Parameters<typeof lockAdminSessionForWrite>[0], sessionId: string) {
    await lockAdminSessionForWrite(tx, sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
  }

  private imageUrl(storageKey: string): string | null {
    const bucket = process.env.AWS_S3_BUCKET;
    const region = process.env.AWS_REGION;
    const base = (process.env.MEDIA_PUBLIC_BASE_URL || (bucket && region ? `https://${bucket}.s3.${region}.amazonaws.com` : "")).replace(/\/$/, "");
    if (base) return `${base}/${storageKey.split("/").map(encodeURIComponent).join("/")}`;
    return `/api/media/${storageKey.split("/").map(encodeURIComponent).join("/")}`;
  }

  async sellers(authorization: string | undefined) {
    await this.adminContext(authorization);
    const sellers = await this.prisma.sellerProfile.findMany({
      where: { status: "APPROVED" },
      orderBy: { storeName: "asc" },
      take: 200,
      select: { id: true, storeName: true, storeSlug: true, _count: { select: { products: true } } },
    });
    return { sellers };
  }

  async create(authorization: string | undefined, input: AdminCreateProductDto) {
    const actor = await this.adminContext(authorization);
    const { sellerId, publishNow, ...product } = input;
    return this.sellerProducts.createOnBehalfOf(sellerId, actor.userId, product, { role: "ADMIN", publishNow, sessionId: actor.sessionId });
  }

  async get(authorization: string | undefined, productId: string) {
    await this.adminContext(authorization);
    return this.sellerProducts.getOnBehalfOf(productId);
  }

  async reviewItems(authorization: string | undefined, productId: string) {
    await this.adminContext(authorization);
    return this.prisma.productReviewItem.findMany({
      where: { productId },
      orderBy: { createdAt: "asc" },
    });
  }

  async resolveReviewItem(authorization: string | undefined, productId: string, itemId: string) {
    const actor = await this.adminContext(authorization);
    return this.prisma.$transaction(async (tx) => {
      await this.guardWrite(tx, actor.sessionId);
      return tx.productReviewItem.update({
        where: { id: itemId },
        data: { resolvedAt: new Date() },
      });
    });
  }

  async assignReviewer(authorization: string | undefined, productId: string, input: any) {
    const actor = await this.adminContext(authorization);
    const product = await this.prisma.product.findUnique({ where: { id: productId }, select: { id: true, status: true } });
    if (!product) throw new NotFoundException("Product not found.");
    const reviewer = await this.prisma.user.findUnique({ where: { id: input.reviewerUserId }, select: { id: true, role: true } });
    if (!reviewer || (reviewer.role !== "ADMIN" && reviewer.role !== "STAFF")) {
      throw new ConflictException("Reviewer must be an Admin or Staff account.");
    }
    const dueInDays = input.dueInDays ?? 3;
    const dueAt = new Date(Date.now() + dueInDays * 24 * 60 * 60 * 1000);
    const updated = await this.prisma.$transaction(async (tx) => {
      await this.guardWrite(tx, actor.sessionId);
      const saved = await tx.product.update({
        where: { id: productId },
        data: {
          assignedReviewerId: input.reviewerUserId,
          assignedAt: new Date(),
          reviewPriority: input.priority ?? "NORMAL",
          reviewDueAt: dueAt,
        },
        select: { id: true, assignedReviewerId: true, assignedAt: true, reviewPriority: true, reviewDueAt: true },
      });
      await tx.adminAuditLog.create({
        data: { actorUserId: actor.userId, action: "PRODUCT_ASSIGN_REVIEWER", targetType: "PRODUCT", targetId: productId, metadata: { reviewerUserId: input.reviewerUserId, priority: input.priority ?? "NORMAL" } },
      });
      return saved;
    });
    return { ...updated, assignedAt: updated.assignedAt?.toISOString() ?? null, reviewDueAt: updated.reviewDueAt?.toISOString() ?? null };
  }

  async quality(authorization: string | undefined, productId: string) {
    await this.adminContext(authorization);
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      select: {
        id: true, nameEn: true, nameBn: true, brand: true, shortDescriptionEn: true, descriptionEn: true,
        tags: true, searchKeywords: true, pricePaisa: true, compareAtPricePaisa: true, stockOnHand: true,
        weightGrams: true, lengthMm: true, widthMm: true, heightMm: true, shippingClass: true,
        manufacturer: true, countryOfOrigin: true, warrantyDays: true, returnDays: true,
        seoTitle: true, seoDescription: true, attributes: true, videoUrl: true,
        category: { select: { id: true, nameEn: true } },
        images: { select: { id: true, isPrimary: true, altText: true, status: true, colorName: true } },
        variants: { select: { id: true, sku: true, barcode: true, colorName: true, size: true, stockOnHand: true, pricePaisa: true } },
        reviewItems: { where: { resolvedAt: null }, select: { id: true, section: true, field: true, issue: true } },
        _count: { select: { variants: true, images: true } },
      },
    });
    if (!product) throw new NotFoundException("Product not found.");

    const sections: { key: string; label: string; score: number; max: number; issues: string[] }[] = [];
    const issues: string[] = [];
    // Basic info
    {
      let s = 0, m = 6;
      const iss: string[] = [];
      if (product.nameEn) s++;
      if (product.nameBn) s++;
      if (product.brand) s++;
      if (product.descriptionEn && product.descriptionEn.length >= 20) s++; else iss.push("Description too short or missing");
      if (product.tags && product.tags.length > 0) s++;
      if (product.searchKeywords) s++;
      sections.push({ key: "basic", label: "Basic information", score: s, max: m, issues: iss });
      iss.forEach((i) => issues.push(`Basic: ${i}`));
    }
    // Category & attributes
    {
      let s = 0, m = 3;
      const iss: string[] = [];
      if (product.category) s++;
      const attrs = Array.isArray(product.attributes) ? (product.attributes as any[]) : [];
      if (attrs.length > 0) s++; else iss.push("No specification rows");
      // required category attributes not checked here (best-effort)
      s++; // category chain assumed valid
      sections.push({ key: "category", label: "Category & attributes", score: s, max: m, issues: iss });
      iss.forEach((i) => issues.push(`Category: ${i}`));
    }
    // Variants
    {
      let s = 0, m = 4;
      const iss: string[] = [];
      if (product.variants.length > 0) s++;
      const skus = product.variants.map((v) => v.sku);
      if (new Set(skus).size === skus.length) s++; else { iss.push("Duplicate SKU"); issues.push("Variants: Duplicate SKU"); }
      const combos = new Set(product.variants.map((v) => `${v.colorName}|${v.size}`));
      if (combos.size === product.variants.length) s++; else { iss.push("Duplicate variant combination"); issues.push("Variants: Duplicate combination"); }
      if (product.variants.every((v) => v.stockOnHand >= 0)) s++;
      sections.push({ key: "variants", label: "Variants", score: s, max: m, issues: iss });
      iss.forEach((i) => issues.push(`Variants: ${i}`));
    }
    // Media
    {
      let s = 0, m = 5;
      const iss: string[] = [];
      if (product.images.length > 0) s++;
      if (product.images.some((i) => i.isPrimary)) s++; else { iss.push("No default image"); issues.push("Media: No default image"); }
      if (product.images.every((i) => i.altText && i.altText.trim().length > 0)) s++; else { iss.push("Missing alt text"); issues.push("Media: Missing alt text"); }
      if (product.images.length >= 2) s++;
      if (product.videoUrl) s++;
      sections.push({ key: "media", label: "Media", score: s, max: m, issues: iss });
      iss.forEach((i) => issues.push(`Media: ${i}`));
    }
    // Pricing
    {
      let s = 0, m = 3;
      const iss: string[] = [];
      if (Number(product.pricePaisa) > 0) s++;
      if (product.compareAtPricePaisa === null || Number(product.compareAtPricePaisa) > Number(product.pricePaisa)) s++; else { iss.push("Compare-at price not higher"); issues.push("Pricing: Compare-at price not higher"); }
      if (product.variants.every((v) => v.pricePaisa === null || Number(v.pricePaisa) >= 0)) s++;
      sections.push({ key: "pricing", label: "Pricing", score: s, max: m, issues: iss });
      iss.forEach((i) => issues.push(`Pricing: ${i}`));
    }
    // Inventory
    {
      let s = 0, m = 2;
      const iss: string[] = [];
      if (product.stockOnHand >= 0) s++;
      if (product.variants.every((v) => v.stockOnHand >= 0)) s++;
      sections.push({ key: "inventory", label: "Inventory", score: s, max: m, issues: iss });
      iss.forEach((i) => issues.push(`Inventory: ${i}`));
    }
    // Shipping
    {
      let s = 0, m = 4;
      const iss: string[] = [];
      if (product.weightGrams) s++; else iss.push("Missing weight");
      if (product.lengthMm && product.widthMm && product.heightMm) s++; else iss.push("Missing dimensions");
      if (product.manufacturer || product.countryOfOrigin) s++;
      if (product.shippingClass) s++;
      sections.push({ key: "shipping", label: "Shipping & policies", score: s, max: m, issues: iss });
      iss.forEach((i) => issues.push(`Shipping: ${i}`));
    }
    // SEO
    {
      let s = 0, m = 3;
      const iss: string[] = [];
      if (product.seoTitle) s++;
      if (product.seoDescription) s++;
      if (product.seoTitle && product.seoTitle.length <= 70) s++;
      sections.push({ key: "seo", label: "SEO", score: s, max: m, issues: iss });
      iss.forEach((i) => issues.push(`SEO: ${i}`));
    }

    const total = sections.reduce((a, b) => a + b.score, 0);
    const max = sections.reduce((a, b) => a + b.max, 0);
    const score = max > 0 ? Math.round((total / max) * 100) : 0;

    // Risk flags (deterministic)
    const risks: { code: string; level: "low" | "medium" | "high"; message: string }[] = [];
    if (product.images.length === 0) risks.push({ code: "NO_IMAGE", level: "high", message: "No product image uploaded" });
    if (!product.images.some((i) => i.isPrimary)) risks.push({ code: "NO_DEFAULT_IMAGE", level: "high", message: "No default image set" });
    const skus = product.variants.map((v) => v.sku);
    if (new Set(skus).size !== skus.length) risks.push({ code: "DUP_SKU", level: "high", message: "Duplicate SKU detected" });
    const barcodes = product.variants.map((v) => v.barcode).filter(Boolean);
    if (new Set(barcodes).size !== barcodes.length) risks.push({ code: "DUP_BARCODE", level: "high", message: "Duplicate barcode detected" });
    if (product.compareAtPricePaisa && Number(product.compareAtPricePaisa) <= Number(product.pricePaisa)) risks.push({ code: "PRICE_ANOMALY", level: "medium", message: "Compare-at price not higher than selling price" });
    if (!product.descriptionEn || product.descriptionEn.length < 20) risks.push({ code: "THIN_DESCRIPTION", level: "medium", message: "Description too short" });
    if (product.variants.length === 0) risks.push({ code: "NO_VARIANTS", level: "low", message: "No variants defined" });
    if (product.reviewItems.length > 0) risks.push({ code: "OPEN_REVIEW_ITEMS", level: "medium", message: `${product.reviewItems.length} open review item(s)` });

    return {
      productId,
      score,
      total,
      max,
      sections,
      issues,
      risks,
      openReviewItems: product.reviewItems,
    };
  }

  async update(authorization: string | undefined, productId: string, input: UpdateProductDto) {
    const actor = await this.adminContext(authorization);
    return this.sellerProducts.updateOnBehalfOf(productId, actor.userId, input, actor.sessionId);
  }

  /** Duplicate-name check for the seller chosen in the Admin creator. */
  async duplicates(authorization: string | undefined, sellerId: string | undefined, name: string | undefined) {
    await this.adminContext(authorization);
    if (!sellerId || !/^[a-zA-Z0-9_-]{1,64}$/.test(sellerId)) return { duplicates: [] };
    return this.sellerProducts.findDuplicatesOnBehalfOf(sellerId, { name });
  }

  async list(authorization: string | undefined, query: AdminProductQueryDto) {
    await this.adminContext(authorization);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const status = query.status ?? "PENDING_APPROVAL";
    if (!PRODUCT_STATUSES.includes(status)) throw new ConflictException("Invalid product status filter.");
    const search = query.search?.trim();
    const where: any = {
      status,
      ...(query.sellerId ? { sellerId: query.sellerId } : {}),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.minPricePaisa !== undefined ? { pricePaisa: { gte: BigInt(query.minPricePaisa) } } : {}),
      ...(query.maxPricePaisa !== undefined ? { pricePaisa: { ...(query.minPricePaisa !== undefined ? { gte: BigInt(query.minPricePaisa) } : {}), lte: BigInt(query.maxPricePaisa) } } : {}),
      ...(search
        ? {
            OR: [
              { nameEn: { contains: search, mode: "insensitive" as const } },
              { nameBn: { contains: search, mode: "insensitive" as const } },
              { productCode: { contains: search } },
              { variants: { some: { sku: { contains: search } } } },
              { seller: { storeName: { contains: search, mode: "insensitive" as const } } },
            ],
          }
        : {}),
    };
    const orderBy =
      query.sortBy === "oldest"
        ? { createdAt: "asc" as const }
        : query.sortBy === "price_asc"
          ? { pricePaisa: "asc" as const }
          : query.sortBy === "price_desc"
            ? { pricePaisa: "desc" as const }
            : { updatedAt: "desc" as const };
    const [items, total, grouped] = await Promise.all([
      this.prisma.product.findMany({
        where,
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true, productCode: true, nameEn: true, nameBn: true, slug: true, status: true, pricePaisa: true,
          compareAtPricePaisa: true, stockOnHand: true, brand: true, productType: true, reviewNotes: true,
          reviewedAt: true, reviewedByUserId: true, createdByUserId: true,
          assignedReviewerId: true, assignedAt: true, reviewPriority: true, reviewDueAt: true,
          publishedAt: true, createdAt: true, updatedAt: true,
          seller: { select: { id: true, storeName: true, storeSlug: true } },
          category: { select: { id: true, nameEn: true, slug: true } },
          images: { orderBy: { sortOrder: "asc" }, select: { id: true, storageKey: true, altText: true, colorName: true, status: true, isPrimary: true } },
          reviewItems: { where: { resolvedAt: null }, select: { id: true, section: true, field: true, issue: true } },
          variants: {
            orderBy: { createdAt: "asc" },
            select: { id: true, sku: true, colorName: true, colorHex: true, size: true, stockOnHand: true, pricePaisa: true },
          },
          _count: { select: { variants: true, reviews: true } },
        },
      }),
      this.prisma.product.count({ where }),
      this.prisma.product.groupBy({ by: ["status"], _count: { _all: true } }),
    ]);
    const counts: Record<string, number> = Object.fromEntries(PRODUCT_STATUSES.map((value) => [value, 0]));
    for (const row of grouped) counts[row.status] = row._count._all;
    return {
      products: items.map((product) => ({
        ...product,
        pricePaisa: product.pricePaisa.toString(),
        compareAtPricePaisa: product.compareAtPricePaisa?.toString() ?? null,
        reviewedAt: product.reviewedAt?.toISOString() ?? null,
        assignedAt: product.assignedAt?.toISOString() ?? null,
        reviewDueAt: product.reviewDueAt?.toISOString() ?? null,
        publishedAt: product.publishedAt?.toISOString() ?? null,
        createdAt: product.createdAt.toISOString(),
        updatedAt: product.updatedAt.toISOString(),
        images: product.images.map((image) => ({ ...image, url: this.imageUrl(image.storageKey) })),
        variants: product.variants.map((variant) => ({ ...variant, pricePaisa: variant.pricePaisa?.toString() ?? null })),
      })),
      counts,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  async review(authorization: string | undefined, productId: string, input: ReviewProductDto) {
    const actor = await this.adminContext(authorization);
    const notes = typeof input.notes === "string" ? input.notes.trim() : "";
    if (notes.length > 1000) throw new ConflictException("Review notes must be 1,000 characters or fewer.");
    if ((input.action === "REJECT" || input.action === "REQUEST_CHANGES") && !notes) {
      throw new ConflictException(input.action === "REJECT" ? "A rejection reason is required." : "Describe the changes the seller must make.");
    }

    return this.prisma.$transaction(async (tx) => {
      await this.guardWrite(tx, actor.sessionId);
      const product = await tx.product.findUnique({
        where: { id: productId },
        select: {
          id: true,
          status: true,
          nameEn: true,
          createdByUserId: true,
          seller: { select: { id: true, userId: true } },
          images: { select: { isPrimary: true } },
          _count: { select: { images: true } },
        },
      });
      const previousStatus = product?.status;
      if (!product) throw new NotFoundException("Product not found.");
      // Self-approval prevention: the Admin who created a listing cannot approve it.
      if (input.action === "APPROVE" && product.createdByUserId && product.createdByUserId === actor.userId) {
        throw new ConflictException("You cannot approve a product you created. Ask another reviewer.");
      }
      const approvedImages = product._count.images;
      const hasDefaultImage = product.images.some((image) => image.isPrimary);
      const now = new Date();

      let status: "APPROVED" | "CHANGES_REQUESTED" | "REJECTED" | "SUSPENDED" | "PENDING_APPROVAL" | "ARCHIVED";
      let summary: string;
      let message: string;
      switch (input.action) {
        case "APPROVE": {
          if (product.status !== "PENDING_APPROVAL" && product.status !== "DRAFT") {
            throw new ConflictException("Only products awaiting approval or Admin drafts can be published.");
          }
          if (approvedImages < 1) throw new ConflictException("This product has no picture yet. Ask the seller to add one.");
          if (!hasDefaultImage) throw new ConflictException("This product has no default picture. Ask the seller to choose one.");
          status = "APPROVED";
          summary = "Approved and published to the catalogue.";
          message = "Product approved and published to the public catalogue.";
          break;
        }
        case "REQUEST_CHANGES": {
          if (product.status !== "PENDING_APPROVAL") throw new ConflictException("Only products awaiting approval can be sent back for changes.");
          status = "CHANGES_REQUESTED";
          summary = `Changes requested: ${notes}`;
          message = "Changes requested. The seller can edit and resubmit this listing.";
          break;
        }
        case "REJECT": {
          if (product.status !== "PENDING_APPROVAL") throw new ConflictException("Only products awaiting approval can be rejected.");
          status = "REJECTED";
          summary = `Rejected: ${notes}`;
          message = "Product rejected. The seller can edit and resubmit it.";
          break;
        }
        case "SUSPEND": {
          if (product.status !== "APPROVED") throw new ConflictException("Only live products can be suspended.");
          status = "SUSPENDED";
          summary = notes ? `Suspended: ${notes}` : "Suspended by Admin.";
          message = "Product suspended and removed from the public catalogue.";
          break;
        }
        case "ARCHIVE": {
          if (product.status !== "SUSPENDED") throw new ConflictException("Only suspended products can be archived.");
          status = "ARCHIVED";
          summary = notes ? `Archived: ${notes}` : "Archived by Admin.";
          message = "Product archived and removed from the catalogue.";
          break;
        }
        default: {
          if (product.status !== "SUSPENDED") throw new ConflictException("Only suspended products can be restored.");
          if (approvedImages < 1) throw new ConflictException("This product has no approved image. Leave it suspended and ask the seller to upload media.");
          if (!hasDefaultImage) throw new ConflictException("This product has no default picture. Leave it suspended and ask the seller to choose one.");
          status = "APPROVED";
          summary = notes ? `Suspension lifted: ${notes}` : "Suspension lifted by Admin.";
          message = "Suspension lifted. The product is live again.";
          break;
        }
      }

      const updated = await tx.product.update({
        where: { id: product.id },
        data: {
          status,
          reviewNotes: notes || null,
          reviewedAt: now,
          reviewedByUserId: actor.userId,
          ...(status === "APPROVED" ? { publishedAt: now } : { publishedAt: null }),
        },
        select: { id: true, status: true, productCode: true },
      });

      // Suspension record management.
      if (input.action === "SUSPEND") {
        await tx.productSuspension.create({
          data: {
            productId: product.id,
            reason: notes || "Suspended by Admin.",
            previousStatus: previousStatus ?? "APPROVED",
            suspendedByUserId: actor.userId,
            correctiveAction: null,
          },
        });
      }
      if (input.action === "RESTORE") {
        const latest = await tx.productSuspension.findFirst({
          where: { productId: product.id, reinstatedAt: null },
          orderBy: { suspendedAt: "desc" },
        });
        if (latest) {
          await tx.productSuspension.update({
            where: { id: latest.id },
            data: { reinstatedAt: now, reinstatedByUserId: actor.userId, reinstatementNote: notes || null },
          });
        }
      }

      // Notify the seller of the review outcome.
      if (product.seller?.id) {
        const titles: Record<string, string> = {
          APPROVE: "Product approved",
          REQUEST_CHANGES: "Changes requested for your product",
          REJECT: "Product rejected",
          SUSPEND: "Product suspended",
          RESTORE: "Product restored",
          ARCHIVE: "Product archived",
        };
        if (tx.sellerNotification?.create) {
          await tx.sellerNotification.create({
            data: {
              sellerProfileId: product.seller.id,
              type: `PRODUCT_REVIEW_${input.action}`,
              title: titles[input.action] ?? "Product review update",
              message: (notes || message || summary || "").slice(0, 500),
            },
          }).catch(() => undefined);
        }
      }

      // Field-level review feedback: create items for REQUEST_CHANGES, resolve all on approve.
      if (input.action === "REQUEST_CHANGES" && input.reviewItems?.length) {
        await tx.productReviewItem.createMany({
          data: input.reviewItems.map((item) => ({
            productId: product.id,
            section: item.section,
            field: item.field,
            issue: item.issue,
          })),
        });
      }
      if (input.action === "APPROVE") {
        await tx.productReviewItem.updateMany({
          where: { productId: product.id, resolvedAt: null },
          data: { resolvedAt: now },
        });
      }
      await tx.adminAuditLog.create({
        data: {
          actorUserId: actor.userId,
          action: `PRODUCT_${input.action}`,
          targetType: "PRODUCT",
          targetId: product.id,
          metadata: { productName: product.nameEn, notes: notes || null },
        },
      });
      await tx.productChangeLog.create({
        data: {
          productId: product.id,
          actorUserId: actor.userId,
          actorRole: "ADMIN",
          action: `ADMIN_${input.action}`,
          summary,
        },
      });
      await this.sellerProducts.recordVersion(tx, product.id, `ADMIN_${input.action}`, actor.userId, "ADMIN");
      return { product: updated, message };
    }, { isolationLevel: "Serializable" });
  }

  async suspensions(authorization: string | undefined, productId: string) {
    await this.adminContext(authorization);
    return this.prisma.productSuspension.findMany({
      where: { productId },
      orderBy: { suspendedAt: "desc" },
    });
  }

  async updateSuspension(authorization: string | undefined, productId: string, sid: string, input: any) {
    const actor = await this.adminContext(authorization);
    const data: any = {};
    if (typeof input?.sellerResponse === "string") data.sellerResponse = input.sellerResponse;
    if (typeof input?.correctiveAction === "string") data.correctiveAction = input.correctiveAction;
    if (typeof input?.evidence === "string") data.evidence = input.evidence;
    if (typeof input?.internalNotes === "string") data.internalNotes = input.internalNotes;
    if (typeof input?.reason === "string") data.reason = input.reason;
    return this.prisma.$transaction(async (tx) => {
      await this.guardWrite(tx, actor.sessionId);
      const updated = await tx.productSuspension.update({ where: { id: sid }, data });
      await tx.adminAuditLog.create({
        data: { actorUserId: actor.userId, action: "PRODUCT_SUSPENSION_UPDATED", targetType: "PRODUCT", targetId: productId, metadata: { suspensionId: sid } },
      });
      return updated;
    });
  }

  async getReviewSettings(authorization: string | undefined) {
    await this.adminContext(authorization);
    const row = await this.prisma.platformPolicy.findUnique({ where: { key: "product.review.settings" }, select: { value: true } }).catch(() => null);
    const value = (row?.value as any) || {};
    return {
      reviewRequired: value.reviewRequired !== false,
      autoPublish: value.autoPublish === true,
      selfApprovalPrevention: true,
      bulkApprovalEnabled: value.bulkApprovalEnabled !== false,
      defaultReviewerUserId: value.defaultReviewerUserId ?? null,
    };
  }

  async updateReviewSettings(authorization: string | undefined, input: any) {
    const actor = await this.adminContext(authorization);
    const current = await this.getReviewSettings(authorization);
    const next = {
      reviewRequired: input?.reviewRequired !== undefined ? !!input.reviewRequired : current.reviewRequired,
      autoPublish: input?.autoPublish !== undefined ? !!input.autoPublish : current.autoPublish,
      bulkApprovalEnabled: input?.bulkApprovalEnabled !== undefined ? !!input.bulkApprovalEnabled : current.bulkApprovalEnabled,
      defaultReviewerUserId: input?.defaultReviewerUserId !== undefined ? (input.defaultReviewerUserId || null) : current.defaultReviewerUserId,
    };
    await this.prisma.$transaction(async (tx) => {
      await this.guardWrite(tx, actor.sessionId);
      await tx.platformPolicy.upsert({
        where: { key: "product.review.settings" },
        create: { key: "product.review.settings", area: "PRODUCT_REVIEW", name: "Product review settings", value: next as any },
        update: { value: next as any },
      });
      await tx.adminAuditLog.create({
        data: { actorUserId: actor.userId, action: "PRODUCT_REVIEW_SETTINGS_UPDATED", targetType: "PLATFORM_POLICY", targetId: "product.review.settings", metadata: next as any },
      });
    });
    return { ...next, selfApprovalPrevention: true };
  }

  async getReviewAnalytics(authorization: string | undefined) {
    await this.adminContext(authorization);
    const [byStatus, openItems, assigned, reviewedProducts, versionGroups, pendingAssignments] = await Promise.all([
      this.prisma.product.groupBy({ by: ["status"], _count: { _all: true } }),
      this.prisma.productReviewItem.count({ where: { resolvedAt: null } }),
      this.prisma.product.count({ where: { assignedReviewerId: { not: null } } }),
      this.prisma.product.findMany({
        where: { reviewedAt: { not: null } },
        select: { reviewedByUserId: true, createdAt: true, reviewedAt: true },
        take: 5000,
      }),
      this.prisma.productVersion.groupBy({ by: ["productId"], _count: { _all: true } }),
      this.prisma.product.groupBy({ by: ["assignedReviewerId"], where: { assignedReviewerId: { not: null }, reviewedAt: null }, _count: { _all: true } }),
    ]);
    const counts: Record<string, number> = {};
    for (const row of byStatus) counts[row.status] = row._count._all;
    const total = Object.values(counts).reduce((a, b) => a + b, 0);

    // Average review time and per-reviewer performance.
    const reviewerMap = new Map<string, { count: number; totalMs: number }>();
    let totalMs = 0;
    let reviewedCount = 0;
    for (const p of reviewedProducts) {
      if (!p.reviewedAt) continue;
      const ms = p.reviewedAt.getTime() - p.createdAt.getTime();
      if (ms < 0) continue;
      totalMs += ms;
      reviewedCount++;
      const key = p.reviewedByUserId ?? "unassigned";
      const cur = reviewerMap.get(key) ?? { count: 0, totalMs: 0 };
      cur.count++;
      cur.totalMs += ms;
      reviewerMap.set(key, cur);
    }
    const avgReviewTimeHours = reviewedCount > 0 ? Math.round((totalMs / reviewedCount / 3600000) * 10) / 10 : null;
    const reviewerPerformance = Array.from(reviewerMap.entries())
      .map(([reviewerUserId, v]) => ({
        reviewerUserId,
        reviewedCount: v.count,
        avgReviewTimeHours: v.count > 0 ? Math.round((v.totalMs / v.count / 3600000) * 10) / 10 : null,
      }))
      .sort((a, b) => b.reviewedCount - a.reviewedCount);

    const approved = counts["APPROVED"] ?? 0;
    const rejected = counts["REJECTED"] ?? 0;
    const changes = counts["CHANGES_REQUESTED"] ?? 0;
    const reviewedTotal = approved + rejected + changes;
    const approvalRate = reviewedTotal > 0 ? Math.round((approved / reviewedTotal) * 100) : null;

    const resubmittedCount = versionGroups.filter((g) => g._count._all > 1).length;
    const resubmissionRate = total > 0 ? Math.round((resubmittedCount / total) * 100) : null;

    const workload = pendingAssignments.map((g) => ({
      reviewerUserId: g.assignedReviewerId,
      pendingCount: g._count._all,
    }));

    return {
      byStatus: counts,
      total,
      openReviewItems: openItems,
      assignedProducts: assigned,
      reviewedCount,
      avgReviewTimeHours,
      approvalRate,
      resubmissionRate,
      resubmittedCount,
      reviewerPerformance,
      workload,
    };
  }

  async versions(authorization: string | undefined, productId: string) {
    await this.adminContext(authorization);
    return this.sellerProducts.versionsOnBehalfOf(productId);
  }

  async restoreVersion(authorization: string | undefined, productId: string, versionNumber: number) {
    const actor = await this.adminContext(authorization);
    return this.sellerProducts.restoreVersionOnBehalfOf(productId, actor.userId, versionNumber, actor.sessionId);
  }
}
