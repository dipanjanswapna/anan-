import { AdminAccessService } from "../auth/admin-access.service";
import { ADMIN_PERMISSIONS, hasAdminPermission } from "../auth/admin-permissions";
import {
  BadRequestException, ConflictException, ForbiddenException, Injectable, Optional, Logger, NotFoundException, UnauthorizedException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { withSerializableRetry } from "../../database/serializable-retry";
import { CatalogQueryDto } from "../catalog/dto/catalog-query.dto";
import { CatalogService } from "../catalog/catalog.service";
import { CmsMediaStorageService } from "./cms-media-storage.service";
import { lockAdminSessionForWrite, recheckAdminSessionForWrite } from "../customers/customer-session";

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

export const CMS_ENTITIES = ["hero", "banners", "pages", "sections", "campaigns", "blog", "navigation", "announcements"] as const;
export type CmsEntity = (typeof CMS_ENTITIES)[number];

export const CMS_STATUSES = ["DRAFT", "REVIEW", "APPROVED", "SCHEDULED", "PUBLISHED", "ARCHIVED"] as const;
type CmsStatusValue = (typeof CMS_STATUSES)[number];

export const SECTION_TYPES = [
  "TOP_CATEGORIES", "PRODUCT_GRID", "PRODUCT_RAIL", "FLASH_SALE", "FEATURED_STORES", "SOCIAL_HIGHLIGHTS",
  "BANNER", "RICH_TEXT", "NEWSLETTER", "BLOG_HIGHLIGHTS", "CAMPAIGN", "CUSTOM",
] as const;

const BANNER_PLACEMENTS = [
  "HOMEPAGE_HERO", "HOMEPAGE_PROMO", "CATEGORY", "COLLECTION", "FLASH_SALE", "FESTIVAL", "STORE", "DIGITAL",
  "AI_SUBSCRIPTION", "GAMING", "MOBILE_APP", "FOOTER",
] as const;

const ENTITY_TYPE: Record<CmsEntity, string> = {
  hero: "HERO_SLIDE", banners: "BANNER", pages: "PAGE", sections: "SECTION",
  campaigns: "CAMPAIGN", blog: "BLOG_POST", navigation: "NAVIGATION", announcements: "ANNOUNCEMENT",
};

const TRANSLATION_FIELDS: Record<CmsEntity, string[]> = {
  hero: ["title", "subtitle", "ctaText"],
  banners: ["title", "subtitle", "ctaText"],
  pages: ["titleEn", "heroTitleEn", "heroSubtitleEn", "contentEn", "ctaText", "seoTitle", "seoDescription"],
  sections: ["headingEn", "subtitleEn"],
  campaigns: ["name", "descriptionEn", "heroTitle", "ctaText"],
  blog: ["titleEn", "excerptEn", "contentEn", "seoTitle", "seoDescription"],
  navigation: ["labelEn"],
  announcements: ["title", "message", "ctaText"],
};

type AdminContext = { userId: string; sessionId: string; canManage: boolean; canReview: boolean; canPublish: boolean };
type AnyRecord = Record<string, unknown>;

const has = (input: AnyRecord, key: string) => Object.prototype.hasOwnProperty.call(input, key);

function clean(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text ? text.slice(0, max) : null;
}

function text(input: AnyRecord, key: string, max = 500): string | null | undefined {
  return has(input, key) ? clean(input[key], max) : undefined;
}

function requiredText(input: AnyRecord, key: string, name: string, max = 500): string {
  const value = clean(input[key], max);
  if (!value) throw new BadRequestException(`${name} is required.`);
  return value;
}

function link(input: AnyRecord, key: string, name: string): string | null | undefined {
  if (!has(input, key)) return undefined;
  const value = clean(input[key], 2000);
  if (!value) return null;
  if (!value.startsWith("/") && !/^https?:\/\//i.test(value)) {
    throw new BadRequestException(`${name} must start with / or use an http(s) URL.`);
  }
  return value;
}

function number(input: AnyRecord, key: string, min: number, max: number): number | undefined {
  if (!has(input, key) || input[key] === "" || input[key] === null) return undefined;
  const value = Number(input[key]);
  if (!Number.isFinite(value)) throw new BadRequestException(`${key} must be a number.`);
  return Math.max(min, Math.min(max, Math.round(value)));
}

function flag(input: AnyRecord, key: string): boolean | undefined {
  if (!has(input, key)) return undefined;
  return input[key] === true || input[key] === "true" || input[key] === 1 || input[key] === "1";
}

function dateValue(input: AnyRecord, key: string): Date | null | undefined {
  if (!has(input, key)) return undefined;
  if (!input[key]) return null;
  const value = new Date(String(input[key]));
  if (Number.isNaN(value.getTime())) throw new BadRequestException(`${key} must be a valid date.`);
  return value;
}

function oneOf<T extends string>(input: AnyRecord, key: string, allowed: readonly T[], fallback?: T): T | undefined {
  if (!has(input, key)) return undefined;
  const value = String(input[key] ?? "").toUpperCase();
  if (!allowed.includes(value as T)) throw new BadRequestException(`${key} must be one of ${allowed.join(", ")}.`);
  return value as T;
}

function list(input: AnyRecord, key: string, max = 50): string[] | undefined {
  if (!has(input, key)) return undefined;
  const raw = input[key];
  const values = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(",") : [];
  return [...new Set(values.map((value) => String(value).trim()).filter(Boolean))].slice(0, max);
}

function jsonValue(input: AnyRecord, key: string): Prisma.InputJsonValue | typeof Prisma.JsonNull | undefined {
  if (!has(input, key)) return undefined;
  const raw = input[key];
  if (raw === null || raw === "" || raw === undefined) return Prisma.JsonNull;
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as Prisma.InputJsonValue;
    } catch {
      throw new BadRequestException(`${key} must be valid JSON.`);
    }
  }
  return raw as Prisma.InputJsonValue;
}

function slugValue(input: AnyRecord, key: string, required: boolean): string | undefined {
  const value = clean(input[key], 140);
  if (!value) {
    if (required) throw new BadRequestException("Slug is required.");
    return undefined;
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)) throw new BadRequestException("Slug can use lowercase letters, numbers and hyphens only.");
  return value;
}

function assertWindow(startAt: Date | null | undefined, endAt: Date | null | undefined) {
  if (startAt && endAt && endAt <= startAt) throw new BadRequestException("End date must be after the start date.");
}

function collectMediaIds(value: unknown, ids = new Set<string>()): Set<string> {
  if (typeof value === "string") {
    for (const match of value.matchAll(/\/api\/cms\/media\/([a-z0-9]+)/gi)) ids.add(match[1]);
  } else if (Array.isArray(value)) {
    value.forEach((item) => collectMediaIds(item, ids));
  } else if (value && typeof value === "object") {
    Object.values(value as AnyRecord).forEach((item) => collectMediaIds(item, ids));
  }
  return ids;
}

@Injectable()
export class CmsService {
  private readonly logger = new Logger(CmsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
    private readonly storage: CmsMediaStorageService,
    @Optional() private readonly access?: AdminAccessService,
  ) {}

  private adminAccess(): AdminAccessService {
    return this.access ?? new AdminAccessService(this.prisma);
  }

  // -------------------------------------------------------------------------
  // Access control
  // -------------------------------------------------------------------------

  private async adminContext(authorization?: string): Promise<AdminContext> {
    const actor = await this.adminAccess().anyOf(authorization, ADMIN_PERMISSIONS.CONTENT_MANAGE);
    const has = (name: (typeof ADMIN_PERMISSIONS)[keyof typeof ADMIN_PERMISSIONS]) => hasAdminPermission(actor, name);
    return {
      userId: actor.id,
      sessionId: actor.sessionId,
      canManage: has(ADMIN_PERMISSIONS.CONTENT_MANAGE),
      canReview: has(ADMIN_PERMISSIONS.CONTENT_MANAGE),
      canPublish: hasAdminPermission(actor, ADMIN_PERMISSIONS.CONTENT_MANAGE),
    };
  }

  private assertCanEdit(context: AdminContext) {
    if (!context.canManage && !context.canReview && !context.canPublish) throw new ForbiddenException("Content editing permission is required.");
  }

  /** In-transaction re-check: a session revoked (or permission removed) after
   * the upfront adminContext check must not finish the write. */
  private async guardWrite(tx: Parameters<typeof lockAdminSessionForWrite>[0], context: AdminContext) {
    await lockAdminSessionForWrite(tx, context.sessionId, ADMIN_PERMISSIONS.CONTENT_MANAGE);
  }

  /** Pre-send re-check for external storage writes that cannot share the DB tx. */
  private async recheckWrite(context: AdminContext) {
    await recheckAdminSessionForWrite(this.prisma, context.sessionId, ADMIN_PERMISSIONS.CONTENT_MANAGE);
  }

