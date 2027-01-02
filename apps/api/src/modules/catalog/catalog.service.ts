import { presenceLabel } from "../stores/presence-rules";
import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { acceptsReservations, preOrderBlocksSale } from "../preorder/preorder-policy";
import { PrismaService } from "../../database/prisma.service";
import { publicMediaUrl } from "../sellers/media-url";
import { CatalogQueryDto, SearchSuggestionsQueryDto } from "./dto/catalog-query.dto";
import {
  FUZZY_CANDIDATE_LIMIT,
  SEARCH_CANDIDATE_LIMIT,
  fuzzySearchRows,
  rankSearchRows,
  relevanceScore,
  searchTokens as catalogSearchTokens,
  typoTolerance,
} from "./search-rank";
import {
  dbCursorFor,
  dbCursorWhere,
  decodeCatalogCursor,
  encodeCatalogCursor,
  rankCursorFilter,
  rankCursorFor,
  type DbCursorSort,
} from "./catalog-cursor";

@Injectable()
export class CatalogService {
  constructor(private readonly prisma: PrismaService) {}

  private imageUrl(storageKey: string) {
    return publicMediaUrl(storageKey);
  }

  /**
   * Product ids covered by an ACTIVE (Admin-approved) product free-delivery
   * rule right now — the same condition checkout prices, so the storefront
   * "Free delivery" badge is never shown for a pending/paused offer.
   * Keys are `${sellerId ?? "*"}:${productId}`.
   */
  private async freeDeliveryKeys(): Promise<Set<string>> {
    const now = new Date();
    const rules = await this.prisma.deliveryFreeRule.findMany({
      where: {
        kind: "PRODUCT", isActive: true, status: "ACTIVE",
        AND: [
          { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
          { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
        ],
      },
      select: { sellerId: true, targets: { where: { kind: "PRODUCT", mode: "INCLUDE" }, select: { targetId: true } } },
    }).catch(() => []);
    const keys = new Set<string>();
    for (const rule of rules) for (const t of rule.targets) keys.add(`${rule.sellerId ?? "*"}:${t.targetId}`);
    return keys;
  }

  private hasFreeDelivery(keys: Set<string>, productId: string, sellerId?: string | null) {
    return keys.has(`*:${productId}`) || (sellerId ? keys.has(`${sellerId}:${productId}`) : false);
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
        where: { isActive: true, archivedAt: null },
        orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }],
        select: {
          id: true,
          nameEn: true,
          nameBn: true,
          slug: true,
          parentId: true,
          sortOrder: true,
          descriptionEn: true,
          descriptionBn: true,
          imageUrl: true,
          bannerUrl: true,
          icon: true,
          seoTitle: true,
          seoDescription: true,
        },
      }),
      this.prisma.product.groupBy({
        by: ["categoryId"],
        where: {
          status: "APPROVED",
          visibility: "PUBLIC",
          seller: { status: "APPROVED" },
          category: { isActive: true, archivedAt: null },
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

    type CategoryRow = (typeof categories)[number];
    const ordered: (CategoryRow & { level: number })[] = [];
    const walk = (parentId: string | null, level: number) => {
      for (const category of childrenOf.get(parentId) ?? []) {
        ordered.push({ ...category, level });
        walk(category.id, level + 1);
      }
    };
    // Only reachable roots are public. A child of an inactive parent disappears
    // with its parent instead of reappearing as an orphan at the top level.
    walk(null, 1);

    return ordered.map((category) => ({
      ...category,
      productCount: aggregate(category.id),
      ownProductCount: ownCount.get(category.id) ?? 0,
    }));
  }

  /** Every active category reachable from a public root, for product filters. */
  private async visibleCategoryIds(): Promise<string[]> {
    const categories = await this.prisma.category.findMany({
      where: { isActive: true, archivedAt: null },
      select: { id: true, parentId: true },
    });
    const children = new Map<string | null, string[]>();
    for (const category of categories) {
      const bucket = children.get(category.parentId) ?? [];
      bucket.push(category.id);
      children.set(category.parentId, bucket);
    }
    const visible: string[] = [];
    const walk = (parentId: string | null) => {
      for (const id of children.get(parentId) ?? []) {
        visible.push(id);
        walk(id);
      }
    };
    walk(null);
    return visible;
  }

  /** Resolves a category slug to itself plus every active descendant. */
  private async categoryIdsForSlug(slug: string): Promise<string[]> {
    const categories = await this.prisma.category.findMany({
      where: { isActive: true, archivedAt: null },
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

  async getStores(query: CatalogQueryDto = new CatalogQueryDto()) {
    const sellers = await this.prisma.sellerProfile.findMany({
      where: {
        status: "APPROVED",
        isPublished: true,
        products: { some: { status: "APPROVED", visibility: "PUBLIC", category: { isActive: true } } },
        ...(query.search
          ? {
              OR: [
                { storeName: { contains: query.search, mode: "insensitive" as const } },
                { businessCategory: { contains: query.search, mode: "insensitive" as const } },
                { tagline: { contains: query.search, mode: "insensitive" as const } },
                { city: { contains: query.search, mode: "insensitive" as const } },
              ],
            }
          : {}),
        ...(query.category ? { businessCategory: { equals: query.category, mode: "insensitive" } } : {}),
      },
      orderBy: [{ featured: "desc" }, { createdAt: "asc" }],
      take: 48,
      select: {
        storeName: true,
        storeSlug: true,
        tagline: true,
        logoUrl: true,
        bannerUrl: true,
        businessCategory: true,
        city: true,
        featured: true,
        verifiedAt: true,
        createdAt: true,
        _count: { select: { products: { where: { status: "APPROVED", visibility: "PUBLIC", category: { isActive: true } } } } },
      },
    });
    return {
      stores: sellers.map((seller) => ({
        storeName: seller.storeName,
        storeSlug: seller.storeSlug,
        tagline: seller.tagline,
        logoUrl: seller.logoUrl,
        bannerUrl: seller.bannerUrl,
        businessCategory: seller.businessCategory,
        city: seller.city,
        featured: seller.featured,
        verified: Boolean(seller.verifiedAt),
        joinedAt: seller.createdAt.toISOString(),
        productCount: seller._count.products,
      })),
    };
  }

  async getProductBySlug(slug: string) {
    const visibleCategoryIds = await this.visibleCategoryIds();
    const product = await this.prisma.product.findFirst({
      where: {
        slug,
        status: "APPROVED",
        visibility: "PUBLIC",
        seller: { status: "APPROVED" },
        categoryId: { in: visibleCategoryIds },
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
        seoTitle: true,
        seoDescription: true,
        tags: true,
        productType: true,
        pricePaisa: true,
        compareAtPricePaisa: true,
        stockOnHand: true,
        lowStockAlert: true,
        attributes: true,
        attributeValues: {
          where: { attribute: { isVisible: true, isActive: true } },
          orderBy: { attribute: { sortOrder: "asc" } },
          select: { value: true, attribute: { select: { labelEn: true, labelBn: true, key: true, type: true } } },
        },
        sizeChart: true,
        preOrderCampaign: {
          select: {
            status: true, startAt: true, endAt: true, expectedStockArrival: true,
            expectedDeliveryFrom: true, expectedDeliveryTo: true, minQuantity: true, maxQuantity: true,
            targetQuantity: true, advanceType: true, advancePercent: true, advancePaisa: true,
            balanceDueTiming: true, description: true, terms: true, allocationPolicy: true,
            cancellationPolicy: true, priceSnapshotPaisa: true,
            reservations: { where: { status: { notIn: ["CANCELLED", "EXPIRED"] } }, select: { quantity: true } },
          },
        },
        returnDays: true,
        returnEligible: true,
        warrantyDays: true,
        manufacturer: true,
        countryOfOrigin: true,
        weightGrams: true,
        createdAt: true,
        category: { select: { nameEn: true, nameBn: true, slug: true } },
        seller: { select: { id: true, storeName: true, storeSlug: true } },
        images: { where: { status: "APPROVED" }, orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }], select: { storageKey: true, altText: true, isPrimary: true, colorName: true } },
        // Colour × size identity: SKU and barcode are what the customer can
        // verify against the tag on the delivered product.
        variants: {
          orderBy: [{ sortOrder: "asc" }, { size: "asc" }],
          select: { id: true, colorName: true, colorHex: true, size: true, sku: true, barcode: true, stockOnHand: true, pricePaisa: true },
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
    const { socialPosts, preOrderCampaign, ...productData } = product;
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
        select: { id: true, rating: true, title: true, body: true, createdAt: true, verifiedPurchaseAt: true, user: { select: { name: true } }, storeReply: { select: { body: true, createdAt: true } } },
      }),
      this.prisma.productReview.groupBy({
        by: ["rating"],
        where: { productId: product.id, status: "PUBLISHED" },
        _count: { _all: true },
      }),
    ]);
    const freeKeys = await this.freeDeliveryKeys();
    return {
      ...productData,
      freeDelivery: this.hasFreeDelivery(freeKeys, product.id, product.seller.id),
      pricePaisa: product.pricePaisa.toString(),
      compareAtPricePaisa: product.compareAtPricePaisa?.toString() ?? null,
      images: product.images.map((image) => ({ ...image, url: this.imageUrl(image.storageKey) })),
      categoryAttributes: product.attributeValues.map((entry) => ({
        key: entry.attribute.key,
        label: entry.attribute.labelEn,
        labelBn: entry.attribute.labelBn,
        type: entry.attribute.type,
        value: entry.attribute.type === "BOOLEAN" ? (entry.value === "true" ? "Yes" : "No") : entry.value,
      })),
      creatorPosts: socialPosts.map((entry) => entry.post),
      preOrder: preOrderCampaign
        ? {
            status: preOrderCampaign.status,
            acceptingReservations: acceptsReservations(preOrderCampaign.status, preOrderCampaign.startAt, preOrderCampaign.endAt),
            blocksRegularSale: preOrderBlocksSale(preOrderCampaign.status),
            startAt: preOrderCampaign.startAt,
            endAt: preOrderCampaign.endAt,
            expectedStockArrival: preOrderCampaign.expectedStockArrival,
            expectedDeliveryFrom: preOrderCampaign.expectedDeliveryFrom,
            expectedDeliveryTo: preOrderCampaign.expectedDeliveryTo,
            minQuantity: preOrderCampaign.minQuantity,
            maxQuantity: preOrderCampaign.maxQuantity,
            targetQuantity: preOrderCampaign.targetQuantity,
            advanceType: preOrderCampaign.advanceType,
            advancePercent: preOrderCampaign.advancePercent,
            advancePaisa: preOrderCampaign.advancePaisa?.toString() ?? null,
            balanceDueTiming: preOrderCampaign.balanceDueTiming,
            description: preOrderCampaign.description,
            terms: preOrderCampaign.terms,
            allocationPolicy: preOrderCampaign.allocationPolicy,
            cancellationPolicy: preOrderCampaign.cancellationPolicy,
            priceSnapshotPaisa: preOrderCampaign.priceSnapshotPaisa.toString(),
            reservedQuantity: preOrderCampaign.reservations.reduce((total, row) => total + row.quantity, 0),
            reservationCount: preOrderCampaign.reservations.length,
          }
        : null,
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
        reply: review.storeReply ? { body: review.storeReply.body, createdAt: review.storeReply.createdAt.toISOString() } : null,
      })),
    };
  }

  async getRecommendedProducts(limit = 12) {
    const safeLimit = Math.max(1, Math.min(48, limit || 12));
    const products = await this.prisma.product.findMany({
      where: { status: "APPROVED", visibility: "PUBLIC", seller: { status: "APPROVED" } },
      orderBy: [{ createdAt: "desc" }],
      take: safeLimit,
      include: { category: { select: { id: true, nameEn: true, slug: true } }, seller: { select: { id: true, storeName: true, storeSlug: true } } },
    });
    return { items: products, total: products.length };
  }

  async getStorefront(storeSlug: string, query: CatalogQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 12;
    const store = await this.prisma.sellerProfile.findFirst({
      where: { storeSlug, status: "APPROVED", isPublished: true },
      select: {
        id: true, storeName: true, storeSlug: true, tagline: true, description: true,
        logoUrl: true, bannerUrl: true, businessCategory: true, contactEmail: true,
        contactPhone: true, address: true, city: true, division: true, district: true, upazila: true, postalCode: true, divisionId: true, districtId: true, upazilaId: true, postcodeId: true, socialLinks: true, themeColor: true,
        productLayout: true, sections: true, featured: true, verifiedAt: true, createdAt: true, vacationMode: true, vacationEndsAt: true, vacationMessage: true, lastSeenAt: true,
        products: {
          where: { status: "APPROVED", visibility: "PUBLIC", category: { isActive: true } },
          orderBy: { createdAt: "desc" },
          skip: (page - 1) * limit,
          take: limit,
          select: {
            id: true, nameEn: true, nameBn: true, slug: true, brand: true,
            pricePaisa: true, compareAtPricePaisa: true, stockOnHand: true,
            category: { select: { nameEn: true, slug: true } },
            images: { where: { status: "APPROVED" }, orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }], take: 1, select: { storageKey: true, altText: true } },
          },
        },
        _count: { select: { products: { where: { status: "APPROVED", visibility: "PUBLIC", category: { isActive: true } } } } },
      },
    });
    if (!store) {
      // A renamed store keeps its old links alive with a canonical redirect.
      const history = await this.prisma.storeSlugHistory.findUnique({
        where: { oldSlug: storeSlug },
        select: { seller: { select: { storeSlug: true, status: true, isPublished: true } } },
      });
      if (history?.seller.status === "APPROVED" && history.seller.isPublished) {
        return { redirectTo: history.seller.storeSlug };
      }
      throw new NotFoundException("Store not found");
    }

    const [rating, distribution, followers, policies, collections, announcements, digitalProducts, reviews] = await Promise.all([
      this.prisma.productReview.aggregate({
        where: { product: { sellerId: store.id }, status: "PUBLISHED" },
        _avg: { rating: true },
        _count: { _all: true },
      }),
      this.prisma.productReview.groupBy({
        by: ["rating"],
        where: { product: { sellerId: store.id }, status: "PUBLISHED" },
        _count: { _all: true },
      }),
      this.prisma.storeFollower.count({ where: { sellerId: store.id } }),
      this.prisma.storePolicy.findMany({
        where: { sellerId: store.id, isActive: true },
        orderBy: { type: "asc" },
        select: { type: true, content: true, updatedAt: true },
      }),
      this.prisma.storeCollection.findMany({
        where: { sellerId: store.id, isActive: true },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        take: 6,
        select: {
          id: true, title: true, slug: true, description: true,
          items: {
            where: { product: { status: "APPROVED", visibility: "PUBLIC", category: { isActive: true } } },
            orderBy: { sortOrder: "asc" },
            take: 8,
            select: {
              product: {
                select: {
                  id: true, nameEn: true, slug: true, pricePaisa: true,
                  images: { where: { status: "APPROVED" }, orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }], take: 1, select: { storageKey: true } },
                },
              },
            },
          },
          _count: { select: { items: { where: { product: { status: "APPROVED", visibility: "PUBLIC", category: { isActive: true } } } } } },
        },
      }),
      this.prisma.storeAnnouncement.findMany({
        where: {
          sellerId: store.id,
          status: "PUBLISHED",
          OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        },
        orderBy: { publishedAt: "desc" },
        take: 3,
        select: { id: true, title: true, body: true, publishedAt: true },
      }),
      this.prisma.digitalProduct.findMany({
        where: { sellerId: store.id, status: "APPROVED", type: { isActive: true }, plans: { some: { isActive: true } } },
        orderBy: [{ featured: "desc" }, { sortOrder: "asc" }],
        take: 8,
        select: {
          id: true, nameEn: true, nameBn: true, slug: true, shortDescription: true,
          imageUrl: true, pricePaisa: true, compareAtPricePaisa: true,
          type: { select: { nameEn: true } },
          plans: { where: { isActive: true }, orderBy: { sortOrder: "asc" }, take: 1, select: { pricePaisa: true } },
        },
      }),
      this.prisma.productReview.findMany({
        where: { product: { sellerId: store.id }, status: "PUBLISHED" },
        orderBy: { createdAt: "desc" },
        take: 6,
        select: {
          id: true, rating: true, title: true, body: true, createdAt: true, verifiedPurchaseAt: true,
          user: { select: { name: true } },
          product: { select: { nameEn: true, slug: true } },
          storeReply: { select: { body: true, createdAt: true } },
        },
      }),
    ]);

    return {
      store: {
        id: store.id,
        storeName: store.storeName,
        storeSlug: store.storeSlug,
        tagline: store.tagline,
        description: store.description,
        logoUrl: store.logoUrl,
        bannerUrl: store.bannerUrl,
        businessCategory: store.businessCategory,
        contactEmail: store.contactEmail,
        contactPhone: store.contactPhone,
        address: store.address,
        city: store.city,
        socialLinks: store.socialLinks,
        themeColor: store.themeColor,
        productLayout: store.productLayout,
        sections: store.sections,
        featured: store.featured,
        verified: Boolean(store.verifiedAt),
        vacation: { active: Boolean(store.vacationMode && (!store.vacationEndsAt || store.vacationEndsAt > new Date())),
          endsAt: store.vacationEndsAt?.toISOString() ?? null, message: store.vacationMessage },
        presence: presenceLabel(store.lastSeenAt, new Date(), Boolean(store.vacationMode && (!store.vacationEndsAt || store.vacationEndsAt > new Date()))),
        verifiedAt: store.verifiedAt,
        joinedAt: store.createdAt,
      },
      rating: {
        average: rating._avg.rating ? Math.round(rating._avg.rating * 10) / 10 : 0,
        count: rating._count._all,
        distribution: [5, 4, 3, 2, 1].map((stars) => ({ rating: stars, count: distribution.find((row) => row.rating === stars)?._count._all ?? 0 })),
      },
      followerCount: followers,
      products: store.products.map((product) => ({
        ...product,
        pricePaisa: product.pricePaisa.toString(),
        compareAtPricePaisa: product.compareAtPricePaisa?.toString() ?? null,
        images: product.images.map((image) => ({ ...image, url: this.imageUrl(image.storageKey) })),
      })),
      digitalProducts: digitalProducts.map((product) => ({
        id: product.id,
        nameEn: product.nameEn,
        nameBn: product.nameBn,
        slug: product.slug,
        shortDescription: product.shortDescription,
        imageUrl: product.imageUrl,
        pricePaisa: product.pricePaisa.toString(),
        compareAtPricePaisa: product.compareAtPricePaisa?.toString() ?? null,
        typeName: product.type.nameEn,
        fromPricePaisa: (product.plans[0]?.pricePaisa ?? product.pricePaisa).toString(),
      })),
      collections: collections.map((collection) => ({
        id: collection.id,
        title: collection.title,
        slug: collection.slug,
        description: collection.description,
        productCount: collection._count.items,
        items: collection.items.map((item) => ({
          id: item.product.id,
          nameEn: item.product.nameEn,
          slug: item.product.slug,
          pricePaisa: item.product.pricePaisa.toString(),
          imageUrl: item.product.images[0] ? this.imageUrl(item.product.images[0].storageKey) : null,
        })),
      })),
      policies,
      announcements,
      reviews: reviews.map((review) => ({
        id: review.id,
        rating: review.rating,
        title: review.title,
        body: review.body,
        createdAt: review.createdAt,
        customerName: review.user.name?.trim() || "ANAN customer",
        product: review.product,
        reply: review.storeReply,
      })),
      pagination: {
        page,
        limit,
        total: store._count.products,
        totalPages: Math.ceil(store._count.products / limit),
      },
    };
  }

  /** Seller product forms load the selected category's dynamic fields here. */
  async getCategoryAttributes(categoryId?: string) {
    if (!categoryId) return [];
    const visibleCategoryIds = await this.visibleCategoryIds();
    if (!visibleCategoryIds.includes(categoryId)) return [];
    return this.prisma.categoryAttribute.findMany({
      where: { categoryId, isActive: true },
      orderBy: [{ sortOrder: "asc" }, { labelEn: "asc" }],
      select: {
        id: true,
        categoryId: true,
        key: true,
        labelEn: true,
        labelBn: true,
        type: true,
        isRequired: true,
        isFilterable: true,
        isVisible: true,
        options: { orderBy: { sortOrder: "asc" }, select: { id: true, value: true, labelEn: true, labelBn: true } },
      },
    });
  }

  /** Public resolution for old category URLs after an Admin slug change. */
  async getCategoryRedirect(slug: string) {
    const redirect = await this.prisma.categoryRedirect.findUnique({
      where: { fromSlug: slug },
      select: { toSlug: true },
    });
    return redirect ? { toSlug: redirect.toSlug } : null;
  }

  async getProducts(query: CatalogQueryDto) {
    const searchTokens = catalogSearchTokens(query.search);
    const page = query.page ?? 1;
    const limit = query.limit ?? 12;
    // A cursor page starts after the last row the shopper saw, so an insert or
    // a delete between requests cannot repeat or skip a product (KI-062).
    const cursor = decodeCatalogCursor(query.cursor);
    const minPrice = typeof query.minPrice === "number" ? BigInt(query.minPrice) : undefined;
    const maxPrice = typeof query.maxPrice === "number" ? BigInt(query.maxPrice) : undefined;
    // A mother category or mid-level category must also return its descendants'
    // products, otherwise Fashion → Men → Punjabi leaves the parent empty.
    const categoryIds = query.category ? await this.categoryIdsForSlug(query.category) : await this.visibleCategoryIds();
    const attributeFilters: { id: string; values: string[] }[] = [];
    if (query.attrs) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(query.attrs);
      } catch {
        throw new BadRequestException("Category filters are not valid.");
      }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new BadRequestException("Category filters are not valid.");
      const entries = Object.entries(parsed as Record<string, unknown>).slice(0, 12);
      for (const [id, raw] of entries) {
        if (!id || id.length > 64) throw new BadRequestException("Category filters are not valid.");
        const values = Array.isArray(raw) ? raw : [raw];
        const clean = values
          .filter((value): value is string => typeof value === "string")
          .map((value) => value.trim())
          .filter((value) => value.length > 0 && value.length <= 100)
          .slice(0, 12);
        if (clean.length) attributeFilters.push({ id, values: clean });
      }
    }
    const sellerRating = typeof query.sellerRating === "number" ? query.sellerRating : undefined;
    // Store rating comes from published buyer reviews. A minimum-rating filter
    // resolves the qualifying stores first; it never invents a rating.
    const ratedSellerIds = sellerRating ? await this.sellerIdsRatedAtLeast(sellerRating) : null;
    if (ratedSellerIds && !ratedSellerIds.length) {
      return this.catalogPage([], page, limit, 0);
    }
    const availability = query.availability ?? "all";
    const attributeWhere = attributeFilters.map((filter) => ({
      attributeValues: { some: { attributeId: filter.id, value: { in: filter.values } } },
    }));
    const searchWhere = searchTokens.map((token) => ({
      OR: [
        { nameEn: { contains: token, mode: "insensitive" as const } },
        { nameBn: { contains: token, mode: "insensitive" as const } },
        { descriptionEn: { contains: token, mode: "insensitive" as const } },
        { descriptionBn: { contains: token, mode: "insensitive" as const } },
        { brand: { contains: token, mode: "insensitive" as const } },
        { productCode: { contains: token, mode: "insensitive" as const } },
        { searchKeywords: { contains: token, mode: "insensitive" as const } },
        { tags: { has: token } },
        { variants: { some: { sku: { contains: token, mode: "insensitive" as const } } } },
        { category: { nameEn: { contains: token, mode: "insensitive" as const } } },
        { category: { nameBn: { contains: token, mode: "insensitive" as const } } },
      ],
    }));
    const where = {
      status: "APPROVED" as const,
      visibility: "PUBLIC" as const,
      seller: { status: "APPROVED" as const },
      categoryId: { in: categoryIds },
      ...(ratedSellerIds ? { sellerId: { in: ratedSellerIds } } : {}),
      ...(query.brand ? { brand: { equals: query.brand, mode: "insensitive" as const } } : {}),
      ...(availability === "in_stock" ? { stockOnHand: { gt: 0 } } : {}),
      ...(availability === "preorder"
        ? { preOrderCampaign: { is: { status: { in: ["ACTIVE", "CLOSED", "STOCK_ARRIVED", "ALLOCATING", "FULFILLING"] as ("ACTIVE" | "CLOSED" | "STOCK_ARRIVED" | "ALLOCATING" | "FULFILLING")[] } } } }
        : {}),
      ...(query.ids ? { id: { in: query.ids.split(",").map((value) => value.trim()).filter(Boolean).slice(0, 24) } } : {}),
      category: { archivedAt: null },
      ...(minPrice !== undefined || maxPrice !== undefined
        ? { pricePaisa: { ...(minPrice !== undefined ? { gte: minPrice } : {}), ...(maxPrice !== undefined ? { lte: maxPrice } : {}) } }
        : {}),
      ...(query.inStock === "true" && availability !== "in_stock" ? { stockOnHand: { gt: 0 } } : {}),
      ...(query.onSale === "true" ? { compareAtPricePaisa: { not: null } } : {}),
      // Attribute filters and search tokens share one AND list: every filter
      // and every search token has to match, so "cotton panjabi" no longer
      // returns every cotton item.
      ...(attributeWhere.length || searchWhere.length ? { AND: [...attributeWhere, ...searchWhere] } : {}),
    };

    const select = {
      id: true,
      nameEn: true,
      nameBn: true,
      slug: true,
      descriptionEn: true,
      descriptionBn: true,
      pricePaisa: true,
      compareAtPricePaisa: true,
      stockOnHand: true,
      brand: true,
      productCode: true,
      searchKeywords: true,
      tags: true,
      createdAt: true,
      category: { select: { nameEn: true, nameBn: true, slug: true } },
      seller: { select: { storeName: true, storeSlug: true, id: true } },
      preOrderCampaign: {
        select: { status: true, advanceType: true, advancePercent: true, advancePaisa: true, expectedStockArrival: true, expectedDeliveryFrom: true },
      },
      images: { where: { status: "APPROVED" as const }, orderBy: [{ isPrimary: "desc" as const }, { sortOrder: "asc" as const }], take: 1, select: { storageKey: true, altText: true } },
    };

    // Popularity is sold quantity, not views. It ranks inside a bounded window
    // of the matching catalogue, then pages normally.
    if (query.sort === "popular") {
      const { items: ranked, rankOf } = await this.popularProducts(where, select);
      type PopularRow = (typeof ranked)[number];
      const scoreOf = (row: PopularRow) => rankOf(row.id);
      const remaining: PopularRow[] = rankCursorFilter<PopularRow>(ranked, cursor, "popular", scoreOf);
      const offset = cursor ? 0 : (page - 1) * limit;
      const window = remaining.slice(offset, offset + limit);
      const next = remaining.length > offset + limit ? this.cursorFor(rankCursorFor("popular", window[window.length - 1], scoreOf)) : null;
      return this.catalogPage(window, page, limit, ranked.length, next);
    }

    const dbSort: DbCursorSort =
      query.sort === "price_asc"
        ? "price_asc"
        : query.sort === "price_desc"
          ? "price_desc"
          : query.sort === "name_asc"
            ? "name_asc"
            : "newest";
    // `id` is the tie-break, so two rows with the same price or name still have
    // one fixed order and the cursor can name the exact boundary.
    const orderBy = [
      dbSort === "price_asc"
        ? { pricePaisa: "asc" as const }
        : dbSort === "price_desc"
          ? { pricePaisa: "desc" as const }
          : dbSort === "name_asc"
            ? { nameEn: "asc" as const }
            : { createdAt: "desc" as const },
      { id: dbSort === "price_desc" || dbSort === "newest" ? ("desc" as const) : ("asc" as const) },
    ];

    // Relevance applies when a search is present and the shopper has not picked
    // an explicit price/name sort. A bounded candidate window keeps this cheap;
    // a larger result set keeps the stable newest-first database paging.
    const wantsRelevance = Boolean(searchTokens.length) && (!query.sort || query.sort === "newest" || query.sort === "rating");
    if (wantsRelevance) {
      const total = await this.prisma.product.count({ where });
      if (total > 0 && total <= SEARCH_CANDIDATE_LIMIT) {
        const candidates = await this.prisma.product.findMany({
          where,
          take: SEARCH_CANDIDATE_LIMIT,
          orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }],
          select,
        });
        const ranked = rankSearchRows(candidates, query.search ?? "");
        const scoreOf = (row: (typeof candidates)[number]) =>
          relevanceScore(row, searchTokens, (query.search ?? "").trim().toLowerCase());
        const remaining = rankCursorFilter(ranked, cursor, "relevance", scoreOf);
        const offset = cursor ? 0 : (page - 1) * limit;
        const window = remaining.slice(offset, offset + limit);
        const next = remaining.length > offset + limit ? this.cursorFor(rankCursorFor("relevance", window[window.length - 1], scoreOf)) : null;
        return this.catalogPage(window, page, limit, total, next);
      }
      if (total === 0) {
        // Typo fallback: nothing matched exactly. Look inside a bounded window
        // of the same category/price filters and keep only near matches.
        const candidates = await this.prisma.product.findMany({
          where: { ...where, AND: attributeWhere.length ? attributeWhere : undefined },
          take: FUZZY_CANDIDATE_LIMIT,
          orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }],
          select,
        });
        const near = fuzzySearchRows(candidates, query.search ?? "");
        const scoreOf = (row: (typeof candidates)[number]) =>
          relevanceScore(row, searchTokens, (query.search ?? "").trim().toLowerCase());
        const remaining = rankCursorFilter(near, cursor, "relevance", scoreOf);
        const offset = cursor ? 0 : (page - 1) * limit;
        const window = remaining.slice(offset, offset + limit);
        const next = remaining.length > offset + limit ? this.cursorFor(rankCursorFor("relevance", window[window.length - 1], scoreOf)) : null;
        return this.catalogPage(window, page, limit, near.length, next);
      }
    }

    const keyset = dbCursorWhere(dbSort, cursor);
    const pagedWhere = keyset ? { ...where, AND: [...(where.AND ?? []), keyset] } : where;
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({
        where: pagedWhere,
        orderBy,
        ...(keyset ? {} : { skip: (page - 1) * limit }),
        take: keyset ? limit + 1 : limit,
        select,
      }),
      this.prisma.product.count({ where }),
    ]);
    // One extra row tells us there is a next page without a second count.
    const hasMore = keyset ? rows.length > limit : page * limit < total;
    const items = keyset && rows.length > limit ? rows.slice(0, limit) : rows;
    const last = items[items.length - 1] as
      | { id: string; createdAt: Date; pricePaisa: bigint; nameEn: string }
      | undefined;
    const next = last && hasMore ? this.cursorFor(dbCursorFor(dbSort, last)) : null;

    return this.catalogPage(items, page, limit, total, next);
  }

  /**
   * Instant search suggestions for the header and the listing box. Products are
   * matched by name, brand, SKU and category; a small typo still suggests the
   * intended item. Brands and categories come back as separate groups so the
   * dropdown can send the shopper to the right page.
   */
  async searchSuggestions(query: SearchSuggestionsQueryDto) {
    const text = (query.q ?? "").trim();
    if (text.length < 2) return { query: text, products: [], brands: [], categories: [] };
    const tokens = catalogSearchTokens(text);
    const limit = query.limit ?? 6;
    const visibleCategoryIds = await this.visibleCategoryIds();

    const exact = await this.prisma.product.findMany({
      where: {
        status: "APPROVED",
        visibility: "PUBLIC",
        seller: { status: "APPROVED" },
        categoryId: { in: visibleCategoryIds },
        AND: tokens.map((token) => ({
          OR: [
            { nameEn: { contains: token, mode: "insensitive" as const } },
            { nameBn: { contains: token, mode: "insensitive" as const } },
            { brand: { contains: token, mode: "insensitive" as const } },
            { productCode: { contains: token, mode: "insensitive" as const } },
            { searchKeywords: { contains: token, mode: "insensitive" as const } },
            { category: { nameEn: { contains: token, mode: "insensitive" as const } } },
            { category: { nameBn: { contains: token, mode: "insensitive" as const } } },
          ],
        })),
      },
      take: 24,
      orderBy: { createdAt: "desc" },
      select: {
        id: true, nameEn: true, nameBn: true, slug: true, brand: true, productCode: true,
        searchKeywords: true, tags: true, descriptionEn: true, descriptionBn: true, createdAt: true,
        pricePaisa: true, stockOnHand: true,
        category: { select: { nameEn: true, nameBn: true, slug: true } },
        images: { where: { status: "APPROVED" }, orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }], take: 1, select: { storageKey: true } },
      },
    });

    let rows = exact;
    if (!rows.length) {
      const candidates = await this.prisma.product.findMany({
        where: { status: "APPROVED", visibility: "PUBLIC", seller: { status: "APPROVED" }, categoryId: { in: visibleCategoryIds } },
        take: FUZZY_CANDIDATE_LIMIT,
        orderBy: { createdAt: "desc" },
        select: {
          id: true, nameEn: true, nameBn: true, slug: true, brand: true, productCode: true,
          searchKeywords: true, tags: true, descriptionEn: true, descriptionBn: true, createdAt: true,
          pricePaisa: true, stockOnHand: true,
          category: { select: { nameEn: true, nameBn: true, slug: true } },
          images: { where: { status: "APPROVED" }, orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }], take: 1, select: { storageKey: true } },
        },
      });
      rows = fuzzySearchRows(candidates, text);
    } else {
      rows = rankSearchRows(rows, text);
    }

    const categories = await this.prisma.category.findMany({
      where: {
        isActive: true,
        archivedAt: null,
        id: { in: visibleCategoryIds },
        OR: [
          { nameEn: { contains: text, mode: "insensitive" } },
          { nameBn: { contains: text, mode: "insensitive" } },
        ],
      },
      take: 3,
      select: { slug: true, nameEn: true, nameBn: true },
    });

    const brandSet = new Map<string, string>();
    for (const row of rows) {
      if (!row.brand) continue;
      const key = row.brand.toLowerCase();
      if (!brandSet.has(key)) brandSet.set(key, row.brand);
    }
    const lower = text.toLowerCase();
    const brands = [...brandSet.values()]
      .sort((left, right) => {
        const leftDistance = left.toLowerCase().startsWith(lower) ? 0 : 1;
        const rightDistance = right.toLowerCase().startsWith(lower) ? 0 : 1;
        if (leftDistance !== rightDistance) return leftDistance - rightDistance;
        return left.localeCompare(right);
      })
      .slice(0, 3);

    return {
      query: text,
      products: rows.slice(0, limit).map((row) => ({
        id: row.id,
        nameEn: row.nameEn,
        nameBn: row.nameBn,
        slug: row.slug,
        brand: row.brand,
        pricePaisa: row.pricePaisa.toString(),
        inStock: row.stockOnHand > 0,
        category: row.category,
        imageUrl: row.images[0] ? this.imageUrl(row.images[0].storageKey) : null,
      })),
      brands,
      categories,
      typoTolerance: typoTolerance(text),
    };
  }

  /** Store IDs whose published review average is at least the given stars. */
  private async sellerIdsRatedAtLeast(minimum: number): Promise<string[]> {
    const averages = await this.prisma.productReview.groupBy({
      by: ["productId"],
      where: { status: "PUBLISHED" },
      _avg: { rating: true },
    });
    const qualifying = averages
      .filter((row) => (row._avg.rating ?? 0) >= minimum)
      .map((row) => row.productId);
    if (!qualifying.length) return [];
    const products = await this.prisma.product.findMany({
      where: { id: { in: qualifying }, status: "APPROVED", seller: { status: "APPROVED" } },
      select: { sellerId: true },
      distinct: ["sellerId"],
    });
    return products.map((row) => row.sellerId);
  }

  /** Products ordered by units sold, with newest as the tie-breaker. */
  private async popularProducts(where: Prisma.ProductWhereInput, select: Prisma.ProductSelect) {
    const sold = await this.prisma.orderItem.groupBy({
      by: ["productId"],
      where: { sellerOrder: { status: { in: ["PROCESSING", "SHIPPED", "DELIVERED"] } } },
      _sum: { quantity: true },
      orderBy: { _sum: { quantity: "desc" } },
      take: 400,
    });
    const rank = new Map(sold.map((row, index) => [row.productId, index]));
    const rankOf = (id: string) => rank.get(id) ?? Number.MAX_SAFE_INTEGER;
    const items = (await this.prisma.product.findMany({
      where,
      take: 400,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select,
    })) as unknown as Array<{ id: string; createdAt: Date; pricePaisa: bigint; compareAtPricePaisa: bigint | null; images: Array<{ storageKey: string; altText: string | null }> }>;
    // Id is the last tie-break so the order is total and a cursor can name it.
    const sorted = items.sort((left, right) => {
      const delta = rankOf(left.id) - rankOf(right.id);
      if (delta !== 0) return delta;
      const byDate = right.createdAt.getTime() - left.createdAt.getTime();
      if (byDate !== 0) return byDate;
      return left.id > right.id ? 1 : left.id < right.id ? -1 : 0;
    });
    return { items: sorted, rankOf };
  }

  /** Encodes a cursor, or returns null when the page had no rows. */
  private cursorFor(cursor: ReturnType<typeof dbCursorFor> | null): string | null {
    return cursor ? encodeCatalogCursor(cursor) : null;
  }

  /** Serialises a page the same way for relevance ranking and database paging. */
  private async catalogPage(
    items: Array<{
      pricePaisa: bigint;
      compareAtPricePaisa: bigint | null;
      images: Array<{ storageKey: string; altText: string | null }>;
      [key: string]: unknown;
    }>,
    page: number,
    limit: number,
    total: number,
    nextCursor: string | null = null,
  ) {
    const freeKeys = items.length ? await this.freeDeliveryKeys() : new Set<string>();
    return {
      items: items.map((item) => {
        const { preOrderCampaign, ...rest } = item as typeof item & {
          preOrderCampaign?: { status: string; advanceType: string; advancePercent: number | null; advancePaisa: bigint | null; expectedStockArrival: Date | null; expectedDeliveryFrom: Date | null } | null;
        };
        return {
          ...rest,
          freeDelivery: this.hasFreeDelivery(freeKeys, String(item.id ?? ""), (item.seller as { id?: string } | undefined)?.id),
          pricePaisa: item.pricePaisa.toString(),
          compareAtPricePaisa: item.compareAtPricePaisa?.toString() ?? null,
          images: item.images.map((image) => ({ ...image, url: this.imageUrl(image.storageKey) })),
          preOrder: preOrderCampaign
            ? {
                status: preOrderCampaign.status,
                advanceType: preOrderCampaign.advanceType,
                advancePercent: preOrderCampaign.advancePercent,
                advancePaisa: preOrderCampaign.advancePaisa?.toString() ?? null,
                expectedStockArrival: preOrderCampaign.expectedStockArrival,
                expectedDeliveryFrom: preOrderCampaign.expectedDeliveryFrom,
              }
            : null,
        };
      }),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        // Send this back as `cursor` to get the next page without a shift.
        nextCursor,
      },
    };
  }
}
