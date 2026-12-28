import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, StoreAnnouncementStatus, StorePolicyType } from "@prisma/client";
import { randomUUID } from "node:crypto";
import * as path from "node:path";
import { PrismaService } from "../../database/prisma.service";
import { parsePlatformDateTime, platformDayKey } from "../../database/platform-time";
import { publicMediaUrl } from "../sellers/media-url";
import {
  STORE_POLICY_TYPES,
  STORE_SECTION_KEYS,
  StoreAnnouncementDto,
  StoreCollectionDto,
  StoreMediaDto,
  StorePoliciesDto,
  StoreReplyDto,
  StoreVerificationDto,
  UpdateStoreDto,
} from "./dto/store.dto";
import { StoreAuth, SellerContext } from "./store-auth.service";
import { lockSellerSessionForWrite, recheckSessionForWrite } from "../customers/customer-session";
import { MediaAssetService } from "../media/media-asset.service";
import { MediaSweepService } from "../media/media-sweep.service";
import type { Request } from "express";

const RESERVED_SLUGS = new Set([
  "admin", "api", "account", "account-portal", "seller", "sellers", "stores", "store",
  "products", "product", "digital", "cart", "checkout", "orders", "order", "login",
  "signup", "register", "support", "help", "policies", "reviews", "collections",
]);
const SOCIAL_KEYS = ["facebook", "instagram", "tiktok", "youtube", "x", "linkedin", "website", "whatsapp"];
const DEFAULT_SECTIONS = [...STORE_SECTION_KEYS];
const MAX_LOGO_BYTES = 5 * 1024 * 1024;
const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
};

type GeoRow = { id: number; name?: string; divisionId?: number; districtId?: number; upazilaId?: number | null; postcode?: string };
let geoCache: { divisions: GeoRow[]; districts: GeoRow[]; upazilas: GeoRow[]; postcodes: GeoRow[] } | null = null;

async function loadGeoTables() {
  if (geoCache) return geoCache;
  const { readFile } = await import("node:fs/promises");
  const { existsSync } = await import("node:fs");
  const candidates = [
    path.join(process.cwd(), "../web/public/geo"),
    path.join(process.cwd(), "../../apps/web/public/geo"),
    path.join(process.cwd(), "apps/web/public/geo"),
    path.join(__dirname, "../../../web/public/geo"),
    path.join(__dirname, "../../../../web/public/geo"),
  ];
  const root = candidates.find((candidate) => existsSync(path.join(candidate, "divisions.json")));
  if (!root) {
    return { divisions: [] as GeoRow[], districts: [] as GeoRow[], upazilas: [] as GeoRow[], postcodes: [] as GeoRow[] };
  }
  const read = async (name: string): Promise<GeoRow[]> => {
    try {
      const raw = await readFile(path.join(root, name), "utf8");
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed) ? (parsed as GeoRow[]) : [];
    } catch {
      return [];
    }
  };
  const [divisions, districts, upazilas, postcodes] = await Promise.all([
    read("divisions.json"), read("districts.json"), read("upazilas.json"), read("postcodes.json"),
  ]);
  geoCache = { divisions, districts, upazilas, postcodes };
  return geoCache;
}