  private assertStatusPermission(status: CmsStatusValue, context: AdminContext) {
    if ((status === "PUBLISHED" || status === "SCHEDULED") && !context.canPublish) {
      throw new ForbiddenException("CMS_PUBLISH permission is required to publish or schedule content.");
    }
    if (status === "APPROVED" && !context.canReview && !context.canPublish) {
      throw new ForbiddenException("CMS_REVIEW permission is required to approve content.");
    }
  }

  private async audit(actorUserId: string | null, action: string, entityType: string, entityId: string, metadata?: AnyRecord, client: any = this.prisma) {
    await client.cmsAuditLog.create({
      data: { actorId: actorUserId ?? undefined, action, entityType, entityId, metadata: (metadata ?? undefined) as Prisma.InputJsonValue | undefined },
    }).catch(() => undefined);
  }

  private model(entity: CmsEntity, client: any = this.prisma) {
    const models: Record<CmsEntity, unknown> = {
      hero: client.cmsHeroSlide,
      banners: client.cmsBanner,
      pages: client.cmsPage,
      sections: client.cmsPageSection,
      campaigns: client.cmsCampaign,
      blog: client.cmsBlogPost,
      navigation: client.cmsNavigation,
      announcements: client.cmsAnnouncement,
    };
    return models[entity] as {
      findMany: (args?: unknown) => Promise<AnyRecord[]>;
      findUnique: (args: unknown) => Promise<AnyRecord | null>;
      create: (args: unknown) => Promise<AnyRecord>;
      update: (args: unknown) => Promise<AnyRecord>;
      delete: (args: unknown) => Promise<AnyRecord>;
      count: (args?: unknown) => Promise<number>;
      groupBy: (args: unknown) => Promise<Array<{ status: string; _count: { id: number } }>>;
      updateMany: (args: unknown) => Promise<{ count: number }>;
    };
  }

  private assertEntity(value: string): CmsEntity {
    if (!CMS_ENTITIES.includes(value as CmsEntity)) throw new NotFoundException("Unknown CMS content type.");
    return value as CmsEntity;
  }

  // -------------------------------------------------------------------------
  // Content input normalisation
  // -------------------------------------------------------------------------

  private sanitize(entity: CmsEntity, input: AnyRecord, creating: boolean): AnyRecord {
    const data: AnyRecord = {};
    const set = (value: unknown) => {
      if (value !== undefined) return value;
      return undefined;
    };
    const assign = (key: string, value: unknown) => {
      const resolved = set(value);
      if (resolved !== undefined) data[key] = resolved;
    };

    if (entity === "hero") {
      if (creating) data.title = clean(input.title, 160) ?? "";
      else assign("title", text(input, "title", 160));
      if (creating && !clean(input.desktopImageUrl, 2000)) throw new BadRequestException("Desktop image is required.");
      assign("desktopImageUrl", link(input, "desktopImageUrl", "Desktop image"));
      assign("subtitle", text(input, "subtitle", 300));
      assign("mobileImageUrl", link(input, "mobileImageUrl", "Mobile image"));
      assign("backgroundVideoUrl", link(input, "backgroundVideoUrl", "Background video"));
      assign("ctaText", text(input, "ctaText", 60));
      assign("ctaUrl", link(input, "ctaUrl", "CTA link"));
      assign("sortOrder", number(input, "sortOrder", 0, 999));
      assign("autoplayMs", number(input, "autoplayMs", 1000, 20000));
      assign("device", oneOf(input, "device", ["ALL", "DESKTOP", "MOBILE"] as const));
      assign("locale", oneOf(input, "locale", ["EN", "BN"] as const)?.toLowerCase());
      assign("audience", oneOf(input, "audience", ["ALL", "GUESTS", "CUSTOMERS"] as const));
      assign("startAt", dateValue(input, "startAt"));
      assign("endAt", dateValue(input, "endAt"));
    }

    if (entity === "banners") {
      if (creating) data.name = requiredText(input, "name", "Banner name", 120);
      else assign("name", text(input, "name", 120));
      if (creating && !clean(input.imageUrl, 2000)) throw new BadRequestException("Banner image is required.");
      assign("imageUrl", link(input, "imageUrl", "Banner image"));
      assign("placement", oneOf(input, "placement", BANNER_PLACEMENTS));
      assign("title", text(input, "title", 160));
      assign("subtitle", text(input, "subtitle", 300));
      assign("mobileImageUrl", link(input, "mobileImageUrl", "Mobile image"));
      assign("ctaText", text(input, "ctaText", 60));
      assign("ctaUrl", link(input, "ctaUrl", "CTA link"));
      assign("sortOrder", number(input, "sortOrder", 0, 999));
      assign("device", oneOf(input, "device", ["ALL", "DESKTOP", "MOBILE"] as const));
      assign("locale", oneOf(input, "locale", ["EN", "BN"] as const)?.toLowerCase());
      assign("audience", oneOf(input, "audience", ["ALL", "GUESTS", "CUSTOMERS"] as const));
      assign("isVisible", flag(input, "isVisible"));
      assign("startAt", dateValue(input, "startAt"));
      assign("endAt", dateValue(input, "endAt"));
    }

    if (entity === "pages") {
      if (creating) data.titleEn = requiredText(input, "titleEn", "Page title", 160);
      else assign("titleEn", text(input, "titleEn", 160));
      if (creating) data.slug = slugValue(input, "slug", true);
      else assign("slug", slugValue(input, "slug", false));
      assign("titleBn", text(input, "titleBn", 160));
      assign("pageType", oneOf(input, "pageType", ["PAGE", "LANDING", "LEGAL", "HELP", "SYSTEM"] as const));
      assign("template", oneOf(input, "template", ["STANDARD", "WIDE", "LANDING"] as const)?.toLowerCase());
      assign("heroTitleEn", text(input, "heroTitleEn", 180));
      assign("heroTitleBn", text(input, "heroTitleBn", 180));
      assign("heroSubtitleEn", text(input, "heroSubtitleEn", 400));
      assign("heroSubtitleBn", text(input, "heroSubtitleBn", 400));
      assign("heroImageUrl", link(input, "heroImageUrl", "Hero image"));
      assign("heroVideoUrl", link(input, "heroVideoUrl", "Hero video"));
      assign("ctaText", text(input, "ctaText", 60));
      assign("ctaUrl", link(input, "ctaUrl", "CTA link"));
      assign("contentEn", text(input, "contentEn", 60000));
      assign("contentBn", text(input, "contentBn", 60000));
      assign("seoTitle", text(input, "seoTitle", 180));
      assign("seoDescription", text(input, "seoDescription", 320));
      assign("canonicalUrl", link(input, "canonicalUrl", "Canonical URL"));
      assign("ogImageUrl", link(input, "ogImageUrl", "Social image"));
      assign("robotsIndex", flag(input, "robotsIndex"));
      assign("includeInSitemap", flag(input, "includeInSitemap"));
      assign("isVisible", flag(input, "isVisible"));
      assign("sortOrder", number(input, "sortOrder", 0, 999));
      assign("locale", oneOf(input, "locale", ["EN", "BN"] as const)?.toLowerCase());
      assign("startAt", dateValue(input, "startAt"));
      assign("endAt", dateValue(input, "endAt"));
    }

    if (entity === "sections") {
      if (creating) data.sectionType = oneOf(input, "sectionType", SECTION_TYPES) ?? "PRODUCT_RAIL";
      else assign("sectionType", oneOf(input, "sectionType", SECTION_TYPES));
      assign("surface", oneOf(input, "surface", ["HOMEPAGE", "PAGE"] as const));
      assign("pageId", text(input, "pageId", 64));
      assign("templateKey", text(input, "templateKey", 80));
      assign("headingEn", text(input, "headingEn", 160));
      assign("headingBn", text(input, "headingBn", 160));
      assign("subtitleEn", text(input, "subtitleEn", 300));
      assign("subtitleBn", text(input, "subtitleBn", 300));
      assign("background", text(input, "background", 120));
      assign("layoutStyle", text(input, "layoutStyle", 40));
      assign("content", jsonValue(input, "content"));
      assign("config", jsonValue(input, "config"));
      assign("sortOrder", number(input, "sortOrder", 0, 999));
      assign("device", oneOf(input, "device", ["ALL", "DESKTOP", "MOBILE"] as const));
      assign("locale", oneOf(input, "locale", ["EN", "BN"] as const)?.toLowerCase());
      assign("isVisible", flag(input, "isVisible"));
      assign("startAt", dateValue(input, "startAt"));
      assign("endAt", dateValue(input, "endAt"));
    }

    if (entity === "campaigns") {
      if (creating) data.name = requiredText(input, "name", "Campaign name", 140);
      else assign("name", text(input, "name", 140));
      if (creating) data.slug = slugValue(input, "slug", true);
      else assign("slug", slugValue(input, "slug", false));
      assign("descriptionEn", text(input, "descriptionEn", 2000));
      assign("descriptionBn", text(input, "descriptionBn", 2000));
      assign("imageUrl", link(input, "imageUrl", "Campaign image"));
      assign("bannerUrl", link(input, "bannerUrl", "Campaign banner"));
      assign("landingUrl", link(input, "landingUrl", "Landing page"));
      assign("heroTitle", text(input, "heroTitle", 180));
      assign("ctaText", text(input, "ctaText", 60));
      assign("ctaUrl", link(input, "ctaUrl", "CTA link"));
      assign("featuredCategoryIds", list(input, "featuredCategoryIds", 24));
      assign("featuredProductIds", list(input, "featuredProductIds", 24));
      assign("locale", oneOf(input, "locale", ["EN", "BN"] as const)?.toLowerCase());
      assign("isVisible", flag(input, "isVisible"));
      assign("sortOrder", number(input, "sortOrder", 0, 999));
      assign("startAt", dateValue(input, "startAt"));
      assign("endAt", dateValue(input, "endAt"));
    }

    if (entity === "blog") {
      if (creating) data.titleEn = requiredText(input, "titleEn", "Post title", 180);
      else assign("titleEn", text(input, "titleEn", 180));
      if (creating) data.slug = slugValue(input, "slug", true);
      else assign("slug", slugValue(input, "slug", false));
      assign("titleBn", text(input, "titleBn", 180));
      assign("excerptEn", text(input, "excerptEn", 600));
      assign("excerptBn", text(input, "excerptBn", 600));
      assign("contentEn", text(input, "contentEn", 60000));
      assign("contentBn", text(input, "contentBn", 60000));
      assign("featuredImageUrl", link(input, "featuredImageUrl", "Featured image"));
      assign("authorName", text(input, "authorName", 80));
      assign("authorAvatarUrl", link(input, "authorAvatarUrl", "Author image"));
      assign("authorBio", text(input, "authorBio", 400));
      assign("category", text(input, "category", 80));
      assign("tags", list(input, "tags", 20));
      assign("readingMinutes", number(input, "readingMinutes", 1, 60));
      assign("seoTitle", text(input, "seoTitle", 180));
      assign("seoDescription", text(input, "seoDescription", 320));
      assign("ogImageUrl", link(input, "ogImageUrl", "Social image"));
      assign("locale", oneOf(input, "locale", ["EN", "BN"] as const)?.toLowerCase());
      assign("isVisible", flag(input, "isVisible"));
      assign("startAt", dateValue(input, "startAt"));
      assign("endAt", dateValue(input, "endAt"));
    }

    if (entity === "navigation") {
      if (creating) data.labelEn = requiredText(input, "labelEn", "Link label", 80);
      else assign("labelEn", text(input, "labelEn", 80));
      if (creating) data.href = link(input, "href", "Link URL") ?? "";
      else assign("href", link(input, "href", "Link URL"));
      assign("location", oneOf(input, "location", ["HEADER", "FOOTER", "FOOTER_LEGAL", "MOBILE"] as const));
      assign("groupLabel", text(input, "groupLabel", 80));
      assign("labelBn", text(input, "labelBn", 80));
      assign("parentId", text(input, "parentId", 64));
      assign("sortOrder", number(input, "sortOrder", 0, 999));
      assign("isVisible", flag(input, "isVisible"));
      assign("openInNewTab", flag(input, "openInNewTab"));
    }

    if (entity === "announcements") {
      if (creating) data.title = requiredText(input, "title", "Announcement title", 140);
      else assign("title", text(input, "title", 140));
      if (creating) data.message = requiredText(input, "message", "Announcement message", 400);
      else assign("message", text(input, "message", 400));
      assign("kind", oneOf(input, "kind", ["BAR", "POPUP", "MODAL", "MAINTENANCE", "COOKIE", "APP_UPDATE", "SHIPPING"] as const));
      assign("ctaText", text(input, "ctaText", 60));
      assign("ctaUrl", link(input, "ctaUrl", "CTA link"));
      assign("audience", oneOf(input, "audience", ["ALL", "GUESTS", "CUSTOMERS", "SELLERS"] as const));
      assign("frequency", oneOf(input, "frequency", ["ONCE", "SESSION", "ALWAYS"] as const));
      assign("device", oneOf(input, "device", ["ALL", "DESKTOP", "MOBILE"] as const));
      assign("locale", oneOf(input, "locale", ["EN", "BN"] as const)?.toLowerCase());
      assign("backgroundColor", text(input, "backgroundColor", 20));
      assign("textColor", text(input, "textColor", 20));
      assign("dismissible", flag(input, "dismissible"));
      assign("isVisible", flag(input, "isVisible"));
      assign("sortOrder", number(input, "sortOrder", 0, 999));
      assign("startAt", dateValue(input, "startAt"));
      assign("endAt", dateValue(input, "endAt"));
    }

    if (has(input, "status")) {
      const status = oneOf(input, "status", CMS_STATUSES);
      if (status) data.status = status;
    }
    return data;
  }

