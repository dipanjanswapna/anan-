import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { publicMediaUrl } from "../sellers/media-url";
import { CatalogQueryDto } from "./dto/catalog-query.dto";
import { SEARCH_CANDIDATE_LIMIT, rankSearchRows, searchTokens as catalogSearchTokens } from "./search-rank";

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
          icon: true,
          seoTitle: true,
          seoDescription: true,
        },
      }),
      this.prisma.product.groupBy({
        by: ["categoryId"],
        where: {
          status: "APPROVED",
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
      categoryAttributes: product.attributeValues.map((entry) => ({
        key: entry.attribute.key,
        label: entry.attribute.labelEn,
        labelBn: entry.attribute.labelBn,
        type: entry.attribute.type,
        value: entry.attribute.type === "BOOLEAN" ? (entry.value === "true" ? "Yes" : "No") : entry.value,
      })),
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
    const page = query.page ?? 1;
    const limit = query.limit ?? 12;
    const store = await this.prisma.sellerProfile.findFirst({
      where: { storeSlug, status: "APPROVED", isPublished: true },
      select: {
        id: true, storeName: true, storeSlug: true, tagline: true, description: true,
        logoUrl: true, bannerUrl: true, businessCategory: true, contactEmail: true,
        contactPhone: true, address: true, city: true, division: true, district: true, upazila: true, postalCode: true, divisionId: true, districtId: true, upazilaId: true, postcodeId: true, socialLinks: true, themeColor: true,
        productLayout: true, sections: true, featured: true, verifiedAt: true, createdAt: true,
        products: {
          where: { status: "APPROVED", visibility: "PUBLIC", category: { isActive: true } },
          orderBy: { createdAt: "desc" },
          skip: (page - 1) * limit,
          take: limit,
          select: {
            id: true, nameEn: true, nameBn: true, slug: true, brand: true,
            pricePaisa: true, compareAtPricePaisa: true, stockOnHand: true,
            category: { select: { nameEn: true, slug: true } },
            images: { where: { status: "APPROVED" }, orderBy: { sortOrder: "asc" }, take: 1, select: { storageKey: true, altText: true } },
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
                  images: { where: { status: "APPROVED" }, orderBy: { sortOrder: "asc" }, take: 1, select: { storageKey: true } },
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
    const where = {
      status: "APPROVED" as const,
      visibility: "PUBLIC" as const,
      seller: { status: "APPROVED" as const },
      categoryId: { in: categoryIds },
      ...(query.ids ? { id: { in: query.ids.split(",").map((value) => value.trim()).filter(Boolean).slice(0, 24) } } : {}),
      category: { archivedAt: null },
      ...(minPrice !== undefined || maxPrice !== undefined
        ? { pricePaisa: { ...(minPrice !== undefined ? { gte: minPrice } : {}), ...(maxPrice !== undefined ? { lte: maxPrice } : {}) } }
        : {}),
      ...(query.inStock === "true" ? { stockOnHand: { gt: 0 } } : {}),
      ...(query.onSale === "true" ? { compareAtPricePaisa: { not: null } } : {}),
      // Attribute filters and search tokens share one AND list: every filter
      // and every search token has to match, so "cotton panjabi" no longer
      // returns every cotton item.
      ...(attributeFilters.length || searchTokens.length
        ? {
            AND: [
              ...attributeFilters.map((filter) => ({
                attributeValues: { some: { attributeId: filter.id, value: { in: filter.values } } },
              })),
              ...searchTokens.map((token) => ({
                OR: [
                  { nameEn: { contains: token, mode: "insensitive" as const } },
                  { nameBn: { contains: token, mode: "insensitive" as const } },
                  { descriptionEn: { contains: token, mode: "insensitive" as const } },
                  { descriptionBn: { contains: token, mode: "insensitive" as const } },
                  { category: { nameEn: { contains: token, mode: "insensitive" as const } } },
                  { category: { nameBn: { contains: token, mode: "insensitive" as const } } },
                ],
              })),
            ],
          }
        : {}),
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
      createdAt: true,
      category: { select: { nameEn: true, nameBn: true, slug: true } },
      seller: { select: { storeName: true, storeSlug: true } },
      images: { where: { status: "APPROVED" as const }, orderBy: { sortOrder: "asc" as const }, take: 1, select: { storageKey: true, altText: true } },
    };

    // Relevance applies when a search is present and the shopper has not picked
    // an explicit price/name sort. A bounded candidate window keeps this cheap;
    // a larger result set keeps the stable newest-first database paging.
    const wantsRelevance = Boolean(searchTokens.length) && (!query.sort || query.sort === "newest");
    if (wantsRelevance) {
      const total = await this.prisma.product.count({ where });
      if (total <= SEARCH_CANDIDATE_LIMIT) {
        const candidates = await this.prisma.product.findMany({
          where,
          take: SEARCH_CANDIDATE_LIMIT,
          orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }],
          select,
        });
        const ranked = rankSearchRows(candidates, query.search ?? "");
        return this.catalogPage(ranked.slice((page - 1) * limit, page * limit), page, limit, total);
      }
    }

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
        select,
      }),
      this.prisma.product.count({ where }),
    ]);

    return this.catalogPage(items, page, limit, total);
  }

  /** Serialises a page the same way for relevance ranking and database paging. */
  private catalogPage(
    items: Array<{
      pricePaisa: bigint;
      compareAtPricePaisa: bigint | null;
      images: Array<{ storageKey: string; altText: string | null }>;
      [key: string]: unknown;
    }>,
    page: number,
    limit: number,
    total: number,
  ) {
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