function cleanText(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

function sanitizeSocial(input: Record<string, string> | null | undefined): Prisma.InputJsonObject | null {
  if (!input || typeof input !== "object") return null;
  const output: Record<string, string> = {};
  for (const key of SOCIAL_KEYS) {
    const raw = input[key];
    if (typeof raw !== "string") continue;
    const value = raw.trim();
    if (!value) continue;
    if (!/^https?:\/\/[^\s]{1,300}$/i.test(value)) {
      throw new ConflictException(`Enter a full http(s) link for ${key}.`);
    }
    output[key] = value;
  }
  return Object.keys(output).length ? output : null;
}

function imageSignatureMatches(buffer: Buffer, contentType: string): boolean {
  if (contentType === "image/jpeg") return buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (contentType === "image/png") return buffer.length > 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (contentType === "image/webp") return buffer.length > 12 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP";
  if (contentType === "image/avif") return buffer.length > 12 && buffer.toString("ascii", 4, 8) === "ftyp" && buffer.toString("ascii", 8, 12).includes("avif");
  return false;
}

@Injectable()
export class SellerStoreService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: StoreAuth,
    private readonly mediaAssets: MediaAssetService,
    private readonly mediaSweep: MediaSweepService,
  ) {}

  private async sellerId(authorization?: string) {
    return (await this.auth.seller(authorization)).id;
  }

  /** Seller write behind the in-transaction session + approved re-check. */
  private async sellerWrite<T>(
    authorization: string | undefined,
    write: (tx: Prisma.TransactionClient, sellerId: string) => Promise<T>,
  ): Promise<T> {
    const seller = await this.auth.seller(authorization);
    return this.prisma.$transaction(async (tx) => {
      await lockSellerSessionForWrite(tx, seller.sessionId);
      return write(tx, seller.id);
    });
  }

  private async rating(sellerId: string) {
    const result = await this.prisma.productReview.aggregate({
      where: { product: { sellerId }, status: "PUBLISHED" },
      _avg: { rating: true },
      _count: { _all: true },
    });
    return {
      average: result._avg.rating ? Math.round(result._avg.rating * 10) / 10 : 0,
      count: result._count._all,
    };
  }

  private completion(store: {
    storeName: string;
    logoUrl: string | null;
    bannerUrl: string | null;
    tagline: string | null;
    description: string | null;
    businessCategory: string | null;
    contactEmail: string | null;
    contactPhone: string | null;
    address: string | null;
    city: string | null;
    district: string | null;
    division: string | null;
    socialLinks: Prisma.JsonValue | null;
    verifiedAt: Date | null;
  }, policyCount: number) {
    const checks: Array<[string, boolean]> = [
      ["store name", Boolean(store.storeName)],
      ["logo", Boolean(store.logoUrl)],
      ["banner", Boolean(store.bannerUrl)],
      ["tagline", Boolean(store.tagline)],
      ["description", Boolean(store.description)],
      ["business category", Boolean(store.businessCategory)],
      ["contact email or phone", Boolean(store.contactEmail || store.contactPhone)],
      ["address and city", Boolean(store.address && (store.city || store.district || store.division))],
      ["social links", Boolean(store.socialLinks)],
      ["at least one policy", policyCount > 0],
      ["verification", Boolean(store.verifiedAt)],
    ];
    const done = checks.filter(([, value]) => value).length;
    return {
      percent: Math.round((done / checks.length) * 100),
      missing: checks.filter(([, value]) => !value).map(([key]) => key),
    };
  }

  async get(authorization?: string) {
    const seller = await this.auth.seller(authorization);
    const [store, policies, verification, history, followers, rating, products, digitalProducts, orders, revenue, reviews] = await Promise.all([
      this.prisma.sellerProfile.findUniqueOrThrow({
        where: { id: seller.id },
        select: {
          id: true, storeName: true, storeSlug: true, status: true, tagline: true, description: true,
          logoUrl: true, bannerUrl: true, businessCategory: true, contactEmail: true, contactPhone: true,
          address: true, city: true, division: true, district: true, upazila: true, postalCode: true, divisionId: true, districtId: true, upazilaId: true, postcodeId: true, socialLinks: true, themeColor: true, productLayout: true, sections: true,
          isPublished: true, featured: true, verifiedAt: true, commissionRateBps: true, createdAt: true, updatedAt: true,
        },
      }),
      this.prisma.storePolicy.findMany({ where: { sellerId: seller.id }, orderBy: { type: "asc" } }),
      this.prisma.storeVerification.findFirst({ where: { sellerId: seller.id }, orderBy: { submittedAt: "desc" } }),
      this.prisma.storeSlugHistory.findMany({ where: { sellerId: seller.id }, orderBy: { createdAt: "desc" } }),
      this.prisma.storeFollower.count({ where: { sellerId: seller.id } }),
      this.rating(seller.id),
      this.prisma.product.groupBy({ by: ["status"], where: { sellerId: seller.id }, _count: { _all: true } }),
      this.prisma.digitalProduct.count({ where: { sellerId: seller.id, status: "APPROVED" } }),
      this.prisma.sellerOrder.count({ where: { sellerId: seller.id } }),
      this.prisma.sellerOrder.aggregate({ where: { sellerId: seller.id, status: "DELIVERED" }, _sum: { subtotalPaisa: true } }),
      this.prisma.productReview.count({ where: { product: { sellerId: seller.id }, status: "PUBLISHED" } }),
    ]);
    const productCounts = Object.fromEntries(products.map((row) => [row.status, row._count._all])) as Record<string, number>;
    return {
      store: {
        ...store,
        sections: store.sections ?? DEFAULT_SECTIONS,
        joinedAt: store.createdAt,
        rating,
        followerCount: followers,
      },
      verification,
      verificationHistory: await this.prisma.storeVerification.findMany({
        where: { sellerId: seller.id }, orderBy: { submittedAt: "desc" }, take: 10,
      }),
      policies,
      slugHistory: history,
      completion: this.completion(store, policies.length),
      stats: {
        products: Object.values(productCounts).reduce((sum, count) => sum + count, 0),
        approvedProducts: productCounts.APPROVED ?? 0,
        pendingProducts: productCounts.PENDING_APPROVAL ?? 0,
        digitalProducts,
        orders,
        deliveredRevenuePaisa: (revenue._sum.subtotalPaisa ?? 0n).toString(),
        followers,
        reviews,
      },
    };
  }

  async update(authorization: string | undefined, input: UpdateStoreDto) {
    const seller = await this.auth.seller(authorization);
    const data: Prisma.SellerProfileUpdateInput = {};
    if (input.storeName !== undefined) {
      const name = cleanText(input.storeName);
      if (!name) throw new ConflictException("Store name cannot be empty.");
      data.storeName = name;
    }
    if (input.tagline !== undefined) data.tagline = cleanText(input.tagline);
    if (input.description !== undefined) data.description = cleanText(input.description);
    if (input.logoUrl !== undefined) data.logoUrl = cleanText(input.logoUrl);
    if (input.bannerUrl !== undefined) data.bannerUrl = cleanText(input.bannerUrl);
    if (input.businessCategory !== undefined) data.businessCategory = cleanText(input.businessCategory);
    if (input.contactEmail !== undefined) data.contactEmail = cleanText(input.contactEmail)?.toLowerCase() ?? null;
    if (input.contactPhone !== undefined) data.contactPhone = cleanText(input.contactPhone);
    if (input.address !== undefined) data.address = cleanText(input.address);
    if (input.city !== undefined) data.city = cleanText(input.city);
    if (input.division !== undefined) data.division = cleanText(input.division);
    if (input.district !== undefined) data.district = cleanText(input.district);
    if (input.upazila !== undefined) data.upazila = cleanText(input.upazila);
    if (input.postalCode !== undefined) data.postalCode = cleanText(input.postalCode);
    // Division/district/upazila/postcode IDs come from the public geo JSON.
    // Validate the chain so a stale or hand-edited ID cannot be saved.
    const ids = { divisionId: input.divisionId, districtId: input.districtId, upazilaId: input.upazilaId, postcodeId: input.postcodeId };
    const hasAnyId = Object.values(ids).some((value) => value !== undefined);
    if (hasAnyId) {
      const { divisions, districts, upazilas, postcodes } = await loadGeoTables();
      const division = ids.divisionId != null ? divisions.find((row) => row.id === ids.divisionId) : undefined;
      if (ids.divisionId != null && !division) throw new ConflictException("That division is not in the Bangladesh location list.");
      const district = ids.districtId != null ? districts.find((row) => row.id === ids.districtId) : undefined;
      if (ids.districtId != null && !district) throw new ConflictException("That district is not in the Bangladesh location list.");
      if (district && division && district.divisionId !== division.id) throw new ConflictException("That district is not in the chosen division.");
      const upazila = ids.upazilaId != null ? upazilas.find((row) => row.id === ids.upazilaId) : undefined;
      if (ids.upazilaId != null && !upazila) throw new ConflictException("That upazila is not in the Bangladesh location list.");
      if (upazila && district && upazila.districtId !== district.id) throw new ConflictException("That upazila is not in the chosen district.");
      const postcode = ids.postcodeId != null ? postcodes.find((row) => row.id === ids.postcodeId) : undefined;
      if (ids.postcodeId != null && !postcode) throw new ConflictException("That post office is not in the Bangladesh location list.");
      if (postcode && upazila && postcode.upazilaId !== upazila.id) throw new ConflictException("That post office is not in the chosen upazila.");
      if (division) data.division = division.name;
      if (district) data.district = district.name;
      if (upazila) data.upazila = upazila.name;
      if (postcode) data.postalCode = postcode.postcode;
      if (input.divisionId !== undefined) data.divisionId = input.divisionId;
      if (input.districtId !== undefined) data.districtId = input.districtId;
      if (input.upazilaId !== undefined) data.upazilaId = input.upazilaId;
      if (input.postcodeId !== undefined) data.postcodeId = input.postcodeId;
    }
    if (input.socialLinks !== undefined) data.socialLinks = sanitizeSocial(input.socialLinks) ?? Prisma.DbNull;
    if (input.themeColor !== undefined) data.themeColor = input.themeColor.toLowerCase();
    if (input.productLayout !== undefined) data.productLayout = input.productLayout;
    if (input.sections !== undefined) data.sections = [...new Set(input.sections)];
    if (input.isPublished !== undefined) data.isPublished = input.isPublished;

    await this.prisma.$transaction(async (tx) => {
      await lockSellerSessionForWrite(tx, seller.sessionId);
      if (input.storeSlug !== undefined && input.storeSlug !== seller.storeSlug) {
        const slug = input.storeSlug;
        if (RESERVED_SLUGS.has(slug)) throw new ConflictException("That store URL is reserved.");
        const taken = await tx.sellerProfile.findFirst({
          where: { storeSlug: slug, id: { not: seller.id } },
          select: { id: true },
        });
        const historyTaken = await tx.storeSlugHistory.findUnique({ where: { oldSlug: slug }, select: { id: true } });
        if (taken || historyTaken) throw new ConflictException("That store URL is already in use.");
        await tx.storeSlugHistory.create({ data: { sellerId: seller.id, oldSlug: seller.storeSlug } });
        data.storeSlug = slug;
      }
      await tx.sellerProfile.update({ where: { id: seller.id }, data });
    });
    return this.get(authorization);
  }

  /** In-form logo/banner upload: streams raw image bytes into the media store. */
  async uploadInline(authorization: string | undefined, request: Request) {
    const seller = await this.auth.seller(authorization);
    return this.mediaAssets.directUpload(authorization, request, "SELLER_STORE", seller.id);
  }

  async uploadMedia(authorization: string | undefined, input: StoreMediaDto) {
    const seller = await this.auth.seller(authorization);
    const base64 = input.dataBase64.includes(",") ? input.dataBase64.slice(input.dataBase64.indexOf(",") + 1) : input.dataBase64;
    let buffer: Buffer;
    try {
      buffer = Buffer.from(base64, "base64");
    } catch {
      throw new ConflictException("The image payload could not be decoded.");
    }
    if (!buffer.length || buffer.length > MAX_LOGO_BYTES) throw new ConflictException("Use an image up to 5 MB.");
    if (!imageSignatureMatches(buffer, input.contentType)) throw new ConflictException("That file is not a valid JPEG, PNG, WebP or AVIF image.");
    const extension = EXTENSIONS[input.contentType];
    const storageKey = `stores/${seller.id}/${input.kind}-${randomUUID()}.${extension}`;
    // The shared storage service writes to local disk, Supabase Storage or
    // S3/R2. Store logo and banner uploads no longer fail in R2 mode.
    await recheckSessionForWrite(this.prisma, seller.sessionId, { role: "SELLER" });
    await this.mediaSweep.putObject(storageKey, buffer, input.contentType);
    return { url: publicMediaUrl(storageKey), kind: input.kind };
  }

  async policies(authorization?: string) {
    const sellerId = await this.sellerId(authorization);
    return this.prisma.storePolicy.findMany({ where: { sellerId }, orderBy: { type: "asc" } });
  }

  async upsertPolicies(authorization: string | undefined, input: StorePoliciesDto) {
    const seller = await this.auth.seller(authorization);
    const sellerId = seller.id;
    for (const policy of input.policies) {
      if (!STORE_POLICY_TYPES.includes(policy.type)) throw new ConflictException("Unknown policy type.");
      if (!policy.content.trim()) throw new ConflictException(`Write the ${policy.type.toLowerCase().replaceAll("_", " ")} policy before saving.`);
    }
    await this.prisma.$transaction(async (tx) => {
      await lockSellerSessionForWrite(tx, seller.sessionId);
      for (const policy of input.policies) {
        await tx.storePolicy.upsert({
          where: { sellerId_type: { sellerId, type: policy.type as StorePolicyType } },
          create: { sellerId, type: policy.type as StorePolicyType, content: policy.content.trim(), isActive: policy.isActive ?? true },
          update: { content: policy.content.trim(), isActive: policy.isActive ?? true },
        });
      }
    });
    return this.policies(authorization);
  }

  async verification(authorization?: string) {
    const sellerId = await this.sellerId(authorization);
    const [latest, history] = await Promise.all([
      this.prisma.storeVerification.findFirst({ where: { sellerId }, orderBy: { submittedAt: "desc" } }),
      this.prisma.storeVerification.findMany({ where: { sellerId }, orderBy: { submittedAt: "desc" }, take: 10 }),
    ]);
    return { latest, history };
  }

  async submitVerification(authorization: string | undefined, input: StoreVerificationDto) {
    const sellerId = await this.sellerId(authorization);
    const pending = await this.prisma.storeVerification.findFirst({ where: { sellerId, status: "PENDING" }, select: { id: true } });
    if (pending) throw new ConflictException("A verification request is already waiting for Admin review.");
    const verification = await this.sellerWrite(authorization, (tx, id) =>
      tx.storeVerification.create({
        data: {
          sellerId: id,
          businessName: input.businessName.trim(),
          businessType: input.businessType.trim(),
          documentUrl: cleanText(input.documentUrl),
          note: cleanText(input.note),
        },
      }),
    );
    return { verification, message: "Verification submitted. Admin review usually takes 1–3 business days." };
  }

  private async ownedProductIds(sellerId: string, productIds: string[] | undefined) {
    if (!productIds?.length) return [];
    const unique = [...new Set(productIds)].slice(0, 24);
    const owned = await this.prisma.product.findMany({ where: { id: { in: unique }, sellerId }, select: { id: true } });
    if (owned.length !== unique.length) throw new ConflictException("A collection can only contain products from your own store.");
    return unique;
  }

  async collections(authorization?: string) {
    const sellerId = await this.sellerId(authorization);
    const collections = await this.prisma.storeCollection.findMany({
      where: { sellerId },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
      include: {
        items: {
          orderBy: { sortOrder: "asc" },
          include: {
            product: {
              select: {
                id: true, nameEn: true, slug: true, pricePaisa: true, status: true,
                images: { where: { status: "APPROVED" }, orderBy: { sortOrder: "asc" }, take: 1, select: { storageKey: true } },
              },
            },
          },
        },
      },
    });
    return collections.map((collection) => ({
      ...collection,
      items: collection.items.map((item) => ({
        ...item,
        product: {
          ...item.product,
          pricePaisa: item.product.pricePaisa.toString(),
          imageUrl: item.product.images[0] ? publicMediaUrl(item.product.images[0].storageKey) : null,
        },
      })),
    }));
  }

  private async uniqueCollectionSlug(sellerId: string, candidate: string, excludeId?: string) {
    let base = slugify(candidate) || "collection";
    let slug = base;
    let suffix = 2;
    while (await this.prisma.storeCollection.findFirst({ where: { sellerId, slug, ...(excludeId ? { id: { not: excludeId } } : {}) }, select: { id: true } })) {
      base = base.slice(0, 70);
      slug = `${base}-${suffix++}`;
    }
    return slug;
  }

  async createCollection(authorization: string | undefined, input: StoreCollectionDto) {
    const sellerId = await this.sellerId(authorization);
    const productIds = await this.ownedProductIds(sellerId, input.productIds);
    const slug = await this.uniqueCollectionSlug(sellerId, input.slug || input.title);
    await this.sellerWrite(authorization, (tx, id) =>
      tx.storeCollection.create({
        data: {
          sellerId: id, title: input.title.trim(), slug,
          description: cleanText(input.description),
          isActive: input.isActive ?? true,
          sortOrder: input.sortOrder ?? 0,
          items: { create: productIds.map((productId, index) => ({ productId, sortOrder: index })) },
        },
      }),
    );
    return this.collections(authorization);
  }

  async updateCollection(authorization: string | undefined, id: string, input: StoreCollectionDto) {
    const seller = await this.auth.seller(authorization);
    const sellerId = seller.id;
    const existing = await this.prisma.storeCollection.findFirst({ where: { id, sellerId } });
    if (!existing) throw new NotFoundException("Collection not found.");
    const productIds = input.productIds === undefined ? undefined : await this.ownedProductIds(sellerId, input.productIds);
    await this.prisma.$transaction(async (tx) => {
      await lockSellerSessionForWrite(tx, seller.sessionId);
      await tx.storeCollection.update({
        where: { id: existing.id },
        data: {
          title: input.title.trim(),
          description: cleanText(input.description),
          isActive: input.isActive ?? existing.isActive,
          sortOrder: input.sortOrder ?? existing.sortOrder,
        },
      });
      if (productIds) {
        await tx.storeCollectionItem.deleteMany({ where: { collectionId: existing.id } });
        if (productIds.length) {
          await tx.storeCollectionItem.createMany({
            data: productIds.map((productId, index) => ({ collectionId: existing.id, productId, sortOrder: index })),
          });
        }
      }
    });
    return this.collections(authorization);
  }

  async deleteCollection(authorization: string | undefined, id: string) {
    const sellerId = await this.sellerId(authorization);
    const deleted = await this.sellerWrite(authorization, (tx, sid) => tx.storeCollection.deleteMany({ where: { id, sellerId: sid } }));
    if (!deleted.count) throw new NotFoundException("Collection not found.");
    return { message: "Collection deleted." };
  }

  async announcements(authorization?: string) {
    const sellerId = await this.sellerId(authorization);
    return this.prisma.storeAnnouncement.findMany({
      where: { sellerId },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
  }

  private announcementStatus(input: StoreAnnouncementDto) {
    const status = (input.status ?? "PUBLISHED") as StoreAnnouncementStatus;
    return {
      status,
      publishedAt: status === "PUBLISHED" ? new Date() : null,
      expiresAt: input.expiresAt ? parsePlatformDateTime(input.expiresAt) : null,
    };
  }

  async createAnnouncement(authorization: string | undefined, input: StoreAnnouncementDto) {
    const sellerId = await this.sellerId(authorization);
    const announcement = await this.sellerWrite(authorization, (tx, id) =>
      tx.storeAnnouncement.create({
        data: { sellerId: id, title: input.title.trim(), body: input.body.trim(), ...this.announcementStatus(input) },
      }),
    );
    return announcement;
  }

  async updateAnnouncement(authorization: string | undefined, id: string, input: StoreAnnouncementDto) {
    const sellerId = await this.sellerId(authorization);
    const existing = await this.prisma.storeAnnouncement.findFirst({ where: { id, sellerId }, select: { id: true } });
    if (!existing) throw new NotFoundException("Announcement not found.");
    return this.sellerWrite(authorization, (tx) =>
      tx.storeAnnouncement.update({
        where: { id },
        data: { title: input.title.trim(), body: input.body.trim(), ...this.announcementStatus(input) },
      }),
    );
  }

  async deleteAnnouncement(authorization: string | undefined, id: string) {
    const sellerId = await this.sellerId(authorization);
    const deleted = await this.sellerWrite(authorization, (tx, sid) => tx.storeAnnouncement.deleteMany({ where: { id, sellerId: sid } }));
    if (!deleted.count) throw new NotFoundException("Announcement not found.");
    return { message: "Announcement deleted." };
  }

  async reviews(authorization?: string) {
    const sellerId = await this.sellerId(authorization);
    const reviews = await this.prisma.productReview.findMany({
      where: { product: { sellerId }, status: "PUBLISHED" },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        user: { select: { name: true } },
        product: { select: { id: true, nameEn: true, slug: true } },
        storeReply: true,
      },
    });
    return {
      reviews: reviews.map((review) => ({
        id: review.id,
        rating: review.rating,
        title: review.title,
        body: review.body,
        createdAt: review.createdAt,
        verifiedPurchaseAt: review.verifiedPurchaseAt,
        customerName: review.user.name?.trim() || "ANAN customer",
        product: review.product,
        reply: review.storeReply,
      })),
    };
  }

  async replyToReview(authorization: string | undefined, reviewId: string, input: StoreReplyDto) {
    const sellerId = await this.sellerId(authorization);
    const review = await this.prisma.productReview.findFirst({
      where: { id: reviewId, product: { sellerId } },
      select: { id: true },
    });
    if (!review) throw new NotFoundException("Review not found in your store.");
    const reply = await this.sellerWrite(authorization, (tx, id) =>
      tx.storeReviewReply.upsert({
        where: { reviewId },
        create: { reviewId, sellerId: id, body: input.body.trim() },
        update: { body: input.body.trim() },
      }),
    );
    return { reply, message: "Reply published." };
  }

  async deleteReply(authorization: string | undefined, reviewId: string) {
    const sellerId = await this.sellerId(authorization);
    const deleted = await this.sellerWrite(authorization, (tx, sid) => tx.storeReviewReply.deleteMany({ where: { reviewId, sellerId: sid } }));
    if (!deleted.count) throw new NotFoundException("Reply not found.");
    return { message: "Reply removed." };
  }

  async followers(authorization?: string) {
    const sellerId = await this.sellerId(authorization);
    const [count, recent] = await Promise.all([
      this.prisma.storeFollower.count({ where: { sellerId } }),
      this.prisma.storeFollower.findMany({
        where: { sellerId },
        orderBy: { createdAt: "desc" },
        take: 20,
        include: { user: { select: { name: true, createdAt: true } } },
      }),
    ]);
    return {
      count,
      followers: recent.map((row) => ({
        id: row.id,
        name: row.user.name?.trim() || "ANAN customer",
        followedAt: row.createdAt,
      })),
    };
  }

  async analytics(authorization?: string) {
    const sellerId = await this.sellerId(authorization);
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const [orders, items, followers, rating] = await Promise.all([
      this.prisma.sellerOrder.findMany({
        where: { sellerId, createdAt: { gte: since } },
        select: { status: true, subtotalPaisa: true, createdAt: true },
        orderBy: { createdAt: "asc" },
      }),
      this.prisma.orderItem.findMany({
        where: { sellerOrder: { sellerId }, createdAt: { gte: since } },
        select: { productId: true, productNameEn: true, quantity: true, lineTotalPaisa: true },
      }),
      this.prisma.storeFollower.count({ where: { sellerId } }),
      this.rating(sellerId),
    ]);
    const statuses: Record<string, number> = {};
    let deliveredRevenue = 0n;
    let deliveredOrders = 0;
    for (const order of orders) {
      statuses[order.status] = (statuses[order.status] ?? 0) + 1;
      if (order.status === "DELIVERED") {
        deliveredRevenue += order.subtotalPaisa;
        deliveredOrders += 1;
      }
    }
    const daily = new Map<string, { date: string; orders: number; revenuePaisa: bigint }>();
    // A seller reads this chart in Dhaka time: a 00:30 sale belongs to the new
    // day, not to the UTC day before (KI-073).
    for (let offset = 13; offset >= 0; offset -= 1) {
      const date = platformDayKey(new Date(Date.now() - offset * 24 * 60 * 60 * 1000));
      daily.set(date, { date, orders: 0, revenuePaisa: 0n });
    }
    for (const order of orders) {
      const key = platformDayKey(order.createdAt);
      const row = daily.get(key);
      if (!row) continue;
      row.orders += 1;
      if (order.status === "DELIVERED") row.revenuePaisa += order.subtotalPaisa;
    }
    const top = new Map<string, { productId: string; name: string; quantity: number; revenuePaisa: bigint }>();
    for (const item of items) {
      const row = top.get(item.productId) ?? { productId: item.productId, name: item.productNameEn, quantity: 0, revenuePaisa: 0n };
      row.quantity += item.quantity;
      row.revenuePaisa += item.lineTotalPaisa;
      top.set(item.productId, row);
    }
    return {
      rangeDays: 30,
      orders: orders.length,
      deliveredOrders,
      deliveredRevenuePaisa: deliveredRevenue.toString(),
      averageDeliveredOrderPaisa: deliveredOrders ? (deliveredRevenue / BigInt(deliveredOrders)).toString() : "0",
      statuses,
      daily: [...daily.values()].map((row) => ({ ...row, revenuePaisa: row.revenuePaisa.toString() })),
      topProducts: [...top.values()].sort((a, b) => b.quantity - a.quantity).slice(0, 5).map((row) => ({ ...row, revenuePaisa: row.revenuePaisa.toString() })),
      followers,
      rating,
      productViewsAvailable: false,
    };
  }
}