  private publicationFields(entity: CmsEntity, status: CmsStatusValue, actorUserId: string): AnyRecord {
    if (entity === "navigation") return { status };
    // `CmsHeroSlide` keeps the original `approvedByUserId` column (it has no
    // `User` relation); the other CMS tables were renamed to `approvedById` by
    // 20261201140000_schema_drift_alignment. The caller passes this object to
    // `update({ data })` through a dynamic record, so a wrong key here is a
    // runtime Prisma error rather than a compile error — keep both in sync with
    // the schema and cover them in cms.service.spec.ts.
    const approvedByField = entity === "hero" ? "approvedByUserId" : "approvedById";
    if (status === "PUBLISHED") return { status, publishedAt: new Date(), [approvedByField]: actorUserId };
    if (status === "APPROVED") return { status, [approvedByField]: actorUserId };
    return { status };
  }

  // -------------------------------------------------------------------------
  // Admin content CRUD
  // -------------------------------------------------------------------------

  async adminOverview(authorization?: string) {
    await this.adminContext(authorization);
    const [counts, media, recentAudit, analytics] = await Promise.all([
      Promise.all(CMS_ENTITIES.map(async (entity) => {
        const grouped = await this.model(entity).groupBy({ by: ["status"], _count: { id: true } });
        const statuses: Record<string, number> = {};
        for (const status of CMS_STATUSES) statuses[status] = 0;
        grouped.forEach((row) => { statuses[row.status] = row._count.id; });
        return { entity, total: Object.values(statuses).reduce((sum, value) => sum + value, 0), statuses };
      })),
      this.prisma.cmsMediaAsset.aggregate({ where: { archivedAt: null }, _count: { id: true }, _sum: { sizeBytes: true } }),
      this.prisma.cmsAuditLog.findMany({ orderBy: { createdAt: "desc" }, take: 15 }),
      this.analyticsSnapshot(30),
    ]);
    return {
      counts,
      media: { assets: media._count.id, bytes: media._sum.sizeBytes ?? 0, pendingApproval: analytics.mediaPendingApproval ?? 0 },
      recentAudit,
      analytics,
    };
  }

  async listContent(authorization: string | undefined, rawEntity: string, query: { status?: string; q?: string; surface?: string; pageId?: string } = {}) {
    await this.adminContext(authorization);
    const entity = this.assertEntity(rawEntity);
    const where: AnyRecord = {};
    if (query.status && query.status !== "ALL") where.status = query.status.toUpperCase();
    if (entity === "sections" && query.surface) where.surface = query.surface.toUpperCase();
    if (entity === "sections" && query.pageId) where.pageId = query.pageId;
    const searchFields: Record<CmsEntity, string[]> = {
      hero: ["title", "subtitle"], banners: ["name", "title", "placement"], pages: ["titleEn", "slug"],
      sections: ["headingEn", "sectionType"], campaigns: ["name", "slug"], blog: ["titleEn", "slug"],
      navigation: ["labelEn", "href", "groupLabel"], announcements: ["title", "message", "kind"],
    };
    if (query.q?.trim()) {
      const q = query.q.trim();
      where.OR = searchFields[entity].map((field) => ({ [field]: { contains: q, mode: "insensitive" } }));
    }
    const orderBy: unknown = entity === "blog"
      ? [{ publishedAt: "desc" }, { updatedAt: "desc" }]
      : [{ sortOrder: "asc" }, { updatedAt: "desc" }];
    return this.model(entity).findMany({ where, orderBy, take: 300 });
  }

