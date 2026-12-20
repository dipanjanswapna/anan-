import { ConflictException, ForbiddenException, Injectable, NotFoundException, Optional, UnauthorizedException } from "@nestjs/common";
import { createHash } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { AdminCreateProductDto, AdminProductQueryDto, PRODUCT_STATUSES, ReviewProductDto, UpdateProductDto } from "./dto/product.dto";
import { AdminAccessService } from "../auth/admin-access.service";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { SellerProductsService } from "./seller-products.service";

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
    return { userId: actor.id };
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
    return this.sellerProducts.createOnBehalfOf(sellerId, actor.userId, product, { role: "ADMIN", publishNow });
  }

  async get(authorization: string | undefined, productId: string) {
    await this.adminContext(authorization);
    return this.sellerProducts.getOnBehalfOf(productId);
  }

  async update(authorization: string | undefined, productId: string, input: UpdateProductDto) {
    const actor = await this.adminContext(authorization);
    return this.sellerProducts.updateOnBehalfOf(productId, actor.userId, input);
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
    const where = {
      status,
      ...(search
        ? {
            OR: [
              { nameEn: { contains: search, mode: "insensitive" as const } },
              { nameBn: { contains: search, mode: "insensitive" as const } },
              { productCode: { contains: search } },
              { seller: { storeName: { contains: search, mode: "insensitive" as const } } },
            ],
          }
        : {}),
    };
    const [items, total, grouped] = await Promise.all([
      this.prisma.product.findMany({
        where,
        orderBy: { updatedAt: "asc" },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true, productCode: true, nameEn: true, nameBn: true, slug: true, status: true, pricePaisa: true,
          compareAtPricePaisa: true, stockOnHand: true, brand: true, productType: true, reviewNotes: true,
          reviewedAt: true, publishedAt: true, createdAt: true, updatedAt: true,
          seller: { select: { id: true, storeName: true, storeSlug: true } },
          category: { select: { id: true, nameEn: true, slug: true } },
          images: { orderBy: { sortOrder: "asc" }, select: { id: true, storageKey: true, altText: true, colorName: true, status: true, isPrimary: true } },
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
      const product = await tx.product.findUnique({
        where: { id: productId },
        select: {
          id: true,
          status: true,
          nameEn: true,
          seller: { select: { userId: true } },
          images: { select: { isPrimary: true } },
          _count: { select: { images: true } },
        },
      });
      if (!product) throw new NotFoundException("Product not found.");
      const approvedImages = product._count.images;
      const hasDefaultImage = product.images.some((image) => image.isPrimary);
      const now = new Date();

      let status: "APPROVED" | "CHANGES_REQUESTED" | "REJECTED" | "SUSPENDED" | "PENDING_APPROVAL";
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

  async versions(authorization: string | undefined, productId: string) {
    await this.adminContext(authorization);
    return this.sellerProducts.versionsOnBehalfOf(productId);
  }

  async restoreVersion(authorization: string | undefined, productId: string, versionNumber: number) {
    const actor = await this.adminContext(authorization);
    return this.sellerProducts.restoreVersionOnBehalfOf(productId, actor.userId, versionNumber);
  }
}
