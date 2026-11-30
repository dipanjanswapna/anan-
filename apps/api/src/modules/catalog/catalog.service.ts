import { Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { publicMediaUrl } from "../sellers/media-url";
import { CatalogQueryDto } from "./dto/catalog-query.dto";

@Injectable()
export class CatalogService {
  constructor(private readonly prisma: PrismaService) {}

  private imageUrl(storageKey: string) {
    return publicMediaUrl(storageKey);
  }

  /**
   * Full active catalogue tree, flattened in depth-first display order.
   *
   * Each row carries `parentId` and a 1-based `level` so clients can render a
   * menu, an indented filter list or a breadcrumb without another round trip.
   * `productCount` includes descendants (a mother category is never "0 items"
   * just because its leaves hold the stock); `ownProductCount` is the exact
   * number of approved products attached to that node.
   */
  async getCategories() {
    const [categories, counts] = await Promise.all([
      this.prisma.category.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }],
        select: { id: true, nameEn: true, nameBn: true, slug: true, parentId: true, sortOrder: true },
      }),
      this.prisma.product.groupBy({
        by: ["categoryId"],
        where: {
          status: "APPROVED",
          seller: { status: "APPROVED" },
          category: { isActive: true },
        },
        _count: { _all: true },
      }),
    ]);

    const ownCount = new Map(counts.map((item) => [item.categoryId, item._count._all]));
    const childrenOf = new Map<string | null, typeof categories>();
    for (const category of categories) {
      const bucket = childrenOf.get(category.parentId) ?? [];
      bucket.push(category);
      childrenOf.set(category.parentId, bucket);
    }

    const totals = new Map<string, number>();
    const aggregate = (id: string): number => {
      const cached = totals.get(id);
      if (cached !== undefined) return cached;
      let total = ownCount.get(id) ?? 0;
      for (const child of childrenOf.get(id) ?? []) total += aggregate(child.id);
      totals.set(id, total);
      return total;
    };

    type CategoryRow = { id: string; nameEn: string; nameBn: string | null; slug: string; parentId: string | null; sortOrder: number };
    const ordered: (CategoryRow & { level: number })[] = [];
    const walk = (parentId: string | null, level: number) => {
      for (const category of childrenOf.get(parentId) ?? []) {
        ordered.push({ ...category, level });
        walk(category.id, level + 1);
      }
    };
    walk(null, 1);

    // Orphaned rows (parent deactivated) still appear so nothing silently vanishes.
    const seen = new Set(ordered.map((category) => category.id));
    for (const category of categories) {
      if (!seen.has(category.id)) ordered.push({ ...category, level: 1 });
    }

    return ordered.map((category) => ({
      ...category,
      productCount: aggregate(category.id),
      ownProductCount: ownCount.get(category.id) ?? 0,
    }));
  }

  /** Resolves a category slug to itself plus every active descendant. */
  private async categoryIdsForSlug(slug: string): Promise<string[]> {
    const categories = await this.prisma.category.findMany({
      where: { isActive: true },
      select: { id: true, slug: true, parentId: true },
    });
    const root = categories.find((category) => category.slug === slug);
    if (!root) return [];
    const ids = [root.id];
    let frontier = [root.id];
    while (frontier.length) {
      const next = categories
        .filter((category) => category.parentId !== null && frontier.includes(category.parentId))
        .map((category) => category.id);
      ids.push(...next);
      frontier = next;
    }
    return ids;
  }

  async getStores() {
    const sellers = await this.prisma.sellerProfile.findMany({
      where: { status: "APPROVED", products: { some: { status: "APPROVED" } } },
      orderBy: { createdAt: "asc" },
      take: 48,
      select: {
        storeName: true,
        storeSlug: true,
        createdAt: true,
        _count: { select: { products: { where: { status: "APPROVED" } } } },
      },
    });
    return {
      stores: sellers.map((seller) => ({
        storeName: seller.storeName,
        storeSlug: seller.storeSlug,
        joinedAt: seller.createdAt.toISOString(),
        productCount: seller._count.products,
      })),
    };
  }

  async getProductBySlug(slug: string) {
    const product = await this.prisma.product.findFirst({
      where: {
        slug,
        status: "APPROVED",
        visibility: "PUBLIC",
        seller: { status: "APPROVED" },
        category: { isActive: true },
      },
      select: {
        id: true,
        productCode: true,
        nameEn: true,
        nameBn: true,
        slug: true,
        brand: true,
        shortDescriptionEn: true,
        shortDescriptionBn: true,
        descriptionEn: true,
        descriptionBn: true,
        tags: true,
        productType: true,
        pricePaisa: true,
        compareAtPricePaisa: true,
        stockOnHand: true,
        lowStockAlert: true,
        attributes: true,
        sizeChart: true,
        returnDays: true,
        returnEligible: true,
        warrantyDays: true,
        manufacturer: true,
        countryOfOrigin: true,
        weightGrams: true,
        createdAt: true,
        category: { select: { nameEn: true, nameBn: true, slug: true } },
        seller: { select: { id: true, storeName: true, storeSlug: true } },
        images: { where: { status: "APPROVED" }, orderBy: { sortOrder: "asc" }, select: { storageKey: true, altText: true, isPrimary: true, colorName: true } },
        // Colour × size identity: SKU and barcode are what the customer can
        // verify against the tag on the delivered product.
        variants: {
          orderBy: [{ sortOrder: "asc" }, { size: "asc" }],
          select: { id: true, colorName: true, colorHex: true, size: true, sku: true, barcode: true, stockOnHand: true },
        },
        socialPosts: {
          where: { post: { status: "PUBLISHED", creator: { user: { isActive: true } } } },
          orderBy: { createdAt: "desc" }, take: 6,
          select: { post: { select: { id: true, mediaType: true, mediaUrl: true, caption: true, createdAt: true,
            creator: { select: { handle: true, displayName: true, avatarUrl: true } } } } },
        },
      },
    });
    if (!product) throw new NotFoundException("Product not found");
    const { socialPosts, ...productData } = product;
    const [rating, reviews, distributionRows] = await Promise.all([
      this.prisma.productReview.aggregate({
        where: { productId: product.id, status: "PUBLISHED" },
        _avg: { rating: true },
        _count: { _all: true },
      }),
      this.prisma.productReview.findMany({
        where: { productId: product.id, status: "PUBLISHED" },
        orderBy: { createdAt: "desc" },
        take: 20,
        select: { id: true, rating: true, title: true, body: true, createdAt: true, verifiedPurchaseAt: true, user: { select: { name: true } } },
      }),
      this.prisma.productReview.groupBy({
        by: ["rating"],
        where: { productId: product.id, status: "PUBLISHED" },
        _count: { _all: true },
      }),
    ]);
    return {
      ...productData,
      pricePaisa: product.pricePaisa.toString(),
      compareAtPricePaisa: product.compareAtPricePaisa?.toString() ?? null,
      images: product.images.map((image) => ({ ...image, url: this.imageUrl(image.storageKey) })),
      creatorPosts: socialPosts.map((entry) => entry.post),
      rating: {
        average: rating._avg.rating ? Math.round(rating._avg.rating * 10) / 10 : 0,
        total: rating._count._all,
        distribution: [5, 4, 3, 2, 1].map((stars) => ({
          rating: stars,
          count: distributionRows.find((row) => row.rating === stars)?._count._all ?? 0,
        })),
      },
      reviews: reviews.map((review) => ({
        id: review.id,
        rating: review.rating,
        title: review.title,
        body: review.body,
        createdAt: review.createdAt.toISOString(),
        verifiedPurchaseAt: review.verifiedPurchaseAt.toISOString(),
        author: review.user.name ?? "ANAN customer",
        verified: true,
      })),
    };
  }

  async getStorefront(storeSlug: string, query: CatalogQueryDto) {
    const seller = await this.prisma.sellerProfile.findFirst({
      where: { storeSlug, status: "APPROVED" },
      select: {
        storeName: true,
        storeSlug: true,
        createdAt: true,
        products: {
          where: { status: "APPROVED", visibility: "PUBLIC", category: { isActive: true } },
          orderBy: { createdAt: "desc" },
          skip: ((query.page ?? 1) - 1) * (query.limit ?? 12),
          take: query.limit ?? 12,
          select: {
            id: true, nameEn: true, nameBn: true, slug: true,
            pricePaisa: true, compareAtPricePaisa: true, stockOnHand: true,
            category: { select: { nameEn: true, slug: true } },
            images: { where: { status: "APPROVED" }, orderBy: { sortOrder: "asc" }, take: 1, select: { storageKey: true, altText: true } },
          },
        },
        _count: { select: { products: { where: { status: "APPROVED", visibility: "PUBLIC", category: { isActive: true } } } } },
      },
    });
    if (!seller) throw new NotFoundException("Store not found");
    return {
      store: { storeName: seller.storeName, storeSlug: seller.storeSlug, joinedAt: seller.createdAt },
      products: seller.products.map((product) => ({
        ...product,
        pricePaisa: product.pricePaisa.toString(),
        compareAtPricePaisa: product.compareAtPricePaisa?.toString() ?? null,
        images: product.images.map((image) => ({ ...image, url: this.imageUrl(image.storageKey) })),
      })),
      pagination: {
        page: query.page ?? 1,
        limit: query.limit ?? 12,
        total: seller._count.products,
        totalPages: Math.ceil(seller._count.products / (query.limit ?? 12)),
      },
    };
  }

  async getProducts(query: CatalogQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 12;
    const minPrice = typeof query.minPrice === "number" ? BigInt(query.minPrice) : undefined;
    const maxPrice = typeof query.maxPrice === "number" ? BigInt(query.maxPrice) : undefined;
    // A mother category or mid-level category must also return its descendants'
    // products, otherwise Fashion → Men → Punjabi leaves the parent empty.
    const categoryIds = query.category ? await this.categoryIdsForSlug(query.category) : null;
    const where = {
      status: "APPROVED" as const,
      visibility: "PUBLIC" as const,
      seller: { status: "APPROVED" as const },
      category: {
        isActive: true,
        ...(categoryIds ? { id: { in: categoryIds } } : {}),
      },
      ...(minPrice !== undefined || maxPrice !== undefined
        ? { pricePaisa: { ...(minPrice !== undefined ? { gte: minPrice } : {}), ...(maxPrice !== undefined ? { lte: maxPrice } : {}) } }
        : {}),
      ...(query.inStock === "true" ? { stockOnHand: { gt: 0 } } : {}),
      ...(query.onSale === "true" ? { compareAtPricePaisa: { not: null } } : {}),
      ...(query.search
        ? {
            OR: [
              { nameEn: { contains: query.search, mode: "insensitive" as const } },
              { nameBn: { contains: query.search, mode: "insensitive" as const } },
              { descriptionEn: { contains: query.search, mode: "insensitive" as const } },
              { descriptionBn: { contains: query.search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({
        where,
        orderBy:
          query.sort === "price_asc"
            ? { pricePaisa: "asc" as const }
            : query.sort === "price_desc"
              ? { pricePaisa: "desc" as const }
              : query.sort === "name_asc"
                ? { nameEn: "asc" as const }
                : { createdAt: "desc" as const },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          nameEn: true,
          nameBn: true,
          slug: true,
          descriptionEn: true,
          descriptionBn: true,
          pricePaisa: true,
          compareAtPricePaisa: true,
          stockOnHand: true,
          createdAt: true,
          category: { select: { nameEn: true, nameBn: true, slug: true } },
          seller: { select: { storeName: true, storeSlug: true } },
          images: { where: { status: "APPROVED" }, orderBy: { sortOrder: "asc" }, take: 1, select: { storageKey: true, altText: true } },
        },
      }),
      this.prisma.product.count({ where }),
    ]);

    return {
      items: items.map((item) => ({
        ...item,
        pricePaisa: item.pricePaisa.toString(),
        compareAtPricePaisa: item.compareAtPricePaisa?.toString() ?? null,
        images: item.images.map((image) => ({ ...image, url: this.imageUrl(image.storageKey) })),
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }
}