  async getContent(authorization: string | undefined, rawEntity: string, id: string) {
    await this.adminContext(authorization);
    const entity = this.assertEntity(rawEntity);
    const record = await this.model(entity).findUnique({ where: { id } });
    if (!record) throw new NotFoundException("Content not found.");
    const translations = await this.prisma.cmsTranslation.findMany({ where: { entityType: ENTITY_TYPE[entity], entityId: id } });
    const revisions = await this.prisma.cmsRevision.count({ where: { entityType: ENTITY_TYPE[entity], entityId: id } });
    return { ...record, translations, revisionCount: revisions };
  }

  async createContent(authorization: string | undefined, rawEntity: string, input: AnyRecord) {
    const context = await this.adminContext(authorization);
    this.assertCanEdit(context);
    const entity = this.assertEntity(rawEntity);
    const data = this.sanitize(entity, input ?? {}, true);
    const status = (data.status as CmsStatusValue | undefined) ?? "DRAFT";
    this.assertStatusPermission(status, context);
    if (status === "SCHEDULED" && !data.startAt) throw new BadRequestException("A scheduled item needs a start date.");
    Object.assign(data, this.publicationFields(entity, status, context.userId));
    assertWindow(data.startAt as Date | null | undefined, data.endAt as Date | null | undefined);
    if (entity === "sections" && data.surface === "PAGE" && !data.pageId) throw new BadRequestException("Page sections need a page.");
    const record = await withSerializableRetry(this.prisma, async (tx) => {
      await this.guardWrite(tx, context);
      const created = await this.model(entity, tx).create({ data: data as never }).catch((error: unknown) => this.rethrowUnique(error, entity));
      await this.snapshotInTx(tx, entity, String(created.id), created, context.userId, "Created");
      await this.syncUsage(entity, String(created.id), data, tx);
      await this.syncTranslations(entity, String(created.id), input, tx);
      await this.audit(context.userId, "CMS_CREATE", ENTITY_TYPE[entity], String(created.id), { status }, tx);
      return created;
    });
    return record;
  }

  async updateContent(authorization: string | undefined, rawEntity: string, id: string, input: AnyRecord) {
    const context = await this.adminContext(authorization);
    this.assertCanEdit(context);
    const entity = this.assertEntity(rawEntity);
    const existing = await this.model(entity).findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Content not found.");
    const data = this.sanitize(entity, input ?? {}, false);
    if (!Object.keys(data).length) throw new BadRequestException("Nothing to update.");
    if (data.status) this.assertStatusPermission(data.status as CmsStatusValue, context);
    if (data.status === "SCHEDULED" && !data.startAt && !existing.startAt) throw new BadRequestException("A scheduled item needs a start date.");
    if (data.status) Object.assign(data, this.publicationFields(entity, data.status as CmsStatusValue, context.userId));
    assertWindow(
      (data.startAt as Date | null | undefined) ?? (existing.startAt as Date | null | undefined),
      (data.endAt as Date | null | undefined) ?? (existing.endAt as Date | null | undefined),
    );
    const record = await withSerializableRetry(this.prisma, async (tx) => {
      await this.guardWrite(tx, context);
      await this.snapshotInTx(tx, entity, id, existing, context.userId, "Before edit");
      const updated = await this.model(entity, tx).update({ where: { id }, data: data as never }).catch((error: unknown) => this.rethrowUnique(error, entity));
      await this.syncUsage(entity, id, data, tx);
      await this.syncTranslations(entity, id, input, tx);
      await this.audit(context.userId, "CMS_UPDATE", ENTITY_TYPE[entity], id, { fields: Object.keys(data) }, tx);
      return updated;
    });
    return record;
  }

  async deleteContent(authorization: string | undefined, rawEntity: string, id: string) {
    const context = await this.adminContext(authorization);
    this.assertCanEdit(context);
    const entity = this.assertEntity(rawEntity);
    const existing = await this.model(entity).findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Content not found.");
    if (existing.status === "DRAFT") {
      await this.prisma.$transaction(async (tx) => {
        await this.guardWrite(tx, context);
        await this.model(entity, tx).delete({ where: { id } });
        await tx.cmsMediaUsage.deleteMany({ where: { entityType: ENTITY_TYPE[entity], entityId: id } });
        await tx.cmsTranslation.deleteMany({ where: { entityType: ENTITY_TYPE[entity], entityId: id } });
        await this.audit(context.userId, "CMS_DELETE", ENTITY_TYPE[entity], id, undefined, tx);
      });
      return { deleted: true };
    }
    this.assertStatusPermission("ARCHIVED", context);
    await withSerializableRetry(this.prisma, async (tx) => {
      await this.guardWrite(tx, context);
      await this.snapshotInTx(tx, entity, id, existing, context.userId, "Before archive");
      await this.model(entity, tx).update({ where: { id }, data: { status: "ARCHIVED" } });
      await this.audit(context.userId, "CMS_ARCHIVE", ENTITY_TYPE[entity], id, undefined, tx);
    });
    return { archived: true };
  }

  async transition(authorization: string | undefined, rawEntity: string, id: string, action: string, input: AnyRecord = {}) {
    const context = await this.adminContext(authorization);
    this.assertCanEdit(context);
    const entity = this.assertEntity(rawEntity);
    const existing = await this.model(entity).findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Content not found.");
    const actions: Record<string, CmsStatusValue> = {
      submit: "REVIEW", approve: "APPROVED", publish: "PUBLISHED",
      schedule: "SCHEDULED", archive: "ARCHIVED", restore: "DRAFT", unpublish: "ARCHIVED",
    };
    const status = actions[action];
    if (!status) throw new BadRequestException("Unknown workflow action.");
    this.assertStatusPermission(status, context);
    if (action === "schedule" && !(input.startAt ?? existing.startAt)) throw new BadRequestException("Pick the start date to schedule this content.");
    const data: AnyRecord = this.publicationFields(entity, status, context.userId);
    if (data.publishedAt && existing.publishedAt) data.publishedAt = existing.publishedAt;
    if (action === "schedule") data.startAt = dateValue(input, "startAt") ?? existing.startAt;
    if (status !== "PUBLISHED" && status !== "SCHEDULED") delete data.publishedAt;
    const record = await withSerializableRetry(this.prisma, async (tx) => {
      await this.guardWrite(tx, context);
      await this.snapshotInTx(tx, entity, id, existing, context.userId, `Before ${action}`);
      const updated = await this.model(entity, tx).update({ where: { id }, data: data as never });
      await this.audit(context.userId, `CMS_${action.toUpperCase()}`, ENTITY_TYPE[entity], id, { notes: clean(input.notes, 500) }, tx);
      return updated;
    });
    return record;
  }

  async listRevisions(authorization: string | undefined, rawEntity: string, id: string) {
    await this.adminContext(authorization);
    const entity = this.assertEntity(rawEntity);
    return this.prisma.cmsRevision.findMany({
      where: { entityType: ENTITY_TYPE[entity], entityId: id },
      orderBy: { revision: "desc" }, take: 50,
    });
  }

  async restoreRevision(authorization: string | undefined, rawEntity: string, id: string, revision: number) {
    const context = await this.adminContext(authorization);
    this.assertCanEdit(context);
    const entity = this.assertEntity(rawEntity);
    const existing = await this.model(entity).findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Content not found.");
    const target = await this.prisma.cmsRevision.findUnique({
      where: { entityType_entityId_revision: { entityType: ENTITY_TYPE[entity], entityId: id, revision } },
    });
    if (!target) throw new NotFoundException("Revision not found.");
    const snapshot = target.snapshot as AnyRecord;
    const data: AnyRecord = {};
    for (const [key, value] of Object.entries(snapshot)) {
      if (["id", "createdAt", "updatedAt", "publishedAt", "approvedByUserId", "approvedById", "viewCount", "clickCount"].includes(key)) continue;
      if (value === null || typeof value !== "object" || Array.isArray(value)) data[key] = value;
    }
    if (entity === "navigation") {
      delete data.status;
    } else {
      data.status = "DRAFT";
    }
    const record = await withSerializableRetry(this.prisma, async (tx) => {
      await this.guardWrite(tx, context);
      await this.snapshotInTx(tx, entity, id, existing, context.userId, `Before restoring revision ${revision}`);
      const updated = await this.model(entity, tx).update({ where: { id }, data: data as never });
      await this.syncUsage(entity, id, data, tx);
      await this.audit(context.userId, "CMS_RESTORE_REVISION", ENTITY_TYPE[entity], id, { revision }, tx);
      return updated;
    });
    return record;
  }

  private async snapshot(entity: CmsEntity, id: string, record: AnyRecord, actorUserId: string, note: string) {
    await this.snapshotInTx(this.prisma, entity, id, record, actorUserId, note);
  }

  /**
   * Writes the next revision inside the caller's transaction. The revision
   * number is read inside the same SERIALIZABLE transaction as the content
   * write (see withSerializableRetry), so two concurrent editors cannot both
   * claim revision N+1: one retries and takes the next number, instead of
   * failing on the unique constraint or silently losing a snapshot.
   * Create writes revision 1 ("Created") so a new item is restorable from
   * day one.
   */
  private async snapshotInTx(client: any, entity: CmsEntity, id: string, record: AnyRecord, actorUserId: string, note: string) {
    const latest = await client.cmsRevision.findFirst({
      where: { entityType: ENTITY_TYPE[entity], entityId: id },
      orderBy: { revision: "desc" }, select: { revision: true },
    });
    await client.cmsRevision.create({
      data: {
        entityType: ENTITY_TYPE[entity], entityId: id, revision: (latest?.revision ?? 0) + 1,
        snapshot: JSON.parse(JSON.stringify(record)) as Prisma.InputJsonValue, actorId: actorUserId, note,
      },
    });
  }

  private rethrowUnique(error: unknown, entity: CmsEntity): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ConflictException(`That ${entity === "pages" ? "page slug" : entity === "blog" ? "post slug" : "slug"} is already in use.`);
    }
    throw error;
  }

  private async syncUsage(entity: CmsEntity, entityId: string, data: AnyRecord, client: any = this.prisma) {
    const entityType = ENTITY_TYPE[entity];
    const ids = [...collectMediaIds(data)];
    await client.cmsMediaUsage.deleteMany({ where: { entityType, entityId } });
    if (!ids.length) return;
    const assets = await client.cmsMediaAsset.findMany({ where: { id: { in: ids }, archivedAt: null }, select: { id: true } });
    if (assets.length) {
      await client.cmsMediaUsage.createMany({
        data: assets.map((asset: { id: string }) => ({ assetId: asset.id, entityType, entityId, field: "content" })),
        skipDuplicates: true,
      }).catch(() => undefined);
    }
  }

  private async syncTranslations(entity: CmsEntity, entityId: string, input: AnyRecord, client: any = this.prisma) {
    if (!has(input, "translations")) return;
    const entityType = ENTITY_TYPE[entity];
    const allowed = new Set(TRANSLATION_FIELDS[entity]);
    const raw = Array.isArray(input.translations) ? input.translations as AnyRecord[] : [];
    const rows = raw
      .map((row) => ({
        field: String(row.field ?? "").trim(),
        locale: String(row.locale ?? "").trim().toLowerCase(),
        value: String(row.value ?? "").trim().slice(0, 60000),
      }))
      .filter((row) => allowed.has(row.field) && ["en", "bn"].includes(row.locale) && row.value);
    await client.cmsTranslation.deleteMany({ where: { entityType, entityId } });
    if (!rows.length) return;
    await client.cmsTranslation.createMany({
      data: [...new Map(rows.map((row) => [`${row.field}:${row.locale}`, { ...row, entityType, entityId }])).values()],
    });
  }

  // -------------------------------------------------------------------------
  // Media library
  // -------------------------------------------------------------------------

  async listMedia(authorization: string | undefined, query: { q?: string; kind?: string; folderId?: string; approvalStatus?: string } = {}) {
    await this.adminContext(authorization);
    const where: AnyRecord = { archivedAt: null };
    if (query.approvalStatus && query.approvalStatus !== "ALL") where.approvalStatus = query.approvalStatus.toUpperCase();
    if (query.kind && query.kind !== "ALL") where.kind = query.kind.toUpperCase();
    if (query.folderId) where.folderId = query.folderId;
    if (query.q?.trim()) {
      where.OR = ["fileName", "altText", "caption", "copyright"].map((field) => ({ [field]: { contains: query.q!.trim(), mode: "insensitive" } }));
    }
    const [assets, folders] = await Promise.all([
      this.prisma.cmsMediaAsset.findMany({
        where, orderBy: { createdAt: "desc" }, take: 200,
        include: { folder: { select: { id: true, name: true } }, _count: { select: { usages: true } } },
      }),
      this.prisma.cmsMediaFolder.findMany({ orderBy: [{ parentId: "asc" }, { sortOrder: "asc" }], include: { _count: { select: { assets: { where: { archivedAt: null } } } } } }),
    ]);
    return { assets, folders };
  }

  async uploadMedia(authorization: string | undefined, input: AnyRecord) {
    const context = await this.adminContext(authorization);
    this.assertCanEdit(context);
    await this.recheckWrite(context);
    const stored = await this.storage.save({ fileName: clean(input.fileName, 200) ?? undefined, dataUrl: clean(input.dataUrl, 25_000_000) ?? undefined });
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.guardWrite(tx, context);
        const asset = await tx.cmsMediaAsset.create({
          data: {
            kind: stored.kind, storageKey: stored.storageKey, url: "", fileName: this.storage.originalName(clean(input.fileName, 200) ?? undefined),
            contentType: stored.contentType, sizeBytes: stored.sizeBytes, checksum: stored.checksum,
            altText: clean(input.altText, 300), caption: clean(input.caption, 300), copyright: clean(input.copyright, 200),
            folderId: clean(input.folderId, 64), thumbnailUrl: stored.kind === "IMAGE" ? "" : null,
          },
        });
        const url = `/api/cms/media/${asset.id}`;
        const updated = await tx.cmsMediaAsset.update({ where: { id: asset.id }, data: { url, thumbnailUrl: stored.kind === "IMAGE" ? url : null } });
        await this.audit(context.userId, "CMS_MEDIA_UPLOAD", "MEDIA_ASSET", asset.id, { kind: stored.kind, sizeBytes: stored.sizeBytes }, tx);
        return updated;
      });
    } catch (error) {
      // The DB write was refused (e.g. session revoked mid-upload): do not
      // leave an orphaned file behind.
      await this.storage.remove(stored.storageKey).catch(() => undefined);
      throw error;
    }
  }

  async updateMedia(authorization: string | undefined, id: string, input: AnyRecord) {
    const context = await this.adminContext(authorization);
    this.assertCanEdit(context);
    const existing = await this.prisma.cmsMediaAsset.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Media asset not found.");
    return this.prisma.$transaction(async (tx) => {
      await this.guardWrite(tx, context);
      const record = await tx.cmsMediaAsset.update({
        where: { id },
        data: {
          ...(has(input, "altText") ? { altText: clean(input.altText, 300) } : {}),
          ...(has(input, "caption") ? { caption: clean(input.caption, 300) } : {}),
          ...(has(input, "copyright") ? { copyright: clean(input.copyright, 200) } : {}),
          ...(has(input, "folderId") ? { folderId: clean(input.folderId, 64) } : {}),
          ...(has(input, "fileName") && clean(input.fileName, 200) ? { fileName: this.storage.originalName(clean(input.fileName, 200) ?? undefined) } : {}),
        },
      });
      await this.audit(context.userId, "CMS_MEDIA_UPDATE", "MEDIA_ASSET", id, undefined, tx);
      return record;
    });
  }

  async replaceMedia(authorization: string | undefined, id: string, input: AnyRecord) {
    const context = await this.adminContext(authorization);
    this.assertCanEdit(context);
    const existing = await this.prisma.cmsMediaAsset.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Media asset not found.");
    await this.recheckWrite(context);
    const stored = await this.storage.save({ fileName: clean(input.fileName, 200) ?? existing.fileName, dataUrl: clean(input.dataUrl, 25_000_000) ?? undefined });
    let record;
    try {
      record = await this.prisma.$transaction(async (tx) => {
        await this.guardWrite(tx, context);
        const updated = await tx.cmsMediaAsset.update({
          where: { id },
          data: {
            kind: stored.kind, storageKey: stored.storageKey, contentType: stored.contentType,
            sizeBytes: stored.sizeBytes, checksum: stored.checksum,
            approvalStatus: "PENDING", approvedById: null, approvedByAt: null,
            fileName: this.storage.originalName(clean(input.fileName, 200) ?? existing.fileName),
          },
        });
        await this.audit(context.userId, "CMS_MEDIA_REPLACE", "MEDIA_ASSET", id, undefined, tx);
        return updated;
      });
    } catch (error) {
      await this.storage.remove(stored.storageKey).catch(() => undefined);
      throw error;
    }
    await this.storage.remove(existing.storageKey);
    return record;
  }

  async deleteMedia(authorization: string | undefined, id: string) {
    const context = await this.adminContext(authorization);
    this.assertCanEdit(context);
    const asset = await this.prisma.cmsMediaAsset.findUnique({ where: { id }, include: { _count: { select: { usages: true } } } });
    if (!asset) throw new NotFoundException("Media asset not found.");
    if (asset._count.usages > 0) {
      throw new ConflictException(`This file is used in ${asset._count.usages} place${asset._count.usages === 1 ? "" : "s"}. Remove those references before deleting it.`);
    }
    await this.prisma.$transaction(async (tx) => {
      await this.guardWrite(tx, context);
      await tx.cmsMediaAsset.update({ where: { id }, data: { archivedAt: new Date() } });
      await this.audit(context.userId, "CMS_MEDIA_ARCHIVE", "MEDIA_ASSET", id, undefined, tx);
    });
    return { archived: true };
  }

  /**
   * Media approval workflow: a fresh upload (or a replacement) starts
   * PENDING and is not served publicly until an admin approves it here.
   * REJECTED assets stay hidden; the uploader can replace the file to
   * resubmit (replace resets to PENDING). Every decision is audit-logged.
   */
  async reviewMedia(authorization: string | undefined, id: string, input: AnyRecord) {
    const context = await this.adminContext(authorization);
    this.assertCanEdit(context);
    const existing = await this.prisma.cmsMediaAsset.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Media asset not found.");
    const decision = String(input.decision ?? "").toUpperCase();
    if (!["APPROVE", "APPROVED", "REJECT", "REJECTED"].includes(decision)) {
      throw new BadRequestException('decision must be "APPROVE" or "REJECT".');
    }
    const approved = decision.startsWith("APPROVE");
    return this.prisma.$transaction(async (tx) => {
      await this.guardWrite(tx, context);
      const record = await tx.cmsMediaAsset.update({
        where: { id },
        data: approved
          ? { approvalStatus: "APPROVED", approvedById: context.userId, approvedByAt: new Date() }
          : { approvalStatus: "REJECTED", approvedById: context.userId, approvedByAt: new Date() },
      });
      await this.audit(context.userId, approved ? "CMS_MEDIA_APPROVE" : "CMS_MEDIA_REJECT", "MEDIA_ASSET", id, { fileName: existing.fileName }, tx);
      return record;
    });
  }

  async createFolder(authorization: string | undefined, input: AnyRecord) {
    const context = await this.adminContext(authorization);
    this.assertCanEdit(context);
    const name = requiredText(input, "name", "Folder name", 80);
    const slug = slugValue(input, "slug", false) ?? name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
    if (!slug) throw new BadRequestException("Folder name must contain letters or numbers.");
    return this.prisma.$transaction(async (tx) => {
      await this.guardWrite(tx, context);
      const folder = await tx.cmsMediaFolder.create({
        data: { name, slug, parentId: clean(input.parentId, 64), sortOrder: number(input, "sortOrder", 0, 999) ?? 0 },
      }).catch((error: unknown) => {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ConflictException("A folder with that name already exists.");
        throw error;
      });
      await this.audit(context.userId, "CMS_FOLDER_CREATE", "MEDIA_FOLDER", folder.id, undefined, tx);
      return folder;
    });
  }

  async deleteFolder(authorization: string | undefined, id: string) {
    const context = await this.adminContext(authorization);
    this.assertCanEdit(context);
    await this.prisma.$transaction(async (tx) => {
      await this.guardWrite(tx, context);
      await tx.cmsMediaAsset.updateMany({ where: { folderId: id }, data: { folderId: null } });
      await tx.cmsMediaFolder.delete({ where: { id } });
      await this.audit(context.userId, "CMS_FOLDER_DELETE", "MEDIA_FOLDER", id, undefined, tx);
    });
    return { deleted: true };
  }

  // -------------------------------------------------------------------------
  // Category content and site settings
  // -------------------------------------------------------------------------

  async listCategoryContent(authorization?: string) {
    await this.adminContext(authorization);
    return this.prisma.category.findMany({
      orderBy: [{ parentId: "asc" }, { sortOrder: "asc" }, { nameEn: "asc" }],
      select: {
        id: true, nameEn: true, nameBn: true, slug: true, imageUrl: true, bannerUrl: true, icon: true,
        descriptionEn: true, descriptionBn: true, seoTitle: true, seoDescription: true,
        isActive: true, sortOrder: true, parentId: true, archivedAt: true,
        _count: { select: { products: { where: { status: "APPROVED" } } } },
      },
    });
  }

  async updateCategoryContent(authorization: string | undefined, id: string, input: AnyRecord) {
    const context = await this.adminContext(authorization);
    this.assertCanEdit(context);
    const existing = await this.prisma.category.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Category not found.");
    const data: Record<string, unknown> = {
      ...(has(input, "nameEn") && clean(input.nameEn, 120) ? { nameEn: clean(input.nameEn, 120) } : {}),
      ...(has(input, "nameBn") ? { nameBn: clean(input.nameBn, 120) } : {}),
      ...(has(input, "imageUrl") ? { imageUrl: link(input, "imageUrl", "Category image") } : {}),
      ...(has(input, "bannerUrl") ? { bannerUrl: link(input, "bannerUrl", "Category banner") } : {}),
      ...(has(input, "icon") ? { icon: clean(input.icon, 120) } : {}),
      ...(has(input, "descriptionEn") ? { descriptionEn: clean(input.descriptionEn, 2000) } : {}),
      ...(has(input, "descriptionBn") ? { descriptionBn: clean(input.descriptionBn, 2000) } : {}),
      ...(has(input, "seoTitle") ? { seoTitle: clean(input.seoTitle, 180) } : {}),
      ...(has(input, "seoDescription") ? { seoDescription: clean(input.seoDescription, 320) } : {}),
      ...(has(input, "isActive") ? { isActive: flag(input, "isActive") } : {}),
      ...(has(input, "sortOrder") ? { sortOrder: number(input, "sortOrder", 0, 999) } : {}),
    };
    return this.prisma.$transaction(async (tx) => {
      await this.guardWrite(tx, context);
      const record = await tx.category.update({ where: { id }, data: data as never });
      await this.audit(context.userId, "CMS_CATEGORY_CONTENT_UPDATE", "CATEGORY", id, { fields: Object.keys(data) }, tx);
      return record;
    });
  }

  async getSettings(authorization?: string) {
    await this.adminContext(authorization);
    const rows = await this.prisma.cmsSetting.findMany();
    return Object.fromEntries(rows.map((row) => [row.key, row.value]));
  }

  async updateSetting(authorization: string | undefined, key: string, value: unknown) {
    const context = await this.adminContext(authorization);
    this.assertCanEdit(context);
    if (!["site.header", "site.footer", "site.seo"].includes(key)) throw new BadRequestException("Unknown CMS setting.");
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new BadRequestException("Setting value must be an object.");
    return this.prisma.$transaction(async (tx) => {
      await this.guardWrite(tx, context);
      const record = await tx.cmsSetting.upsert({
        where: { key }, create: { key, value: value as Prisma.InputJsonValue }, update: { value: value as Prisma.InputJsonValue },
      });
      await this.audit(context.userId, "CMS_SETTING_UPDATE", "SETTING", key, undefined, tx);
      return record;
    });
  }

  async auditLog(authorization?: string) {
    await this.adminContext(authorization);
    return this.prisma.cmsAuditLog.findMany({ orderBy: { createdAt: "desc" }, take: 100 });
  }

  private async analyticsSnapshot(days: number) {
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const [grouped, topPages, topPosts] = await Promise.all([
      this.prisma.cmsContentEvent.groupBy({ by: ["entityType", "event"], where: { createdAt: { gte: since } }, _count: { id: true } }),
      this.prisma.cmsPage.findMany({ where: { status: "PUBLISHED" }, orderBy: { viewCount: "desc" }, take: 5, select: { id: true, titleEn: true, slug: true, viewCount: true } }),
      this.prisma.cmsBlogPost.findMany({ where: { status: "PUBLISHED" }, orderBy: { viewCount: "desc" }, take: 5, select: { id: true, titleEn: true, slug: true, viewCount: true } }),
    ]);
    const topOf = async (entity: CmsEntity) => this.model(entity).findMany({ where: { status: "PUBLISHED" }, orderBy: { viewCount: "desc" }, take: 5 });
    const [topHeroes, topBanners, topSections, topCampaigns, topAnnouncements, pendingMedia] = await Promise.all([
      topOf("hero").catch(() => []), topOf("banners").catch(() => []), topOf("sections").catch(() => []),
      topOf("campaigns").catch(() => []), topOf("announcements").catch(() => []),
      this.prisma.cmsMediaAsset.count({ where: { archivedAt: null, approvalStatus: "PENDING" } }).catch(() => 0),
    ]);
    const pick = (rows: AnyRecord[]) => rows.map((r) => ({
      id: r.id, label: String(r.title ?? r.name ?? r.titleEn ?? r.headingEn ?? r.slug ?? r.id),
      viewCount: r.viewCount ?? 0, clickCount: r.clickCount ?? 0,
    }));
    return {
      days,
      events: grouped.map((row) => ({ entityType: row.entityType, event: row.event, count: row._count.id })),
      totalEvents: grouped.reduce((sum, row) => sum + row._count.id, 0),
      topPages, topPosts,
      topHeroes: pick(topHeroes), topBanners: pick(topBanners), topSections: pick(topSections),
      topCampaigns: pick(topCampaigns), topAnnouncements: pick(topAnnouncements),
      mediaPendingApproval: pendingMedia,
    };
  }

  async adminAnalytics(authorization?: string, days = 30) {
    await this.adminContext(authorization);
    return this.analyticsSnapshot(Math.max(1, Math.min(365, days)));
  }

  // -------------------------------------------------------------------------
  // Public delivery
  // -------------------------------------------------------------------------

  private nowWindow(now = new Date()) {
    return {
      AND: [
        { OR: [{ startAt: null }, { startAt: { lte: now } }] },
        { OR: [{ endAt: null }, { endAt: { gte: now } }] },
      ],
    };
  }

  private deviceFilter(device?: string) {
    if (device === "mobile") return { in: ["ALL", "MOBILE"] };
    if (device === "desktop") return { in: ["ALL", "DESKTOP"] };
    return undefined;
  }

  /**
   * Applies every due publication and expiry window. Each entity is handled on
   * its own so one broken table cannot stop the others, and a failure is
   * reported instead of being swallowed: previously a failed sweep looked
   * exactly like a sweep with nothing due, so scheduled content could stay
   * unpublished with no signal at all.
   */
  async flushSchedules(): Promise<{ published: number; archived: number; failed: CmsEntity[] }> {
    const now = new Date();
    // Navigation links have no schedule columns.
    const entities: CmsEntity[] = ["hero", "banners", "pages", "sections", "campaigns", "blog", "announcements"];
    const result = { published: 0, archived: 0, failed: [] as CmsEntity[] };
    for (const entity of entities) {
      try {
        const model = this.model(entity);
        const publishData: AnyRecord = { status: "PUBLISHED", publishedAt: now };
        const [published, archived] = await Promise.all([
          model.updateMany({ where: { status: "SCHEDULED", OR: [{ startAt: null }, { startAt: { lte: now } }] }, data: publishData }),
          model.updateMany({
            where: { OR: [{ status: "PUBLISHED", endAt: { lt: now } }, { status: "SCHEDULED", endAt: { lt: now } }] },
            data: { status: "ARCHIVED" },
          }),
        ]);
        result.published += published.count;
        result.archived += archived.count;
      } catch (error) {
        result.failed.push(entity);
        this.logger.error(
          `CMS schedule sweep failed for ${entity}; the next poll retries it.`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
    return result;
  }

  private async localizedRows<T extends { id: string }>(entity: CmsEntity, rows: T[], locale: string, fields: string[]): Promise<Array<T & { translations: Record<string, string> }>> {
    if (!rows.length) return rows.map((row) => ({ ...row, translations: {} as Record<string, string> }));
    const translations = await this.prisma.cmsTranslation.findMany({
      where: { entityType: ENTITY_TYPE[entity], entityId: { in: rows.map((row) => row.id) }, ...(locale !== "en" ? { locale } : {}) },
    });
    const byEntity = new Map<string, Record<string, string>>();
    for (const row of translations) {
      if (locale === "en" || !fields.includes(row.field)) continue;
      const current = byEntity.get(row.entityId) ?? {};
      current[row.field] = row.value;
      byEntity.set(row.entityId, current);
    }
    return rows.map((row) => {
      const values = byEntity.get(row.id) ?? {};
      return { ...row, ...values, translations: values };
    });
  }

  async publicHome(locale = "en", device?: string) {
    await this.flushSchedules();
    const now = new Date();
    const window = this.nowWindow(now);
    const [heroSlides, banners, announcement, sectionRows, settingRows] = await Promise.all([
      this.prisma.cmsHeroSlide.findMany({
        where: { status: "PUBLISHED", ...window, ...(this.deviceFilter(device) ? { device: this.deviceFilter(device) } : {}) },
        orderBy: { sortOrder: "asc" }, take: 12,
      }),
      this.prisma.cmsBanner.findMany({
        where: { status: "PUBLISHED", isVisible: true, ...window, ...(this.deviceFilter(device) ? { device: this.deviceFilter(device) } : {}) },
        orderBy: { sortOrder: "asc" }, take: 40,
      }),
      this.prisma.cmsAnnouncement.findFirst({
        where: { kind: "BAR", status: "PUBLISHED", isVisible: true, ...window },
        orderBy: { sortOrder: "asc" },
      }),
      this.prisma.cmsPageSection.findMany({
        where: { surface: "HOMEPAGE", status: "PUBLISHED", isVisible: true, ...window, ...(this.deviceFilter(device) ? { device: this.deviceFilter(device) } : {}) },
        orderBy: { sortOrder: "asc" }, take: 40,
      }),
      this.prisma.cmsSetting.findMany(),
    ]);
    const [localizedHero, localizedSections, resolvedSections] = await Promise.all([
      this.localizedRows("hero", heroSlides, locale, TRANSLATION_FIELDS.hero),
      this.localizedRows("sections", sectionRows, locale, TRANSLATION_FIELDS.sections),
      Promise.all(sectionRows.map((section) => this.resolveSection(section))),
    ]);
    const announcements = await this.localizedRows("announcements", announcement ? [announcement] : [], locale, TRANSLATION_FIELDS.announcements);
    // Impression audit: every item actually returned to a visitor is recorded
    // once per response. Fire-and-forget with logging; lists are already bounded.
    for (const row of heroSlides) void this.recordEventSafe("hero", row.id, "VIEW", "/");
    for (const row of banners) void this.recordEventSafe("banner", row.id, "VIEW", "/");
    for (const row of sectionRows) void this.recordEventSafe("section", row.id, "VIEW", "/");
    if (announcement) void this.recordEventSafe("announcement", announcement.id, "VIEW", "/");
    return {
      heroSlides: localizedHero,
      banners,
      announcement: announcements[0] ?? null,
      sections: resolvedSections.map((resolved, index) => ({ ...resolved, ...(localizedSections[index] ?? {}) })),
      settings: Object.fromEntries(settingRows.map((row) => [row.key, row.value])),
      generatedAt: now.toISOString(),
    };
  }

  private async resolveSection(section: AnyRecord) {
    const config = (section.config ?? {}) as AnyRecord;
    const content = (section.content ?? {}) as AnyRecord;
    const limit = Math.max(1, Math.min(12, Number(config.limit ?? 8) || 8));
    const query = Object.assign(new CatalogQueryDto(), {
      limit,
      sort: ["newest", "price_asc", "price_desc", "name_asc"].includes(String(config.sort)) ? String(config.sort) : "newest",
      ...(config.category ? { category: String(config.category) } : {}),
      ...(config.ids || config.productIds ? { ids: Array.isArray(config.productIds) ? config.productIds.join(",") : String(config.ids) } : {}),
      ...(config.onSale === true || section.sectionType === "FLASH_SALE" ? { onSale: "true" as const } : {}),
    });
    if (section.sectionType === "TOP_CATEGORIES") {
      // Reuse the catalogue aggregation so mother categories include products
      // attached to child categories; a direct _count here reported
      // "0 items" for mothers whose leaves hold all the stock.
      const categories = await this.catalog
        .getCategories()
        .catch((): Awaited<ReturnType<CatalogService["getCategories"]>> => []);
      return {
        ...section,
        categories: categories.filter((category) => category.parentId === null).slice(0, limit),
      };
    }
    if (["PRODUCT_GRID", "PRODUCT_RAIL", "FLASH_SALE"].includes(String(section.sectionType))) {
      const products = await this.catalog.getProducts(query).catch(() => ({ items: [] }));
      return { ...section, products: products.items };
    }
    if (section.sectionType === "FEATURED_STORES") {
      const stores = await this.catalog.getStores(Object.assign(new CatalogQueryDto(), {})).catch(() => ({ stores: [] }));
      return { ...section, stores: stores.stores.slice(0, limit) };
    }
    if (section.sectionType === "SOCIAL_HIGHLIGHTS") {
      const posts = await this.prisma.socialPost.findMany({
        where: { status: "PUBLISHED", audience: "PUBLIC", deletedAt: null, archivedAt: null },
        orderBy: { viewCount: "desc" }, take: limit,
        select: {
          id: true, mediaUrl: true, mediaType: true, caption: true, viewCount: true,
          creator: { select: { handle: true, displayName: true, avatarUrl: true } },
          products: { take: 3, select: { product: { select: { id: true, nameEn: true, slug: true, pricePaisa: true } } } },
        },
      });
      return { ...section, socialPosts: posts };
    }
    if (section.sectionType === "BLOG_HIGHLIGHTS") {
      const posts = await this.prisma.cmsBlogPost.findMany({
        where: { status: "PUBLISHED", isVisible: true, ...this.nowWindow() },
        orderBy: { publishedAt: "desc" }, take: limit,
        select: { id: true, titleEn: true, slug: true, excerptEn: true, featuredImageUrl: true, readingMinutes: true, publishedAt: true, category: true },
      });
      return { ...section, blogPosts: posts };
    }
    if (section.sectionType === "CAMPAIGN" || section.sectionType === "BANNER") {
      const placement = typeof content.placement === "string" ? content.placement : "HOMEPAGE_PROMO";
      const [campaign, sectionBanners] = await Promise.all([
        content.campaignSlug ? this.prisma.cmsCampaign.findFirst({ where: { slug: String(content.campaignSlug), status: "PUBLISHED", ...this.nowWindow() } }) : Promise.resolve(null),
        this.prisma.cmsBanner.findMany({ where: { placement, status: "PUBLISHED", isVisible: true, ...this.nowWindow() }, orderBy: { sortOrder: "asc" }, take: limit }),
      ]);
      return { ...section, campaign, banners: sectionBanners };
    }
    return { ...section, products: [] };
  }

  async publicAnnouncement(locale = "en", device?: string) {
    await this.flushSchedules();
    const announcement = await this.prisma.cmsAnnouncement.findFirst({
      where: {
        kind: "BAR", status: "PUBLISHED", isVisible: true, ...this.nowWindow(),
        ...(this.deviceFilter(device) ? { device: this.deviceFilter(device) } : {}),
      },
      orderBy: { sortOrder: "asc" },
    });
    if (!announcement) return null;
    const [localized] = await this.localizedRows("announcements", [announcement], locale, TRANSLATION_FIELDS.announcements);
    return localized;
  }

  async publicPage(slug: string, locale = "en") {
    await this.flushSchedules();
    const page = await this.prisma.cmsPage.findFirst({
      where: { slug, status: "PUBLISHED", isVisible: true, ...this.nowWindow() },
      include: {
        sections: {
          where: { status: "PUBLISHED", isVisible: true, ...this.nowWindow() },
          orderBy: { sortOrder: "asc" },
        },
      },
    });
    if (!page) throw new NotFoundException("Page not found.");
    void this.recordEventSafe("page", page.id, "VIEW");
    for (const section of page.sections) void this.recordEventSafe("section", section.id, "VIEW");
    const [localized] = await this.localizedRows("pages", [page], locale, TRANSLATION_FIELDS.pages);
    const sections = await Promise.all(page.sections.map((section) => this.resolveSection(section)));
    const localizedSections = await this.localizedRows("sections", page.sections, locale, TRANSLATION_FIELDS.sections);
    return {
      ...localized,
      sections: sections.map((section, index) => ({ ...section, ...(localizedSections[index] ?? {}) })),
    };
  }

  async publicBlogList(query: { page?: number; limit?: number; category?: string; tag?: string } = {}, locale = "en") {
    await this.flushSchedules();
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.max(1, Math.min(24, Number(query.limit) || 9));
    const where: AnyRecord = { status: "PUBLISHED", isVisible: true, ...this.nowWindow() };
    if (query.category) where.category = query.category;
    if (query.tag) where.tags = { has: query.tag };
    const [total, rows] = await Promise.all([
      this.prisma.cmsBlogPost.count({ where }),
      this.prisma.cmsBlogPost.findMany({
        where, orderBy: { publishedAt: "desc" }, skip: (page - 1) * limit, take: limit,
        select: {
          id: true, titleEn: true, titleBn: true, slug: true, excerptEn: true, excerptBn: true,
          featuredImageUrl: true, authorName: true, authorAvatarUrl: true, category: true, tags: true,
          readingMinutes: true, publishedAt: true, viewCount: true,
        },
      }),
    ]);
    const localized = await this.localizedRows("blog", rows, locale, TRANSLATION_FIELDS.blog);
    return { items: localized, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  }

  async publicBlogPost(slug: string, locale = "en") {
    await this.flushSchedules();
    const post = await this.prisma.cmsBlogPost.findFirst({ where: { slug, status: "PUBLISHED", isVisible: true, ...this.nowWindow() } });
    if (!post) throw new NotFoundException("Article not found.");
    void this.recordEventSafe("blog", post.id, "VIEW");
    const [localized] = await this.localizedRows("blog", [post], locale, TRANSLATION_FIELDS.blog);
    return localized;
  }

  async publicNavigation(locale = "en") {
    await this.flushSchedules();
    const [items, settingRows] = await Promise.all([
      this.prisma.cmsNavigation.findMany({
        where: { status: "PUBLISHED", isVisible: true },
        orderBy: [{ location: "asc" }, { sortOrder: "asc" }],
      }),
      this.prisma.cmsSetting.findMany(),
    ]);
    const localized = await this.localizedRows("navigation", items, locale, TRANSLATION_FIELDS.navigation);
    const byLocation = (location: string) => localized.filter((item) => item.location === location);
    return {
      header: byLocation("HEADER"),
      footer: byLocation("FOOTER"),
      footerLegal: byLocation("FOOTER_LEGAL"),
      mobile: byLocation("MOBILE"),
      settings: Object.fromEntries(settingRows.map((row) => [row.key, row.value])),
    };
  }

  async publicSitemap() {
    await this.flushSchedules();
    const [pages, posts] = await Promise.all([
      this.prisma.cmsPage.findMany({
        where: { status: "PUBLISHED", isVisible: true, includeInSitemap: true, robotsIndex: true },
        select: { slug: true, updatedAt: true },
      }),
      this.prisma.cmsBlogPost.findMany({
        where: { status: "PUBLISHED", isVisible: true },
        select: { slug: true, updatedAt: true },
      }),
    ]);
    return [
      ...pages.map((page) => ({ path: `/p/${page.slug}`, updatedAt: page.updatedAt.toISOString() })),
      ...posts.map((post) => ({ path: `/blog/${post.slug}`, updatedAt: post.updatedAt.toISOString() })),
    ];
  }

  async recordEvent(entityType: string, entityId: string, event: string, path?: string | null) {
    const allowed = ["hero", "banner", "page", "section", "campaign", "blog", "announcement"];
    const normalizedEntity = entityType.toLowerCase();
    const normalizedEvent = event.toUpperCase() === "CLICK" ? "CLICK" : "VIEW";
    if (!allowed.includes(normalizedEntity) || !entityId || entityId.length > 64) throw new BadRequestException("Unknown content reference.");
    // No silent swallow: a lost analytics row is logged with its reference
    // and the direct caller (POST /cms/public/events) sees the failure.
    // Fire-and-forget callers use recordEventSafe below, which logs instead
    // of propagating into an already-built public response.
    await this.prisma.cmsContentEvent.create({
      data: { entityType: normalizedEntity, entityId, event: normalizedEvent, path: clean(path, 300) },
    });
    const counters: Record<string, { view?: string; click?: string }> = {
      hero: { view: "viewCount", click: "clickCount" },
      banner: { view: "viewCount", click: "clickCount" },
      campaign: { view: "viewCount", click: "clickCount" },
      announcement: { view: "viewCount", click: "clickCount" },
      page: { view: "viewCount" },
      blog: { view: "viewCount" },
      section: { view: "viewCount", click: "clickCount" },
    };
    const field = counters[normalizedEntity]?.[normalizedEvent === "CLICK" ? "click" : "view"];
    if (!field) return { recorded: true };
    const models: Record<string, { updateMany: (args: unknown) => Promise<{ count: number }> }> = {
      hero: this.prisma.cmsHeroSlide, banner: this.prisma.cmsBanner, page: this.prisma.cmsPage,
      campaign: this.prisma.cmsCampaign, blog: this.prisma.cmsBlogPost, announcement: this.prisma.cmsAnnouncement,
      section: this.prisma.cmsPageSection,
    };
    await models[normalizedEntity].updateMany({ where: { id: entityId }, data: { [field]: { increment: 1 } } });
    return { recorded: true };
  }

  /** Fire-and-forget variant for public delivery: logs, never throws into the response. */
  async recordEventSafe(entityType: string, entityId: string, event: string, path?: string | null) {
    try {
      await this.recordEvent(entityType, entityId, event, path);
    } catch (error) {
      this.logger.error(
        `CMS content event lost (${entityType}:${entityId} ${event}).`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  async readPublicMedia(id: string) {
    const asset = await this.prisma.cmsMediaAsset.findFirst({ where: { id, archivedAt: null, approvalStatus: "APPROVED" } });
    if (!asset) throw new NotFoundException("Media not found.");
    const buffer = await this.storage.read(asset.storageKey);
    if (!buffer) throw new NotFoundException("Media file is unavailable.");
    return { asset, buffer };
  }
}
