import {
  BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, NotFoundException,
  Optional, ServiceUnavailableException, UnauthorizedException,
} from "@nestjs/common";
import { AdminAccessService } from "../auth/admin-access.service";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { SocialAiClient } from "./social-ai.client";
import { createHash, randomUUID } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { CreateSocialPostDto } from "./dto/create-social-post.dto";
import { UpsertCreatorProfileDto } from "./dto/upsert-creator-profile.dto";
import {
  ComposeSocialPostDto, CreateSocialAppealDto, CreateSocialCollaborationDto, CreateSocialCollectionDto,
  CreateSocialStoryDto, CreateStoryHighlightDto, ReviewSocialAppealDto, ReviewSocialUserReportDto, SocialMediaInputDto,
  SuspendSocialUserDto, UpdateSocialPostDto, VerifySocialCreatorDto,
} from "./dto/social-platform.dto";
import { SocialMediaStorageService } from "./social-media-storage.service";
import { SocialAttributionService } from "./social-attribution.service";
import { candidateHandles, displayNameFor, ensureCreatorProfile, handleSeed } from "./creator-profile";
import {
  lockAdminSessionForWrite,
  lockSessionForWrite,
  recheckAdminSessionForWrite,
  recheckSessionForWrite,
  revokeSessionsLocked,
} from "../customers/customer-session";
import {
  SOCIAL_APPEAL_STATUSES,
  SOCIAL_REPORT_REASONS,
  SOCIAL_REPORT_STATUSES,
  moderationPriority,
  moderationSlaTargetHours,
  sortByModerationPriority,
} from "./social-moderation-queue";

/**
 * Caller identity for a social write. `role` is the role the upfront check
 * accepted (CUSTOMER or SELLER for user routes; the viewer's actual role for
 * optional-auth engagement writes), so the in-transaction guard can mirror
 * that check exactly instead of accepting any live session.
 */
type SocialUserContext = { userId: string; sessionId: string; role: string };
type SocialAdminContext = { userId: string; sessionId: string };

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const mediaPath = (id: string) => `/api/social/media/${encodeURIComponent(id)}`;
const postStatuses = ["DRAFT", "PENDING_REVIEW", "PUBLISHED", "REJECTED", "HIDDEN"] as const;

function hashtagsIn(value: string | null | undefined): string[] {
  if (!value) return [];
  return [...new Set(Array.from(value.matchAll(/(?:^|\s)#([\p{L}\p{N}_]{1,50})/gu)).map((match) => match[1].toLowerCase()))].slice(0, 20);
}

function mentionsIn(value: string | null | undefined): string[] {
  if (!value) return [];
  return [...new Set(Array.from(value.matchAll(/(?:^|\s)@([a-z0-9_]{3,30})/gi)).map((match) => match[1].toLowerCase()))].slice(0, 20);
}

function cleanText(value: string | null | undefined, max: number): string | null {
  const text = value?.trim();
  return text ? text.slice(0, max) : null;
}

@Injectable()
export class SocialStudioService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mediaStorage: SocialMediaStorageService,
    @Optional() private readonly socialAi = new SocialAiClient(),
    @Optional() private readonly access?: AdminAccessService,
    @Optional() private readonly attribution?: SocialAttributionService,
  ) {}

  private attributionService(): SocialAttributionService {
    return this.attribution ?? new SocialAttributionService(this.prisma);
  }

  /**
   * Caption and hashtag ideas from the advisory Social Intelligence service.
   * The response is a suggestion list only: nothing is saved and no post is
   * created or published, so the creator still controls the text.
   */
  async captionSuggestions(
    authorization: string | undefined,
    input: { topic: string; tone?: "friendly" | "short"; language?: "en" | "bn"; categories?: string[] },
  ) {
    const context = await this.userContext(authorization);
    await this.enforceSocialRateLimit(context, "ASSISTANT_CAPTION", 10);
    if (!this.socialAi.configured) {
      throw new ServiceUnavailableException("The caption assistant is not configured on this deployment.");
    }
    // External AI call: re-check immediately before it, and again before the
    // suggestions are handed back, so a session revoked in between neither
    // spends the provider call nor receives its result.
    await this.recheckUserWrite(context);
    const suggestion = await this.socialAi.captionSuggestions({
      topic: input.topic.trim(),
      tone: input.tone ?? "friendly",
      language: input.language ?? "en",
      categories: input.categories,
    });
    if (!suggestion) {
      throw new ServiceUnavailableException("The caption assistant did not answer. Try again in a moment.");
    }
    await this.recheckUserWrite(context);
    return {
      ...suggestion,
      advisory: "Suggestions only. Edit them and review the product tags before you publish; nothing is posted automatically.",
    };
  }

  private async userContext(authorization?: string): Promise<SocialUserContext> {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("Sign in to use Creator Studio.");
    const session = await this.prisma.customerSession.findFirst({
      where: { tokenHash: sha256(match[1]), revokedAt: null, expiresAt: { gt: new Date() }, user: { isActive: true, role: { in: ["CUSTOMER", "SELLER"] } } },
      select: { id: true, userId: true, user: { select: { role: true } } },
    });
    if (!session) throw new UnauthorizedException("Your session has expired.");
    await this.prisma.customerSession.updateMany({ where: { id: session.id, revokedAt: null }, data: { lastUsedAt: new Date() } });
    return { userId: session.userId, sessionId: session.id, role: session.user.role };
  }

  /**
   * In-transaction session re-check for social writes: the upfront context
   * check alone leaves a window where a revoke (or deactivation, or a role
   * change away from the role the upfront check accepted) still lets the
   * write commit. The guard runs first inside the writing transaction,
   * behind the same per-session lock the revoke paths take, and mirrors the
   * upfront check exactly: user writes re-check as the captured CUSTOMER /
   * SELLER role, admin writes still need SOCIAL_MODERATION.
   */
  private async guardUserWrite(
    tx: Parameters<typeof lockSessionForWrite>[0],
    context: SocialUserContext,
  ): Promise<void> {
    await lockSessionForWrite(tx, context.sessionId, { role: context.role });
  }

  /** Short re-check transaction before an external call / no-write return. */
  private async recheckUserWrite(context: SocialUserContext): Promise<void> {
    await recheckSessionForWrite(this.prisma, context.sessionId, { role: context.role });
  }

  private async guardAdminWrite(
    tx: Parameters<typeof lockAdminSessionForWrite>[0],
    context: SocialAdminContext,
  ): Promise<void> {
    await lockAdminSessionForWrite(tx, context.sessionId, ADMIN_PERMISSIONS.SOCIAL_MODERATION);
  }

  private async recheckAdminWrite(context: SocialAdminContext): Promise<void> {
    await recheckAdminSessionForWrite(this.prisma, context.sessionId, ADMIN_PERMISSIONS.SOCIAL_MODERATION);
  }

  private async enforceSocialRateLimit(context: SocialUserContext, action: string, maximum: number) {
    const { userId } = context;
    const now = new Date();
    const windowStart = new Date(Math.floor(now.getTime() / 60_000) * 60_000);
    // The bucket increment is itself a write for this session, so it takes
    // the same in-transaction guard as the write it rate-limits.
    const bucket = await this.prisma.$transaction(async (tx) => {
      await this.guardUserWrite(tx, context);
      // Buckets are only meaningful for the current minute, but the unique index
      // means they are never reused. Prune this user's stale buckets so the table
      // cannot grow without bound.
      await tx.socialRateLimitBucket.deleteMany({
        where: { userId, action, windowStart: { lt: new Date(now.getTime() - 60 * 60 * 1000) } },
      });
      return tx.socialRateLimitBucket.upsert({
        where: { userId_action_windowStart: { userId, action, windowStart } },
        create: { userId, action, windowStart, count: 1 },
        update: { count: { increment: 1 } },
        select: { count: true },
      });
    });
    if (bucket.count > maximum) throw new HttpException("You are doing that too often. Please try again in a minute.", HttpStatus.TOO_MANY_REQUESTS);
  }

  private async adminContext(authorization?: string): Promise<SocialAdminContext> {
    const actor = await this.adminAccess().require(authorization, ADMIN_PERMISSIONS.SOCIAL_MODERATION);
    return { userId: actor.id, sessionId: actor.sessionId };
  }

  private adminAccess(): AdminAccessService {
    return this.access ?? new AdminAccessService(this.prisma);
  }

  /**
   * Every account is a creator. Resolve the caller's identity and provision it
   * on first use instead of asking for a separate Creator Profile step.
   */
  private async creatorContext(authorization?: string) {
    const context = await this.userContext(authorization);
    const user = await this.prisma.user.findUnique({
      where: { id: context.userId },
      select: { id: true, name: true, phone: true, email: true },
    });
    if (!user) throw new UnauthorizedException("Please sign in to continue.");
    const creator = await ensureCreatorProfile(this.prisma, user);
    return { id: creator.id, userId: creator.userId, handle: creator.handle, displayName: creator.displayName, sessionId: context.sessionId, role: context.role };
  }

  /**
   * Creator context for write routes. First-use provisioning mints the
   * creator profile, which is itself a write, so it runs behind the session
   * guard in its own transaction instead of before any guard could refuse a
   * session revoked after the upfront check. Read routes keep the plain
   * creatorContext above.
   */
  private async creatorContextForWrite(authorization?: string) {
    const context = await this.userContext(authorization);
    const user = await this.prisma.user.findUnique({
      where: { id: context.userId },
      select: { id: true, name: true, phone: true, email: true },
    });
    if (!user) throw new UnauthorizedException("Please sign in to continue.");
    // Provision inside the guarded transaction, but pick a free handle from
    // the candidate list up front: ensureCreatorProfile's create-and-retry
    // loop cannot run here, because a unique-violation aborts the whole
    // Postgres transaction. A create that still loses a race retries the
    // whole guarded transaction (which then sees the winner's row).
    const profileSelect = { id: true, userId: true, handle: true, displayName: true, verifiedAt: true } as const;
    for (let attempt = 0; ; attempt++) {
      try {
        const creator = await this.prisma.$transaction(async (tx) => {
          await this.guardUserWrite(tx, context);
          const existing = await tx.creatorProfile.findUnique({ where: { userId: user.id }, select: profileSelect });
          if (existing) return existing;
          const candidates = candidateHandles(handleSeed(user));
          const taken = new Set(
            (await tx.creatorProfile.findMany({ where: { handle: { in: candidates } }, select: { handle: true } }))
              .map((row) => row.handle),
          );
          const handle = candidates.find((candidate) => !taken.has(candidate));
          if (!handle) throw new Error("Could not allocate a unique creator handle for this account.");
          return tx.creatorProfile.create({
            data: { userId: user.id, handle, displayName: displayNameFor(user) },
            select: profileSelect,
          });
        });
        return { id: creator.id, userId: creator.userId, handle: creator.handle, displayName: creator.displayName, sessionId: context.sessionId, role: context.role };
      } catch (error) {
        const uniqueViolation =
          typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "P2002";
        if (!uniqueViolation || attempt >= 2) throw error;
      }
    }
  }

  private async logModeration(adminUserId: string, targetType: string, targetId: string, action: string, notes?: string | null, metadata?: Record<string, unknown>, client: Pick<PrismaService, "socialModerationAction" | "adminAuditLog"> = this.prisma) {
    await client.socialModerationAction.create({ data: { adminUserId, targetType, targetId, action, notes: notes?.trim() || null, metadata: (metadata ?? undefined) as never } });
    await client.adminAuditLog.create({ data: { actorUserId: adminUserId, action: "SOCIAL_" + action, targetType, targetId, metadata: { notes: notes?.trim() || null, ...(metadata ?? {}) } } });
  }

  /**
   * Adverse or reporter-adverse decisions must carry a human reason: it is
   * stored on the review row, both audit logs and the notification the
   * affected person receives, so an unexplained hide/warn/suspend/dismiss
   * cannot be committed. Checked inside the writing transaction, after the
   * session guard, so a revoked session is still refused as revoked.
   */
  private requireModerationReason(notes?: string | null): string {
    const reason = notes?.trim();
    if (!reason) throw new BadRequestException("A moderation reason is required for this decision.");
    if (reason.length > 1000) throw new BadRequestException("Moderation reason is too long.");
    return reason;
  }

  /** In-app moderation notice, written in the same transaction as the decision. */
  private async notifyModeration(
    tx: Pick<PrismaService, "socialNotification">,
    adminUserId: string,
    recipientUserId: string,
    message: string,
    postId?: string,
  ) {
    await tx.socialNotification.create({
      data: { recipientUserId, actorUserId: adminUserId, postId: postId ?? null, type: "MODERATION", message },
    });
  }

  /**
   * Social moderation may only suspend customer/seller accounts. Suspending
   * an ADMIN/STAFF account from the social queue would let a
   * SOCIAL_MODERATION-only staff member lock out administrators.
   */
  private async assertSocialSuspendable(
    tx: Pick<PrismaService, "user">,
    userId: string,
  ): Promise<{ id: string; role: string }> {
    const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true, role: true } });
    if (!user) throw new NotFoundException("User not found.");
    if (user.role !== "CUSTOMER" && user.role !== "SELLER") {
      throw new ForbiddenException("Admin and staff accounts cannot be suspended from Social moderation.");
    }
    return user;
  }

  private queueFilter(status: string | undefined, reason: string | undefined) {
    if (status && !(SOCIAL_REPORT_STATUSES as readonly string[]).includes(status)) {
      throw new BadRequestException("Invalid report status.");
    }
    if (reason && !(SOCIAL_REPORT_REASONS as readonly string[]).includes(reason)) {
      throw new BadRequestException("Invalid report reason.");
    }
    return {
      status: (status ?? "OPEN") as "OPEN" | "DISMISSED" | "ACTION_TAKEN",
      ...(reason ? { reason: reason as never } : {}),
    };
  }

  private async syncTaxonomy(context: SocialUserContext, postId: string, creatorUserId: string, caption: string | null) {
    const tags = hashtagsIn(caption);
    const handles = mentionsIn(caption);
    await this.prisma.$transaction(async (tx) => {
      // Hashtag/mention/notification writes after the post transaction take
      // the same guard, so a revoke landing between the two still refuses.
      await this.guardUserWrite(tx, context);
      const oldTags = await tx.socialPostHashtag.findMany({ where: { postId }, select: { hashtagId: true } });
      if (oldTags.length) {
        await tx.socialHashtag.updateMany({ where: { id: { in: oldTags.map((item) => item.hashtagId) } }, data: { postCount: { decrement: 1 } } });
      }
      await tx.socialPostHashtag.deleteMany({ where: { postId } });
      await tx.socialMention.deleteMany({ where: { postId } });
      for (const tag of tags) {
        const hashtag = await tx.socialHashtag.upsert({ where: { tag }, create: { tag, postCount: 1 }, update: { postCount: { increment: 1 } } });
        await tx.socialPostHashtag.create({ data: { postId, hashtagId: hashtag.id } });
      }
      if (handles.length) {
        const creators = await tx.creatorProfile.findMany({
          where: { handle: { in: handles }, user: { isActive: true } },
          select: { userId: true }, take: 20,
        });
        for (const creator of creators) {
          if (creator.userId === creatorUserId) continue;
          await tx.socialMention.create({ data: { postId, mentionedUserId: creator.userId } }).catch(() => undefined);
          await tx.socialNotification.create({ data: {
            recipientUserId: creator.userId, actorUserId: creatorUserId, postId, type: "MENTION", message: "Someone mentioned you in a post.",
          } }).catch(() => undefined);
        }
      }
    });
  }

  async myProfile(authorization?: string) {
    const { userId } = await this.userContext(authorization);
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, phone: true, email: true } });
    if (!user) throw new UnauthorizedException("Please sign in to continue.");
    // Opening your own social profile is enough to claim a creator identity.
    await ensureCreatorProfile(this.prisma, user);
    const profile = await this.prisma.creatorProfile.findUnique({
      where: { userId },
      include: {
        _count: { select: { posts: { where: { deletedAt: null } }, followers: true, collections: true } },
        user: { select: { sellerProfile: { select: { id: true, storeName: true, storeSlug: true, status: true } } } },
      },
    });
    if (!profile) return null;
    return {
      ...profile,
      verified: Boolean(profile.verifiedAt),
      followers: profile._count.followers,
      postsCount: profile._count.posts,
      collectionsCount: profile._count.collections,
      store: profile.user.sellerProfile ?? null,
      user: undefined,
    };
  }

  async getSocialPreference(authorization?: string) {
    const { userId } = await this.userContext(authorization);
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { socialThemePreference: true } });
    const raw = user?.socialThemePreference ?? "SYSTEM";
    return { theme: raw.toLowerCase() };
  }

  async updateSocialPreference(authorization: string | undefined, input: { theme: string }) {
    const context = await this.userContext(authorization);
    const normalized = String(input?.theme ?? "").toUpperCase();
    if (!["LIGHT", "DARK", "SYSTEM"].includes(normalized)) throw new BadRequestException("Theme must be light, dark or system.");
    await this.prisma.$transaction(async (tx) => {
      await this.guardUserWrite(tx, context);
      await tx.user.update({ where: { id: context.userId }, data: { socialThemePreference: normalized } });
    });
    return { theme: normalized.toLowerCase() };
  }

  async saveProfile(authorization: string | undefined, input: UpsertCreatorProfileDto) {
    const context = await this.userContext(authorization);
    const { userId } = context;
    try {
      const profile = await this.prisma.$transaction(async (tx) => {
        await this.guardUserWrite(tx, context);
        return tx.creatorProfile.upsert({
          where: { userId },
          create: { userId, handle: input.handle.toLowerCase(), displayName: input.displayName.trim(), bio: input.bio?.trim(), avatarUrl: input.avatarUrl, coverUrl: input.coverUrl },
          update: { handle: input.handle.toLowerCase(), displayName: input.displayName.trim(), bio: input.bio?.trim(), avatarUrl: input.avatarUrl, coverUrl: input.coverUrl },
        });
      });
      return { ...profile, verified: Boolean(profile.verifiedAt) };
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") throw new ConflictException("That creator handle is already taken.");
      throw error;
    }
  }

  async publicProfile(handle: string, authorization?: string) {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (match) {
      const session = await this.prisma.customerSession.findFirst({ where: { tokenHash: sha256(match[1]), revokedAt: null, expiresAt: { gt: new Date() }, user: { isActive: true } }, select: { userId: true } });
      if (session) {
        // Hide the profile when either side blocked the other: the viewer may
        // have blocked this creator, or this creator may have blocked the
        // viewer's own creator profile.
        const [viewedCreator, viewerProfile] = await Promise.all([
          this.prisma.creatorProfile.findUnique({ where: { handle: handle.toLowerCase() }, select: { userId: true } }),
          this.prisma.creatorProfile.findUnique({ where: { userId: session.userId }, select: { id: true } }),
        ]);
        const blockedByViewer = await this.prisma.creatorBlock.findFirst({
          where: { blockerUserId: session.userId, creator: { handle: handle.toLowerCase() } },
          select: { id: true },
        });
        const blockedViewer = viewedCreator && viewerProfile
          ? await this.prisma.creatorBlock.findFirst({
              where: { blockerUserId: viewedCreator.userId, creatorProfileId: viewerProfile.id },
              select: { id: true },
            })
          : null;
        if (blockedByViewer || blockedViewer) throw new NotFoundException("Creator not found.");
      }
    }
    const profile = await this.prisma.creatorProfile.findUnique({
      where: { handle: handle.toLowerCase() },
      select: {
        id: true, handle: true, displayName: true, bio: true, avatarUrl: true, coverUrl: true, verifiedAt: true, createdAt: true,
        user: { select: { isActive: true, sellerProfile: { select: { id: true, storeName: true, storeSlug: true, logoUrl: true, status: true } } } },
        _count: { select: { followers: true } },
        collections: {
          where: { isPublic: true }, orderBy: { createdAt: "desc" }, take: 20,
          select: { id: true, name: true, description: true, items: { where: { post: { status: "PUBLISHED", audience: { in: ["PUBLIC", "UNLISTED"] }, deletedAt: null, archivedAt: null } }, orderBy: { sortOrder: "asc" }, take: 4, select: { post: { select: { id: true, mediaUrl: true, mediaType: true } } } } },
        },
        stories: {
          where: { status: "ACTIVE", expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" }, take: 20,
          select: { id: true, mediaType: true, mediaUrl: true, caption: true, expiresAt: true, createdAt: true },
        },
        posts: {
          where: { status: "PUBLISHED", audience: { in: ["PUBLIC", "UNLISTED"] }, deletedAt: null, archivedAt: null },
          orderBy: { createdAt: "desc" }, take: 60,
          select: { id: true, mediaType: true, mediaUrl: true, caption: true, createdAt: true, viewCount: true, shareCount: true, contentType: true, audience: true, location: true, productClickCount: true,
            media: { orderBy: { sortOrder: "asc" }, select: { id: true, mediaType: true, mediaUrl: true, altText: true, sortOrder: true } },
            hashtags: { select: { hashtag: { select: { tag: true } } } },
            products: { where: { product: { status: "APPROVED", seller: { status: "APPROVED" }, category: { isActive: true } } }, select: { product: { select: { id: true, nameEn: true, slug: true, pricePaisa: true, stockOnHand: true, seller: { select: { storeName: true, storeSlug: true } } } } } } },
        },
      },
    });
    if (!profile || !profile.user.isActive) throw new NotFoundException("Creator not found.");
    const { user, _count, ...publicProfile } = profile;
    return {
      ...publicProfile,
      followers: _count.followers,
      verified: Boolean(publicProfile.verifiedAt),
      store: user.sellerProfile ?? null,
      posts: publicProfile.posts.map((post) => ({
        ...post,
        media: post.media.map((item) => ({ ...item, mediaUrl: item.mediaUrl, altText: item.altText ?? null })),
        hashtags: post.hashtags.map(({ hashtag }) => hashtag.tag),
        products: post.products.map(({ product }) => ({ product: { ...product, pricePaisa: product.pricePaisa.toString() } })),
      })),
    };
  }

  async creatorPostPreview(authorization: string | undefined, postId: string) {
    const context = await this.userContext(authorization);
    const { userId } = context;
    const creator = await this.prisma.creatorProfile.findUnique({ where: { userId }, select: { id: true } });
    if (!creator) throw new NotFoundException("Creator profile not found.");
    const post = await this.prisma.socialPost.findFirst({
      where: { id: postId, creatorProfileId: creator.id },
      select: { id: true, status: true, mediaType: true, mediaUrl: true },
    });
    if (!post) throw new NotFoundException("Post not found.");
    if (post.status !== "DRAFT" && post.status !== "REJECTED") {
      throw new ConflictException("Private preview is available only for your draft or rejected posts.");
    }
    let storageKey: string;
    try {
      storageKey = new URL(post.mediaUrl).pathname.split("/").filter(Boolean).map(decodeURIComponent).join("/");
    } catch { throw new ConflictException("Post media URL is invalid."); }
    const prefix = `social/quarantine/${creator.id}/`;
    if (!storageKey.startsWith(prefix) || !/^[0-9a-f-]{36}\.(jpg|png|webp|mp4|webm)$/.test(storageKey.slice(prefix.length))) {
      throw new ConflictException("Post media is not an owned quarantined upload.");
    }
    const isImageKey = /\.(jpg|png|webp)$/.test(storageKey);
    if ((post.mediaType === "IMAGE") !== isImageKey) throw new ConflictException("Post media type does not match its quarantined upload.");
    // The signed preview URL is an external capability: re-check before
    // minting it and before handing it back.
    await this.recheckUserWrite(context);
    const previewUrl = await this.mediaStorage.createQuarantinePreviewUrl(storageKey);
    await this.recheckUserWrite(context);
    return { id: post.id, mediaType: post.mediaType, previewUrl, expiresInSeconds: 60 };
  }

  async updatePostProducts(authorization: string | undefined, postId: string, productIds: string[]) {
    const context = await this.userContext(authorization);
    const { userId } = context;
    if (!Array.isArray(productIds) || productIds.length > 5 || new Set(productIds).size !== productIds.length) {
      throw new BadRequestException("Choose up to five different products.");
    }
    const creator = await this.prisma.creatorProfile.findUnique({ where: { userId }, select: { id: true } });
    if (!creator) throw new NotFoundException("Creator profile not found.");
    if (productIds.length) {
      const approved = await this.prisma.product.findMany({
        where: { id: { in: productIds }, status: "APPROVED", seller: { status: "APPROVED" }, category: { isActive: true } },
        select: { id: true },
      });
      if (approved.length !== productIds.length) throw new BadRequestException("Only currently approved ANAN products can be tagged.");
    }
    return this.prisma.$transaction(async (tx) => {
      await this.guardUserWrite(tx, context);
      // Claim the editable state before changing tags. A concurrent submit/review wins or loses atomically.
      const claimed = await tx.socialPost.updateMany({
        where: { id: postId, creatorProfileId: creator.id, status: { in: ["DRAFT", "REJECTED"] } },
        data: { updatedAt: new Date() },
      });
      if (!claimed.count) {
        const exists = await tx.socialPost.findFirst({ where: { id: postId, creatorProfileId: creator.id }, select: { status: true } });
        if (!exists) throw new NotFoundException("Post not found.");
        throw new ConflictException("Only draft or rejected posts can have their product tags edited.");
      }
      await tx.socialPostProduct.deleteMany({ where: { postId } });
      if (productIds.length) {
        await tx.socialPostProduct.createMany({ data: productIds.map((productId) => ({ postId, productId })) });
      }
      return tx.socialPost.findUniqueOrThrow({
        where: { id: postId },
        select: { id: true, status: true, products: { select: { product: { select: { id: true, nameEn: true, slug: true } } } } },
      });
    });
  }

  async createPost(authorization: string | undefined, input: CreateSocialPostDto) {
    void authorization; void input;
    throw new BadRequestException("External media URLs are disabled. Upload media through the controlled Creator Studio upload flow.");
  }

  private async approvedProductIds(productIds: string[] | undefined) {
    const unique = [...new Set(productIds ?? [])];
    if (unique.length > 5) throw new BadRequestException("A post can tag up to five products.");
    if (unique.length) {
      const approved = await this.prisma.product.findMany({
        where: { id: { in: unique }, status: "APPROVED", seller: { status: "APPROVED" }, category: { isActive: true } },
        select: { id: true },
      });
      if (approved.length !== unique.length) throw new BadRequestException("Only currently approved ANAN products can be tagged.");
    }
    return unique;
  }

  /** Creates a multi-media draft using the local development driver. */
  async composePost(authorization: string | undefined, input: ComposeSocialPostDto) {
    const creator = await this.creatorContextForWrite(authorization);
    if (!input.media?.length) throw new BadRequestException("Add at least one image or video.");
    const caption = cleanText(input.caption, 3000);
    if (input.clientPostId) {
      const existing = await this.prisma.socialPost.findFirst({
        where: { creatorProfileId: creator.id, clientPostId: input.clientPostId, deletedAt: null },
        select: { id: true },
      });
      if (existing) {
        // Idempotent replay returns the owner's draft: do not serve it to a
        // session revoked after the upfront check.
        await this.recheckUserWrite(creator);
        return this.publicPost(authorization, existing.id);
      }
    }
    const productIds = await this.approvedProductIds(input.productIds);
    if (!productIds.length) {
      throw new BadRequestException("Tag at least one ANAN product so shoppers can buy this look.");
    }
    const images = input.media.filter((item) => item.mediaType === "IMAGE");
    const videos = input.media.filter((item) => item.mediaType === "VIDEO");
    if (videos.length && (videos.length !== 1 || images.length)) throw new BadRequestException("A post can contain one video or up to ten images.");
    if (images.length > 10) throw new BadRequestException("A post can contain up to ten images.");
    if ((input.contentType === "VIDEO") !== Boolean(videos.length)) throw new BadRequestException("Content type and attached media do not match.");
    const prepared: Array<{ id: string; mediaType: "IMAGE" | "VIDEO"; mediaUrl: string; storageKey: string; altText: string | null; sortOrder: number }> = [];
    for (const [index, item] of input.media.entries()) {
      if (!item.dataBase64) throw new BadRequestException("Each attachment needs its media data.");
      // Writing the media file is an external side effect that cannot share
      // the database transaction: re-check immediately before each save. The
      // post transaction below still guards the outcome write.
      await this.recheckUserWrite(creator);
      const saved = item.mediaType === "VIDEO"
        ? await this.mediaStorage.saveLocalVideo(creator.id, item.dataBase64, item.altText)
        : await this.mediaStorage.saveLocalImage(creator.id, item.dataBase64, item.altText);
      const id = randomUUID();
      prepared.push({ id, mediaType: item.mediaType, mediaUrl: mediaPath(id), storageKey: saved.storageKey, altText: saved.altText, sortOrder: index });
    }
    const postId = randomUUID();
    const post = await this.prisma.$transaction(async (tx) => {
      await this.guardUserWrite(tx, creator);
      const created = await tx.socialPost.create({
        data: {
          id: postId, creatorProfileId: creator.id, mediaType: prepared[0].mediaType, mediaUrl: prepared[0].mediaUrl,
          caption, contentType: input.contentType as never, audience: input.audience as never,
          location: cleanText(input.location, 160), language: input.language ?? "en", clientPostId: input.clientPostId ?? null,
          status: "DRAFT",
          ...(productIds.length ? { products: { create: productIds.map((productId) => ({ productId })) } } : {}),
          media: { create: prepared.map((item) => ({ id: item.id, mediaType: item.mediaType, mediaUrl: item.mediaUrl, storageKey: item.storageKey, altText: item.altText, sortOrder: item.sortOrder, status: "READY" })) },
        },
        include: { media: { orderBy: { sortOrder: "asc" } }, products: { select: { product: { select: { id: true, nameEn: true, slug: true } } } } },
      });
      await tx.socialPostRevision.create({ data: { postId: created.id, editorUserId: creator.userId, snapshot: { caption, audience: input.audience, productIds, mediaCount: prepared.length } } });
      return created;
    });
    await this.syncTaxonomy(creator, post.id, creator.userId, caption);
    return {
      ...post,
      media: post.media.map((item) => ({ ...item, mediaUrl: item.mediaUrl })),
      hashtags: hashtagsIn(caption),
      products: post.products.map(({ product }) => ({ product })),
    };
  }

  async myPosts(authorization?: string) {
    const { userId } = await this.userContext(authorization);
    const creator = await this.prisma.creatorProfile.findUnique({ where: { userId }, select: { id: true } });
    if (!creator) return [];
    return this.prisma.socialPost.findMany({
      where: { creatorProfileId: creator.id },
      orderBy: { createdAt: "desc" }, take: 100,
      include: {
        products: { select: { product: { select: { id: true, nameEn: true, slug: true, pricePaisa: true } } } },
        media: { orderBy: { sortOrder: "asc" } },
        hashtags: { select: { hashtag: { select: { tag: true } } } },
      },
    });
  }

  async updatePost(authorization: string | undefined, id: string, input: UpdateSocialPostDto) {
    const creator = await this.creatorContextForWrite(authorization);
    const post = await this.prisma.socialPost.findFirst({ where: { id, creatorProfileId: creator.id, deletedAt: null }, include: { media: { orderBy: { sortOrder: "asc" } } } });
    if (!post) throw new NotFoundException("Post not found.");
    if (post.archivedAt) throw new ConflictException("Restore this post before editing it.");
    if (input.contentType && ((input.contentType === "VIDEO") !== post.media.some((item) => item.mediaType === "VIDEO"))) {
      throw new BadRequestException("Content type and attached media do not match.");
    }
    const productIds = input.productIds === undefined ? undefined : await this.approvedProductIds(input.productIds);
    const caption = input.caption === undefined ? post.caption : cleanText(input.caption, 3000);
    const nextStatus = post.status === "PUBLISHED" ? "PENDING_REVIEW" : post.status;
    const updated = await this.prisma.$transaction(async (tx) => {
      await this.guardUserWrite(tx, creator);
      await tx.socialPostRevision.create({ data: {
        postId: id, editorUserId: creator.userId,
        snapshot: { caption: post.caption, audience: post.audience, contentType: post.contentType, location: post.location, productIds: [] },
      } });
      if (productIds !== undefined) {
        await tx.socialPostProduct.deleteMany({ where: { postId: id } });
        if (productIds.length) await tx.socialPostProduct.createMany({ data: productIds.map((productId) => ({ postId: id, productId })) });
      }
      return tx.socialPost.update({
        where: { id },
        data: {
          ...(input.caption !== undefined ? { caption } : {}),
          ...(input.contentType ? { contentType: input.contentType as never } : {}),
          ...(input.audience ? { audience: input.audience as never } : {}),
          ...(input.location !== undefined ? { location: cleanText(input.location, 160) } : {}),
          ...(input.language ? { language: input.language } : {}),
          editedAt: new Date(),
          ...(nextStatus !== post.status ? { status: nextStatus as never, moderationNotes: null, reviewedAt: null, reviewedByUserId: null, publishedAt: null } : {}),
        },
        include: { media: { orderBy: { sortOrder: "asc" } }, products: { select: { product: { select: { id: true, nameEn: true, slug: true, pricePaisa: true } } } } },
      });
    });
    await this.syncTaxonomy(creator, id, creator.userId, updated.caption);
    return { ...updated, hashtags: hashtagsIn(updated.caption), edited: true, republishedForReview: nextStatus === "PENDING_REVIEW" };
  }

  async archivePost(authorization: string | undefined, id: string, archived: boolean) {
    const creator = await this.creatorContextForWrite(authorization);
    const result = await this.prisma.$transaction(async (tx) => {
      await this.guardUserWrite(tx, creator);
      return tx.socialPost.updateMany({
        where: { id, creatorProfileId: creator.id, deletedAt: null }, data: { archivedAt: archived ? new Date() : null },
      });
    });
    if (!result.count) throw new NotFoundException("Post not found.");
    return { id, archived };
  }

  async deletePost(authorization: string | undefined, id: string) {
    const creator = await this.creatorContextForWrite(authorization);
    const result = await this.prisma.$transaction(async (tx) => {
      await this.guardUserWrite(tx, creator);
      return tx.socialPost.updateMany({
        where: { id, creatorProfileId: creator.id, deletedAt: null },
        data: { deletedAt: new Date(), archivedAt: new Date(), status: "DRAFT" },
      });
    });
    if (!result.count) throw new NotFoundException("Post not found.");
    return { id, deleted: true };
  }

  async submitPost(authorization: string | undefined, id: string) {
    const creator = await this.creatorContextForWrite(authorization);
    const post = await this.prisma.socialPost.findFirst({
      where: { id, creatorProfileId: creator.id, deletedAt: null, archivedAt: null, status: { in: ["DRAFT", "REJECTED"] } },
      include: { media: { select: { id: true } }, _count: { select: { products: true } } },
    });
    if (!post) throw new ConflictException("Only your draft or rejected posts can be submitted for review.");
    if (!post.media.length && !post.mediaUrl) throw new ConflictException("Add media before submitting.");
    if (!post._count.products) {
      throw new ConflictException("Tag at least one ANAN product before submitting this post.");
    }
    return this.prisma.$transaction(async (tx) => {
      await this.guardUserWrite(tx, creator);
      return tx.socialPost.update({
        where: { id }, data: { status: "PENDING_REVIEW", moderationNotes: null, reviewedAt: null },
        include: { media: { orderBy: { sortOrder: "asc" } }, products: { select: { product: { select: { id: true, nameEn: true, slug: true } } } } },
      });
    });
  }

  private async feedViewer(authorization?: string) {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) return null;
    const session = await this.prisma.customerSession.findFirst({
      where: { tokenHash: sha256(match[1]), revokedAt: null, expiresAt: { gt: new Date() }, user: { isActive: true } },
      select: { userId: true },
    });
    return session?.userId ?? null;
  }

  private async feedBlockFilter(userId: string | null) {
    if (!userId) return [];
    const [blockedByMe, blockingMe] = await Promise.all([
      this.prisma.creatorBlock.findMany({ where: { blockerUserId: userId }, select: { creatorProfileId: true } }),
      this.prisma.creatorBlock.findMany({ where: { creator: { userId } }, select: { blockerUserId: true } }),
    ]);
    const blockedCreatorIds = blockedByMe.map((item) => item.creatorProfileId);
    const blockingUserIds = blockingMe.map((item) => item.blockerUserId);
    const blockerProfiles = blockingUserIds.length
      ? await this.prisma.creatorProfile.findMany({ where: { userId: { in: blockingUserIds } }, select: { id: true } })
      : [];
    return [...new Set([...blockedCreatorIds, ...blockerProfiles.map((item) => item.id)])];
  }

  private feedSelect(viewerId: string | null) {
    return {
      id: true, creatorProfileId: true, mediaType: true, mediaUrl: true, caption: true, createdAt: true, viewCount: true, shareCount: true,
      contentType: true, audience: true, location: true, language: true, productClickCount: true,
      creator: { select: { handle: true, displayName: true, avatarUrl: true, verifiedAt: true } },
      media: { orderBy: { sortOrder: "asc" as const }, select: { id: true, mediaType: true, mediaUrl: true, altText: true, sortOrder: true } },
      hashtags: { select: { hashtag: { select: { tag: true } } } },
      products: { where: { product: { status: "APPROVED" as const, seller: { status: "APPROVED" as const }, category: { isActive: true } } },
        select: { product: { select: { id: true, nameEn: true, slug: true, pricePaisa: true, stockOnHand: true, seller: { select: { storeName: true, storeSlug: true } } } } } },
      _count: { select: { likes: true, comments: { where: { status: "PUBLISHED" as const } } } },
      likes: { where: { userId: viewerId ?? "" }, select: { id: true } },
      saves: { where: { userId: viewerId ?? "" }, select: { id: true } },
    };
  }

  async publicFeed(limit?: string, authorization?: string, cursor?: string) {
    const parsed = Number(limit ?? 20);
    const take = Number.isInteger(parsed) ? Math.min(50, Math.max(1, parsed)) : 20;
    const viewerId = await this.feedViewer(authorization);
    const blockedCreatorIds = await this.feedBlockFilter(viewerId);
    const items = await this.prisma.socialPost.findMany({
      where: { status: "PUBLISHED", audience: "PUBLIC", deletedAt: null, archivedAt: null, creator: { user: { isActive: true } },
        ...(blockedCreatorIds.length ? { creatorProfileId: { notIn: blockedCreatorIds } } : {}) },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: take + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: this.feedSelect(viewerId),
    });
    return {
      items: items.slice(0, take).map((item) => this.mapFeedItem(item)),
      nextCursor: items.length > take ? items[take - 1]?.id ?? null : null,
    };
  }

  async followingFeed(authorization: string | undefined, limit?: string, cursor?: string) {
    const { userId } = await this.userContext(authorization);
    const parsed = Number(limit ?? 20);
    const take = Number.isInteger(parsed) ? Math.min(50, Math.max(1, parsed)) : 20;
    const blockedCreatorIds = await this.feedBlockFilter(userId);
    const follows = await this.prisma.creatorFollow.findMany({ where: { followerUserId: userId }, select: { creatorProfileId: true } });
    const followedIds = follows.map((item) => item.creatorProfileId).filter((id) => !blockedCreatorIds.includes(id));
    if (!followedIds.length) return { items: [], nextCursor: null };
    const items = await this.prisma.socialPost.findMany({
      where: { status: "PUBLISHED", audience: { in: ["PUBLIC", "FOLLOWERS"] }, deletedAt: null, archivedAt: null,
        creatorProfileId: { in: followedIds }, creator: { user: { isActive: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: take + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: this.feedSelect(userId),
    });
    return {
      items: items.slice(0, take).map((item) => this.mapFeedItem(item)),
      nextCursor: items.length > take ? items[take - 1]?.id ?? null : null,
    };
  }

  /** Normalizes a public feed row, keeping every money value a string. */
  private mapFeedItem(item: {
    id: string; mediaType: "IMAGE" | "VIDEO"; mediaUrl: string; caption: string | null; createdAt: Date;
    viewCount: number; shareCount: number;
    contentType?: string; audience?: string; location?: string | null; language?: string; productClickCount?: number;
    creator: { handle: string; displayName: string; avatarUrl: string | null; verifiedAt?: Date | null };
    media?: Array<{ id: string; mediaType: "IMAGE" | "VIDEO"; mediaUrl: string; altText: string | null; sortOrder: number }>;
    hashtags?: Array<{ hashtag: { tag: string } }>;
    products: Array<{ product: { id: string; nameEn: string; slug: string; pricePaisa: bigint; stockOnHand?: number; seller?: { storeName: string; storeSlug: string } } }>;
    _count: { likes: number; comments: number };
    likes: Array<{ id: string }>; saves: Array<{ id: string }>;
  }) {
    const media = item.media?.length
      ? item.media.map((entry) => ({ id: entry.id, mediaType: entry.mediaType, mediaUrl: entry.mediaUrl, altText: entry.altText, sortOrder: entry.sortOrder }))
      : [{ id: item.id, mediaType: item.mediaType, mediaUrl: item.mediaUrl, altText: item.caption, sortOrder: 0 }];
    return {
      id: item.id,
      mediaType: item.mediaType,
      mediaUrl: item.mediaUrl,
      media,
      caption: item.caption,
      createdAt: item.createdAt,
      viewCount: item.viewCount,
      shareCount: item.shareCount,
      contentType: item.contentType ?? "IMAGE",
      audience: item.audience ?? "PUBLIC",
      location: item.location ?? null,
      language: item.language ?? "en",
      productClickCount: item.productClickCount ?? 0,
      hashtags: item.hashtags?.map(({ hashtag }) => hashtag.tag) ?? [],
      creator: { ...item.creator, verified: Boolean(item.creator.verifiedAt) },
      products: item.products.map(({ product }) => ({ product: { ...product, pricePaisa: product.pricePaisa.toString() } })),
      likeCount: item._count.likes,
      commentCount: item._count.comments,
      likedByMe: item.likes.length > 0,
      savedByMe: item.saves.length > 0,
    };
  }


  async shopHighlights(limit?: string, authorization?: string) {
    const parsed = Number(limit ?? 6);
    const take = Number.isInteger(parsed) ? Math.min(12, Math.max(1, parsed)) : 6;
    const viewerId = await this.feedViewer(authorization);
    const blockedCreatorIds = await this.feedBlockFilter(viewerId);
    const items = await this.prisma.socialPost.findMany({
      where: {
        status: "PUBLISHED", audience: "PUBLIC", deletedAt: null, archivedAt: null, creator: { user: { isActive: true } },
        products: { some: { product: { status: "APPROVED", seller: { status: "APPROVED" }, category: { isActive: true } } } },
        ...(blockedCreatorIds.length ? { creatorProfileId: { notIn: blockedCreatorIds } } : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take,
      select: this.feedSelect(viewerId),
    });
    return {
      items: items.map((item) => this.mapFeedItem(item)),
    };
  }

  /** Single published post with its engagement state and approved comments. */
  async publicPost(authorization: string | undefined, postId: string) {
    const viewerId = await this.feedViewer(authorization);
    const blockedCreatorIds = await this.feedBlockFilter(viewerId);
    const post = await this.prisma.socialPost.findFirst({
      where: {
        id: postId, deletedAt: null, archivedAt: null, creator: { user: { isActive: true } },
        ...(blockedCreatorIds.length ? { creatorProfileId: { notIn: blockedCreatorIds } } : {}),
      },
      select: {
        ...this.feedSelect(viewerId),
        status: true,
        creator: { select: { userId: true, handle: true, displayName: true, avatarUrl: true, verifiedAt: true, bio: true } },
        comments: {
          where: { status: "PUBLISHED", user: { isActive: true } },
          orderBy: { createdAt: "asc" },
          take: 100,
          select: { id: true, body: true, parentId: true, createdAt: true, user: { select: { name: true } },
            _count: { select: { likes: true, replies: true } },
            likes: { where: { userId: viewerId ?? "" }, select: { id: true } } },
        },
      },
    });
    if (!post) throw new NotFoundException("Post not found.");
    const isOwner = Boolean(viewerId && post.creator.userId === viewerId);
    const isPublished = post.status === "PUBLISHED";
    let canView = isOwner || (isPublished && (post.audience === "PUBLIC" || post.audience === "UNLISTED"));
    if (!canView && isPublished && post.audience === "FOLLOWERS" && viewerId) {
      canView = Boolean(await this.prisma.creatorFollow.findUnique({
        where: { followerUserId_creatorProfileId: { followerUserId: viewerId, creatorProfileId: post.creatorProfileId } }, select: { id: true },
      }));
    }
    if (!canView) throw new NotFoundException("Post not found.");
    const { comments, status: _status, ...feedItem } = post;
    return { ...this.mapFeedItem(feedItem), status: post.status, comments };
  }

  /** Vertical Reels feed: published videos only, newest first, cursor paged. */
  async reelsFeed(limit?: string, authorization?: string, cursor?: string) {
    const parsed = Number(limit ?? 10);
    const take = Number.isInteger(parsed) ? Math.min(20, Math.max(1, parsed)) : 10;
    const viewerId = await this.feedViewer(authorization);
    const blockedCreatorIds = await this.feedBlockFilter(viewerId);
    const items = await this.prisma.socialPost.findMany({
      where: {
        status: "PUBLISHED", audience: "PUBLIC", mediaType: "VIDEO", deletedAt: null, archivedAt: null, creator: { user: { isActive: true } },
        ...(blockedCreatorIds.length ? { creatorProfileId: { notIn: blockedCreatorIds } } : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: take + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: this.feedSelect(viewerId),
    });
    return {
      items: items.slice(0, take).map((item) => this.mapFeedItem(item)),
      nextCursor: items.length > take ? items[take - 1]?.id ?? null : null,
    };
  }

  /**
   * Explore/trending grid. Ranks a bounded recent window in application code
   * instead of running an expensive aggregate over the whole table.
   */
  async exploreFeed(authorization?: string, limit?: string) {
    const parsed = Number(limit ?? 24);
    const take = Number.isInteger(parsed) ? Math.min(48, Math.max(1, parsed)) : 24;
    const windowDays = 30;
    const viewerId = await this.feedViewer(authorization);
    const blockedCreatorIds = await this.feedBlockFilter(viewerId);
    const candidates = await this.prisma.socialPost.findMany({
      where: {
        status: "PUBLISHED", audience: "PUBLIC", deletedAt: null, archivedAt: null, creator: { user: { isActive: true } },
        createdAt: { gte: new Date(Date.now() - windowDays * 86_400_000) },
        ...(blockedCreatorIds.length ? { creatorProfileId: { notIn: blockedCreatorIds } } : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 120,
      select: this.feedSelect(viewerId),
    });
    const score = (item: (typeof candidates)[number]) =>
      item._count.likes * 3 + item._count.comments * 2 + item.shareCount * 2 + Math.floor(item.viewCount / 25) + item.saves.length + item.productClickCount * 4;
    const ranked = [...candidates].sort((a, b) => score(b) - score(a) || b.createdAt.getTime() - a.createdAt.getTime());
    return {
      items: ranked.slice(0, take).map((item) => this.mapFeedItem(item)),
      windowDays,
      candidatePool: candidates.length,
      note: "Ranking uses recent likes, approved comments, saves, shares and views. No paid placement.",
    };
  }

  /** Counts one play. Views are per play, not per unique viewer. */
  async recordView(authorization: string | undefined, postId: string) {
    const viewer = await this.optionalUserContext(authorization);
    const viewerId = viewer?.userId ?? null;
    const post = await this.prisma.socialPost.findFirst({
      where: { id: postId, status: "PUBLISHED", creator: { user: { isActive: true } } },
      select: { id: true },
    });
    if (!post) throw new NotFoundException("Published post not found.");
    if (viewer) await this.enforceSocialRateLimit(viewer, "VIEW", 240);
    const updated = await this.prisma.$transaction(async (tx) => {
      if (viewer) await this.guardUserWrite(tx, viewer);
      return tx.socialPost.update({
        where: { id: postId },
        data: { viewCount: { increment: 1 } },
        select: { viewCount: true },
      });
    });
    return { id: postId, viewCount: updated.viewCount };
  }

  /** Counts one share action so trending ranking can use it. */
  async recordShare(authorization: string | undefined, postId: string) {
    const viewer = await this.optionalUserContext(authorization);
    const viewerId = viewer?.userId ?? null;
    const post = await this.prisma.socialPost.findFirst({
      where: { id: postId, status: "PUBLISHED", creator: { user: { isActive: true } } },
      select: { id: true, mediaUrl: true, mediaType: true, creator: { select: { userId: true } } },
    });
    if (!post) throw new NotFoundException("Published post not found.");
    if (viewer) await this.enforceSocialRateLimit(viewer, "SHARE", 30);
    const updated = await this.prisma.$transaction(async (tx) => {
      if (viewer) await this.guardUserWrite(tx, viewer);
      const postUpdated = await tx.socialPost.update({ where: { id: postId }, data: { shareCount: { increment: 1 } }, select: { shareCount: true } });
      await tx.socialShare.create({ data: { postId, userId: viewerId ?? null, channel: "LINK" } });
      if (post.creator.userId !== viewerId) {
        await tx.socialNotification.create({ data: {
          recipientUserId: post.creator.userId, actorUserId: viewerId ?? null, postId, type: "POST_SHARE", message: "Someone shared your post.",
        } });
      }
      return postUpdated;
    });
    return { id: postId, shareCount: updated.shareCount, mediaUrl: post.mediaUrl, mediaType: post.mediaType };
  }

  async recordProductClick(authorization: string | undefined, postId: string, productId: string) {
    const viewer = await this.optionalUserContext(authorization);
    const viewerId = viewer?.userId ?? null;
    if (viewer) await this.enforceSocialRateLimit(viewer, "PRODUCT_CLICK", 60);
    const post = await this.prisma.socialPost.findFirst({ where: { id: postId, status: "PUBLISHED", deletedAt: null }, select: { id: true, creatorProfileId: true, creator: { select: { userId: true } } } });
    if (!post) throw new NotFoundException("Published post not found.");
    const tagged = await this.prisma.socialPostProduct.findUnique({ where: { postId_productId: { postId, productId } }, select: { id: true } });
    if (!tagged) throw new NotFoundException("Product is not tagged in this post.");
    const minted = await this.prisma.$transaction(async (tx) => {
      if (viewer) await this.guardUserWrite(tx, viewer);
      await tx.socialPost.update({ where: { id: postId }, data: { productClickCount: { increment: 1 } } });
      await tx.socialProductClick.create({ data: { postId, productId, userId: viewerId ?? null } });
      // KI-042: the click also mints the single-use attribution token the
      // browser carries into checkout; only its hash is stored.
      return this.attributionService().mintForClick(tx, {
        postId, productId, creatorProfileId: post.creatorProfileId, clickedByUserId: viewerId ?? null,
      });
    });
    return { postId, productId, recorded: true, ...minted };
  }

  async moderationQueue(authorization: string | undefined, status?: string) {
    await this.adminContext(authorization);
    if (status && !["PENDING_REVIEW", "PUBLISHED", "REJECTED", "HIDDEN"].includes(status)) throw new BadRequestException("Invalid moderation status.");
    const posts = await this.prisma.socialPost.findMany({
      where: status ? { status: status as "PENDING_REVIEW" | "PUBLISHED" | "REJECTED" | "HIDDEN" } : { status: "PENDING_REVIEW" },
      orderBy: { createdAt: "asc" }, take: 100,
      include: { creator: { select: { handle: true, displayName: true } } },
    });
    return Promise.all(posts.map(async (post) => {
      if (!post.mediaUrl.includes("/social/quarantine/")) return post;
      let key: string;
      try { key = new URL(post.mediaUrl).pathname.split("/").filter(Boolean).map(decodeURIComponent).join("/"); }
      catch { throw new ConflictException("Quarantined media URL is invalid."); }
      return { ...post, mediaUrl: await this.mediaStorage.createQuarantinePreviewUrl(key) };
    }));
  }

  async processPostMedia(authorization: string | undefined, id: string) {
    const admin = await this.adminContext(authorization);
    const adminUserId = admin.userId;
    const post = await this.prisma.socialPost.findUnique({ where: { id }, select: { id: true, status: true, mediaType: true, mediaUrl: true } });
    if (!post) throw new NotFoundException("Post not found.");
    if (post.status !== "PENDING_REVIEW") throw new ConflictException("Only pending posts can be processed.");
    let storageKey: string;
    try { storageKey = new URL(post.mediaUrl).pathname.split("/").filter(Boolean).map(decodeURIComponent).join("/"); }
    catch { throw new ConflictException("Post media URL is invalid."); }
    if (!storageKey.startsWith("social/quarantine/")) throw new ConflictException("Post media is not in quarantine.");
    // External media worker: re-check immediately before the call; the
    // transaction recording its outcome takes the in-transaction guard.
    await this.recheckAdminWrite(admin);
    const processed = await this.mediaStorage.processQuarantinedMedia(storageKey, post.mediaType);
    await this.prisma.$transaction(async (tx) => {
      await this.guardAdminWrite(tx, admin);
      const updated = await tx.socialPost.updateMany({
        where: { id, status: "PENDING_REVIEW", mediaUrl: post.mediaUrl },
        data: { mediaUrl: processed.mediaUrl },
      });
      if (!updated.count) throw new ConflictException("Post changed while media was processing; review the post again.");
      await tx.adminAuditLog.create({ data: {
        actorUserId: adminUserId, action: "SOCIAL_POST_MEDIA_PROCESSED", targetType: "SocialPost", targetId: id,
        metadata: { pipelineVersion: processed.receipt.pipelineVersion, outputContentType: processed.receipt.contentType, outputSizeBytes: processed.receipt.sizeBytes, sha256: processed.receipt.sha256 },
      } });
    });
    return { id, status: post.status, mediaProcessed: true, mediaUrl: processed.mediaUrl, pipelineVersion: processed.receipt.pipelineVersion };
  }

  /**
   * Advisory risk score for a post's caption. Human moderators keep the final
   * decision: this method never changes the post's status or media. Returns a
   * 503 when the Social Intelligence service is not configured or does not
   * answer, so the caller cannot mistake a missing signal for a safe score.
   */
  async moderationScore(authorization: string | undefined, id: string) {
    const admin = await this.adminContext(authorization);
    const adminUserId = admin.userId;
    const post = await this.prisma.socialPost.findUnique({
      where: { id },
      select: { id: true, caption: true, creator: { select: { userId: true } } },
    });
    if (!post) throw new NotFoundException("Post not found.");
    if (!this.socialAi.configured) {
      throw new ServiceUnavailableException("The moderation assistant is not configured on this deployment.");
    }
    await this.recheckAdminWrite(admin);
    const score = await this.socialAi.moderationScore({ text: post.caption ?? "" });
    if (!score) {
      throw new ServiceUnavailableException("The moderation assistant did not answer. Try again in a moment.");
    }
    // The audit write records the outcome behind the guard. A failed audit
    // insert stays non-fatal as before, but a guard refusal (session revoked
    // or permission removed during the AI call) must not hand back the score.
    await this.prisma.$transaction(async (tx) => {
      await this.guardAdminWrite(tx, admin);
      await tx.adminAuditLog.create({
        data: {
          actorUserId: adminUserId, action: "SOCIAL_MODERATION_SCORE", targetType: "SocialPost", targetId: id,
          metadata: { risk: score.risk, labels: score.labels, recommendedAction: score.recommendedAction },
        },
      });
    }).catch((error: unknown) => {
      if (error instanceof UnauthorizedException || error instanceof ForbiddenException) throw error;
      return undefined;
    });
    return {
      id: post.id,
      ...score,
      advisory: "Advisory risk signals only. Publishing and enforcement stay with the NestJS moderation workflow.",
    };
  }

  async reviewPost(authorization: string | undefined, id: string, input: { action: "APPROVE" | "REJECT"; notes?: string }) {
    const admin = await this.adminContext(authorization);
    const adminUserId = admin.userId;
    if (!["APPROVE", "REJECT"].includes(input.action) || (input.notes?.length ?? 0) > 1000) throw new BadRequestException("Invalid moderation decision.");
    return this.prisma.$transaction(async (tx) => {
      await this.guardAdminWrite(tx, admin);
      const reason = input.action === "REJECT" ? this.requireModerationReason(input.notes) : input.notes?.trim() || null;
      const candidate = await tx.socialPost.findUnique({ where: { id }, select: { status: true, mediaUrl: true, creatorProfileId: true, creator: { select: { userId: true } } } });
      if (!candidate) throw new NotFoundException("Post not found.");
      if (candidate.status !== "PENDING_REVIEW") throw new ConflictException("Only pending posts can be reviewed.");
      if (input.action === "APPROVE") {
        if (candidate.mediaUrl.includes("/social/quarantine/")) {
          throw new ConflictException("This media is still quarantined. It must pass the media safety pipeline before publication.");
        }
        const followers = await tx.creatorFollow.findMany({ where: { creatorProfileId: candidate.creatorProfileId }, select: { followerUserId: true }, take: 200 });
        if (followers.length) {
          await tx.socialNotification.createMany({ data: followers.map((follower) => ({
            recipientUserId: follower.followerUserId, actorUserId: candidate.creator.userId, postId: id, type: "NEW_POST", message: "A creator you follow published something new.",
          })), skipDuplicates: true });
        }
        await tx.socialFeedEvent.create({ data: { actorUserId: candidate.creator.userId, postId: id, type: "POST_PUBLISHED", metadata: { reviewedByUserId: adminUserId } } });
      }
      const result = await tx.socialPost.updateMany({
        where: { id, status: "PENDING_REVIEW" },
        data: {
          status: input.action === "APPROVE" ? "PUBLISHED" : "REJECTED",
          publishedAt: input.action === "APPROVE" ? new Date() : null,
          moderationNotes: reason, reviewedAt: new Date(), reviewedByUserId: adminUserId,
        },
      });
      if (!result.count) throw new ConflictException("Only pending posts can be reviewed.");
      const updated = await tx.socialPost.findUniqueOrThrow({ where: { id } });
      await this.logModeration(adminUserId, "SocialPost", id, "POST_" + input.action, reason, undefined, tx);
      await this.notifyModeration(tx, adminUserId, candidate.creator.userId,
        input.action === "APPROVE"
          ? "Your post passed moderation and is now live."
          : `Your post was not approved. Reason: ${reason} You can edit it, resubmit, or appeal from your profile.`,
        id);
      return updated;
    });
  }

  async reportPost(authorization: string | undefined, postId: string, input: { reason: string; details?: string }) {
    const context = await this.userContext(authorization);
    const reporterUserId = context.userId;
    const post = await this.prisma.socialPost.findFirst({
      where: { id: postId, status: "PUBLISHED", creator: { user: { isActive: true } } },
      select: { id: true, creator: { select: { userId: true } } },
    });
    if (!post) throw new NotFoundException("Published post not found.");
    if (post.creator.userId === reporterUserId) throw new BadRequestException("You cannot report your own post.");
    await this.enforceSocialRateLimit(context, "REPORT", 5);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.guardUserWrite(tx, context);
        return tx.socialPostReport.create({
          data: { postId, reporterUserId, reason: input.reason as never, details: input.details?.trim() || null },
          select: { id: true, reason: true, status: true, createdAt: true },
        });
      });
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
        throw new ConflictException("You have already reported this post.");
      }
      throw error;
    }
  }

  async blockCreator(authorization: string | undefined, handle: string) {
    const context = await this.userContext(authorization);
    const blockerUserId = context.userId;
    const creator = await this.prisma.creatorProfile.findFirst({
      where: { handle: handle.toLowerCase(), user: { isActive: true } }, select: { id: true, userId: true },
    });
    if (!creator) throw new NotFoundException("Creator not found.");
    if (creator.userId === blockerUserId) throw new BadRequestException("You cannot block your own creator profile.");
    await this.prisma.$transaction(async (tx) => {
      await this.guardUserWrite(tx, context);
      await tx.creatorBlock.upsert({
        where: { blockerUserId_creatorProfileId: { blockerUserId, creatorProfileId: creator.id } },
        create: { blockerUserId, creatorProfileId: creator.id },
        update: {},
      });
    });
    return { blocked: true, handle: handle.toLowerCase() };
  }

  async myBlockedCreators(authorization?: string) {
    const { userId: blockerUserId } = await this.userContext(authorization);
    const blocks = await this.prisma.creatorBlock.findMany({
      where: { blockerUserId }, orderBy: { createdAt: "desc" },
      select: { createdAt: true, creator: { select: { handle: true, displayName: true, avatarUrl: true } } },
    });
    return blocks.map((block) => ({ ...block.creator, blockedAt: block.createdAt }));
  }

  async creatorBlockStatus(authorization: string | undefined, handle: string) {
    const { userId: blockerUserId } = await this.userContext(authorization);
    const creator = await this.prisma.creatorProfile.findUnique({ where: { handle: handle.toLowerCase() }, select: { id: true } });
    if (!creator) throw new NotFoundException("Creator not found.");
    const block = await this.prisma.creatorBlock.findUnique({ where: { blockerUserId_creatorProfileId: { blockerUserId, creatorProfileId: creator.id } }, select: { id: true } });
    return { blocked: Boolean(block), handle: handle.toLowerCase() };
  }

  async unblockCreator(authorization: string | undefined, handle: string) {
    const context = await this.userContext(authorization);
    const blockerUserId = context.userId;
    const creator = await this.prisma.creatorProfile.findUnique({ where: { handle: handle.toLowerCase() }, select: { id: true } });
    if (!creator) {
      await this.recheckUserWrite(context);
      return { blocked: false, handle: handle.toLowerCase() };
    }
    await this.prisma.$transaction(async (tx) => {
      await this.guardUserWrite(tx, context);
      await tx.creatorBlock.deleteMany({ where: { blockerUserId, creatorProfileId: creator.id } });
    });
    return { blocked: false, handle: handle.toLowerCase() };
  }

  async moderationReports(authorization: string | undefined, status?: string, reason?: string) {
    await this.adminContext(authorization);
    const where = this.queueFilter(status, reason);
    const rows = await this.prisma.socialPostReport.findMany({
      where, orderBy: { createdAt: "asc" }, take: 100,
      select: {
        id: true, reason: true, details: true, status: true, createdAt: true, postId: true,
        reviewNotes: true, reviewedAt: true,
        post: { select: { id: true, mediaType: true, mediaUrl: true, caption: true, status: true, creator: { select: { handle: true, displayName: true } } } },
      },
    });
    const openCounts = rows.length
      ? await this.prisma.socialPostReport.groupBy({
          by: ["postId"], where: { status: "OPEN", postId: { in: [...new Set(rows.map((row) => row.postId))] } },
          _count: { _all: true },
        })
      : [];
    const counts = new Map(openCounts.map((row) => [row.postId, row._count._all]));
    const now = new Date();
    return sortByModerationPriority(rows.map((row) => ({
      ...row,
      queue: moderationPriority(row.reason, row.createdAt, now, counts.get(row.postId) ?? 1),
    })));
  }

  async reviewReport(authorization: string | undefined, id: string, input: { action: "DISMISS" | "HIDE_POST"; notes?: string }) {
    const admin = await this.adminContext(authorization);
    const adminUserId = admin.userId;
    return this.prisma.$transaction(async (tx) => {
      await this.guardAdminWrite(tx, admin);
      const reason = this.requireModerationReason(input.notes);
      const report = await tx.socialPostReport.findUnique({
        where: { id },
        select: { id: true, postId: true, status: true, reporterUserId: true, post: { select: { creator: { select: { userId: true } } } } },
      });
      if (!report) throw new NotFoundException("Report not found.");
      if (report.status !== "OPEN") throw new ConflictException("This report has already been reviewed.");
      let hidden = false;
      if (input.action === "HIDE_POST") {
        const result = await tx.socialPost.updateMany({
          where: { id: report.postId, status: "PUBLISHED" },
          data: { status: "HIDDEN", moderationNotes: reason, reviewedAt: new Date(), reviewedByUserId: adminUserId },
        });
        hidden = result.count > 0;
      }
      const updated = await tx.socialPostReport.update({
        where: { id },
        data: {
          status: input.action === "DISMISS" ? "DISMISSED" : "ACTION_TAKEN",
          reviewNotes: reason, reviewedByUserId: adminUserId, reviewedAt: new Date(),
        },
        select: { id: true, status: true, reviewNotes: true, reviewedAt: true },
      });
      await this.logModeration(adminUserId, "SocialPostReport", id, "REPORT_" + input.action, reason, { postId: report.postId }, tx);
      await this.notifyModeration(tx, adminUserId, report.reporterUserId,
        input.action === "DISMISS"
          ? "Your report was reviewed and no policy violation was found, so no action was taken. Thank you for reporting."
          : hidden
            ? "Your report was reviewed and the post has been hidden. Thank you for reporting."
            : "Your report was reviewed and action has been taken. Thank you for reporting.",
        report.postId);
      if (hidden) {
        await this.notifyModeration(tx, adminUserId, report.post.creator.userId,
          `Your post was hidden by moderation. Reason: ${reason} You can appeal from your profile.`,
          report.postId);
      }
      return updated;
    });
  }


  async followCreator(authorization: string | undefined, handle: string) {
    const context = await this.userContext(authorization);
    const followerUserId = context.userId;
    const creator = await this.prisma.creatorProfile.findFirst({ where: { handle: handle.toLowerCase(), user: { isActive: true } }, select: { id: true, userId: true, displayName: true } });
    if (!creator) throw new NotFoundException("Creator not found.");
    await this.enforceSocialRateLimit(context, "FOLLOW", 20);
    if (creator.userId === followerUserId) throw new BadRequestException("You cannot follow yourself.");
    const existing = await this.prisma.creatorFollow.findUnique({ where: { followerUserId_creatorProfileId: { followerUserId, creatorProfileId: creator.id } }, select: { id: true } });
    if (existing) await this.recheckUserWrite(context);
    if (!existing) {
      try {
        await this.prisma.$transaction(async (tx) => {
          await this.guardUserWrite(tx, context);
          await tx.creatorFollow.create({ data: { followerUserId, creatorProfileId: creator.id } });
          await tx.socialNotification.create({ data: {
            recipientUserId: creator.userId, actorUserId: followerUserId, type: "NEW_FOLLOW",
            message: "Someone started following your creator profile.",
          } });
        });
      } catch (error) {
        if (!(typeof error === "object" && error !== null && "code" in error && error.code === "P2002")) throw error;
      }
    }
    return { following: true, handle: handle.toLowerCase() };
  }

  async unfollowCreator(authorization: string | undefined, handle: string) {
    const context = await this.userContext(authorization);
    const followerUserId = context.userId;
    const creator = await this.prisma.creatorProfile.findUnique({ where: { handle: handle.toLowerCase() }, select: { id: true } });
    if (!creator) {
      await this.recheckUserWrite(context);
      return { following: false, handle: handle.toLowerCase() };
    }
    await this.prisma.$transaction(async (tx) => {
      await this.guardUserWrite(tx, context);
      await tx.creatorFollow.deleteMany({ where: { followerUserId, creatorProfileId: creator.id } });
    });
    return { following: false, handle: handle.toLowerCase() };
  }

  async myAnalytics(authorization?: string) {
    const { userId } = await this.userContext(authorization);
    const creator = await this.prisma.creatorProfile.findUnique({
      where: { userId },
      select: { id: true, handle: true, displayName: true, createdAt: true },
    });
    if (!creator) throw new NotFoundException("Create your Creator Profile to view analytics.");

    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const [followers, newFollowers, publishedPosts, pendingPosts, rejectedPosts, likes, comments, views, topPosts, productClicks] = await Promise.all([
      this.prisma.creatorFollow.count({ where: { creatorProfileId: creator.id } }),
      this.prisma.creatorFollow.count({ where: { creatorProfileId: creator.id, createdAt: { gte: since } } }),
      this.prisma.socialPost.count({ where: { creatorProfileId: creator.id, status: "PUBLISHED" } }),
      this.prisma.socialPost.count({ where: { creatorProfileId: creator.id, status: "PENDING_REVIEW" } }),
      this.prisma.socialPost.count({ where: { creatorProfileId: creator.id, status: "REJECTED" } }),
      this.prisma.socialPostLike.count({ where: { post: { creatorProfileId: creator.id, status: "PUBLISHED" }, createdAt: { gte: since } } }),
      this.prisma.socialPostComment.count({ where: { post: { creatorProfileId: creator.id, status: "PUBLISHED" }, status: "PUBLISHED", createdAt: { gte: since } } }),
      this.prisma.socialPost.aggregate({
        where: { creatorProfileId: creator.id, status: "PUBLISHED" },
        _sum: { viewCount: true, shareCount: true },
      }),
      this.prisma.socialPost.findMany({
        where: { creatorProfileId: creator.id, status: "PUBLISHED", deletedAt: null },
        orderBy: { createdAt: "desc" }, take: 10,
        select: { id: true, caption: true, mediaType: true, createdAt: true,
          _count: { select: { likes: true, comments: { where: { status: "PUBLISHED" } } } } },
      }),
      this.prisma.socialProductClick.count({ where: { post: { creatorProfileId: creator.id }, createdAt: { gte: since } } }),
    ]);

    const interactions30d = likes + comments;
    return {
      creator: { handle: creator.handle, displayName: creator.displayName, memberSince: creator.createdAt },
      period: { days: 30, since },
      audience: { followers, newFollowers30d: newFollowers },
      content: { publishedPosts, pendingPosts, rejectedPosts, totalViews: views._sum.viewCount ?? 0, totalShares: views._sum.shareCount ?? 0 },
      engagement: { likes30d: likes, comments30d: comments, interactions30d, productClicks },
      commerce: { productClicks30d: productClicks },
      topPosts: topPosts.map((post) => ({
        id: post.id, caption: post.caption, mediaType: post.mediaType, createdAt: post.createdAt,
        likes: post._count.likes, comments: post._count.comments,
      })),
      note: "Views are counted per play of a post's media; unique reach and impressions are not available.",
    };
  }

  async creatorStats(handle: string, authorization?: string) {
    const creator = await this.prisma.creatorProfile.findFirst({
      where: { handle: handle.toLowerCase(), user: { isActive: true } },
      select: { id: true, userId: true, handle: true, displayName: true, verifiedAt: true, coverUrl: true, _count: { select: { followers: true, posts: true } } },
    });
    if (!creator) throw new NotFoundException("Creator not found.");
    const viewerId = await this.optionalUserId(authorization);
    const [publishedPosts, likes, following, followingCount] = await Promise.all([
      this.prisma.socialPost.count({ where: { creatorProfileId: creator.id, status: "PUBLISHED", deletedAt: null } }),
      this.prisma.socialPostLike.count({ where: { post: { creatorProfileId: creator.id, status: "PUBLISHED" } } }),
      viewerId ? this.prisma.creatorFollow.findUnique({ where: { followerUserId_creatorProfileId: { followerUserId: viewerId, creatorProfileId: creator.id } }, select: { id: true } }) : null,
      this.prisma.creatorFollow.count({ where: { followerUserId: creator.userId } }),
    ]);
    return { handle: creator.handle, displayName: creator.displayName, followers: creator._count.followers, followingCount, publishedPosts, likes, following: Boolean(following), verified: Boolean(creator.verifiedAt) };
  }

  private async optionalUserId(authorization?: string): Promise<string | null> {
    return (await this.optionalUserContext(authorization))?.userId ?? null;
  }

  /**
   * Optional-auth identity for public engagement writes (view/share/click/
   * story view). No token, or a token that is already invalid upfront, stays
   * anonymous exactly as before. A presented live session is carried into
   * the write so the guard can refuse attribution to a session revoked
   * mid-request instead of silently recording it.
   */
  private async optionalUserContext(authorization?: string): Promise<SocialUserContext | null> {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) return null;
    const session = await this.prisma.customerSession.findFirst({
      where: { tokenHash: sha256(match[1]), revokedAt: null, expiresAt: { gt: new Date() }, user: { isActive: true } },
      select: { id: true, userId: true, user: { select: { role: true } } },
    });
    return session ? { userId: session.userId, sessionId: session.id, role: session.user.role } : null;
  }

  async toggleLike(authorization: string | undefined, postId: string) {
    const context = await this.userContext(authorization);
    const { userId } = context;
    const post = await this.prisma.socialPost.findFirst({ where: { id: postId, status: "PUBLISHED", creator: { user: { isActive: true } } }, select: { id: true, creator: { select: { userId: true } } } });
    if (!post) throw new NotFoundException("Published post not found.");
    await this.enforceSocialRateLimit(context, "LIKE", 60);
    const existing = await this.prisma.socialPostLike.findUnique({ where: { userId_postId: { userId, postId } }, select: { id: true } });
    if (existing) {
      await this.prisma.$transaction(async (tx) => {
        await this.guardUserWrite(tx, context);
        await tx.socialPostLike.delete({ where: { id: existing.id } });
      });
      return { liked: false, likes: await this.prisma.socialPostLike.count({ where: { postId } }) };
    }
    await this.prisma.$transaction(async (tx) => {
      await this.guardUserWrite(tx, context);
      await tx.socialPostLike.create({ data: { userId, postId } });
      if (post.creator.userId !== userId) await tx.socialNotification.create({ data: {
        recipientUserId: post.creator.userId, actorUserId: userId, postId, type: "POST_LIKE", message: "Someone liked your post.",
      } });
    });
    return { liked: true, likes: await this.prisma.socialPostLike.count({ where: { postId } }) };
  }

  async createComment(authorization: string | undefined, postId: string, input: { body: string; parentId?: string }) {
    const context = await this.userContext(authorization);
    const { userId } = context;
    const post = await this.prisma.socialPost.findFirst({
      where: { id: postId, status: "PUBLISHED", creator: { user: { isActive: true } } },
      select: { id: true, creator: { select: { userId: true } } },
    });
    if (!post) throw new NotFoundException("Published post not found.");
    await this.enforceSocialRateLimit(context, "COMMENT", 12);
    const body = input.body.trim();
    if (!body || body.length > 1000) throw new BadRequestException("Comment must be between 1 and 1000 characters.");
    if (input.parentId) {
      const parent = await this.prisma.socialPostComment.findFirst({ where: { id: input.parentId, postId, status: "PUBLISHED" }, select: { id: true, userId: true } });
      if (!parent) throw new BadRequestException("The comment being replied to is not in this post.");
    }
    const created = await this.prisma.$transaction(async (tx) => {
      await this.guardUserWrite(tx, context);
      const comment = await tx.socialPostComment.create({
        data: { userId, postId, parentId: input.parentId ?? null, body, status: "PUBLISHED" },
        select: { id: true, body: true, parentId: true, status: true, createdAt: true, user: { select: { name: true } } },
      });
      const notify = new Set<string>();
      if (post.creator.userId !== userId) notify.add(post.creator.userId);
      if (input.parentId) {
        const parent = await tx.socialPostComment.findUnique({ where: { id: input.parentId }, select: { userId: true } });
        if (parent && parent.userId !== userId) notify.add(parent.userId);
      }
      const handles = mentionsIn(body);
      if (handles.length) {
        const mentioned = await tx.creatorProfile.findMany({ where: { handle: { in: handles }, user: { isActive: true } }, select: { userId: true }, take: 10 });
        for (const creator of mentioned) if (creator.userId !== userId) notify.add(creator.userId);
      }
      if (notify.size) {
        await tx.socialNotification.createMany({ data: [...notify].map((recipientUserId) => ({
          recipientUserId, actorUserId: userId, postId, type: "NEW_COMMENT", message: input.parentId ? "Someone replied to a comment on your post." : "Someone commented on your post.",
        })), skipDuplicates: true });
      }
      return comment;
    });
    return { ...created, likeCount: 0, likedByMe: false, replyCount: 0 };
  }

  async publicComments(postId: string, limit?: string) {
    const parsed = Number(limit ?? 30);
    const take = Number.isInteger(parsed) ? Math.min(100, Math.max(1, parsed)) : 30;
    const post = await this.prisma.socialPost.findFirst({ where: { id: postId, status: "PUBLISHED", deletedAt: null }, select: { id: true } });
    if (!post) throw new NotFoundException("Published post not found.");
    return this.prisma.socialPostComment.findMany({
      where: { postId, status: "PUBLISHED", user: { isActive: true } }, orderBy: { createdAt: "asc" }, take,
      select: { id: true, body: true, parentId: true, createdAt: true, user: { select: { name: true } },
        _count: { select: { likes: true, replies: true } },
        likes: { where: { userId: "" }, select: { id: true } } },
    });
  }

  async toggleCommentLike(authorization: string | undefined, commentId: string) {
    const context = await this.userContext(authorization);
    const { userId } = context;
    const comment = await this.prisma.socialPostComment.findFirst({ where: { id: commentId, status: "PUBLISHED" }, select: { id: true } });
    if (!comment) throw new NotFoundException("Comment not found.");
    const existing = await this.prisma.socialCommentLike.findUnique({ where: { commentId_userId: { commentId, userId } }, select: { id: true } });
    if (existing) {
      await this.prisma.$transaction(async (tx) => {
        await this.guardUserWrite(tx, context);
        await tx.socialCommentLike.delete({ where: { id: existing.id } });
      });
      return { liked: false, likeCount: await this.prisma.socialCommentLike.count({ where: { commentId } }) };
    }
    await this.prisma.$transaction(async (tx) => {
      await this.guardUserWrite(tx, context);
      await tx.socialCommentLike.create({ data: { commentId, userId } });
    });
    return { liked: true, likeCount: await this.prisma.socialCommentLike.count({ where: { commentId } }) };
  }

  async reportComment(authorization: string | undefined, commentId: string, input: { reason: string; details?: string }) {
    const context = await this.userContext(authorization);
    const reporterUserId = context.userId;
    const comment = await this.prisma.socialPostComment.findFirst({ where: { id: commentId, status: "PUBLISHED", user: { isActive: true } }, select: { id: true, userId: true } });
    if (!comment) throw new NotFoundException("Comment not found.");
    if (comment.userId === reporterUserId) throw new BadRequestException("You cannot report your own comment.");
    await this.enforceSocialRateLimit(context, "REPORT", 5);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.guardUserWrite(tx, context);
        return tx.socialCommentReport.create({
          data: { commentId, reporterUserId, reason: input.reason as never, details: cleanText(input.details, 1000) },
          select: { id: true, reason: true, status: true, createdAt: true },
        });
      });
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") throw new ConflictException("You have already reported this comment.");
      throw error;
    }
  }

  async reportCreator(authorization: string | undefined, handle: string, input: { reason: string; details?: string }) {
    const creator = await this.prisma.creatorProfile.findFirst({ where: { handle: handle.toLowerCase(), user: { isActive: true } }, select: { userId: true } });
    if (!creator) throw new NotFoundException("Creator not found.");
    return this.reportUser(authorization, creator.userId, input);
  }

  async reportUser(authorization: string | undefined, reportedUserId: string, input: { reason: string; details?: string }) {
    const context = await this.userContext(authorization);
    const reporterUserId = context.userId;
    if (reportedUserId === reporterUserId) throw new BadRequestException("You cannot report yourself.");
    const target = await this.prisma.user.findFirst({ where: { id: reportedUserId, isActive: true }, select: { id: true } });
    if (!target) throw new NotFoundException("User not found.");
    await this.enforceSocialRateLimit(context, "REPORT", 5);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.guardUserWrite(tx, context);
        return tx.socialUserReport.create({
          data: { reporterUserId, reportedUserId, reason: input.reason as never, details: cleanText(input.details, 1000) },
          select: { id: true, reason: true, status: true, createdAt: true },
        });
      });
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") throw new ConflictException("You have already reported this user.");
      throw error;
    }
  }

  async reviewComment(authorization: string | undefined, id: string, input: { action: "APPROVE" | "HIDE" | "REMOVE"; notes?: string }) {
    const admin = await this.adminContext(authorization);
    const adminUserId = admin.userId;
    const status = input.action === "APPROVE" ? "PUBLISHED" : input.action === "HIDE" ? "HIDDEN" : "REMOVED";
    return this.prisma.$transaction(async (tx) => {
      await this.guardAdminWrite(tx, admin);
      const reason = input.action === "APPROVE" ? input.notes?.trim() || null : this.requireModerationReason(input.notes);
      const comment = await tx.socialPostComment.findUnique({ where: { id }, select: { id: true, status: true, userId: true, postId: true, post: { select: { creator: { select: { userId: true } } } } } });
      if (!comment) throw new NotFoundException("Comment not found.");
      if (comment.status !== "PENDING_REVIEW") throw new ConflictException("Only pending comments can be reviewed.");
      const updated = await tx.socialPostComment.update({ where: { id }, data: { status, moderationNote: reason, reviewedAt: new Date(), reviewedByUserId: adminUserId }, select: { id: true, status: true, reviewedAt: true } });
      if (status === "PUBLISHED") await tx.socialNotification.create({ data: { recipientUserId: comment.post.creator.userId, actorUserId: adminUserId, type: "NEW_COMMENT", message: "A new comment on your post was approved." } });
      else await this.notifyModeration(tx, adminUserId, comment.userId,
        `Your comment was ${status === "HIDDEN" ? "hidden" : "removed"} by moderation. Reason: ${reason}`, comment.postId);
      await this.logModeration(adminUserId, "SocialPostComment", id, "COMMENT_" + input.action, reason, undefined, tx);
      return updated;
    });
  }

  async toggleSave(authorization: string | undefined, postId: string) {
    const context = await this.userContext(authorization);
    const { userId } = context;
    const post = await this.prisma.socialPost.findFirst({ where: { id: postId, status: "PUBLISHED", creator: { user: { isActive: true } } }, select: { id: true } });
    if (!post) throw new NotFoundException("Published post not found.");
    const existing = await this.prisma.socialPostSave.findUnique({ where: { userId_postId: { userId, postId } }, select: { id: true } });
    if (existing) {
      await this.prisma.$transaction(async (tx) => {
        await this.guardUserWrite(tx, context);
        await tx.socialPostSave.delete({ where: { id: existing.id } });
      });
      return { saved: false };
    }
    await this.prisma.$transaction(async (tx) => {
      await this.guardUserWrite(tx, context);
      await tx.socialPostSave.create({ data: { userId, postId } });
    });
    return { saved: true };
  }

  async savedPosts(authorization: string | undefined) {
    const { userId } = await this.userContext(authorization);
    return this.prisma.socialPostSave.findMany({
      where: { userId, post: { status: "PUBLISHED", deletedAt: null, archivedAt: null, creator: { user: { isActive: true } } } },
      orderBy: { createdAt: "desc" }, take: 100,
      select: { createdAt: true, post: { select: { id: true, mediaType: true, mediaUrl: true, caption: true, createdAt: true, contentType: true, viewCount: true, shareCount: true,
        media: { orderBy: { sortOrder: "asc" }, select: { id: true, mediaType: true, mediaUrl: true, altText: true, sortOrder: true } },
        creator: { select: { handle: true, displayName: true, avatarUrl: true, verifiedAt: true } },
        products: { select: { product: { select: { id: true, nameEn: true, slug: true, pricePaisa: true } } } } } } },
    });
  }

  async notifications(authorization: string | undefined) {
    const { userId } = await this.userContext(authorization);
    return this.prisma.socialNotification.findMany({
      where: { recipientUserId: userId }, orderBy: { createdAt: "desc" }, take: 50,
      select: { id: true, type: true, message: true, readAt: true, createdAt: true, actor: { select: { name: true } }, post: { select: { id: true } } },
    });
  }

  async markNotificationRead(authorization: string | undefined, id: string) {
    const context = await this.userContext(authorization);
    const { userId } = context;
    const result = await this.prisma.$transaction(async (tx) => {
      await this.guardUserWrite(tx, context);
      return tx.socialNotification.updateMany({ where: { id, recipientUserId: userId, readAt: null }, data: { readAt: new Date() } });
    });
    if (!result.count) {
      const exists = await this.prisma.socialNotification.findFirst({ where: { id, recipientUserId: userId }, select: { id: true } });
      if (!exists) throw new NotFoundException("Notification not found.");
    }
    return { read: true };
  }

  async adminCommentQueue(authorization: string | undefined) {
    await this.adminContext(authorization);
    return this.prisma.socialPostComment.findMany({
      where: { status: { in: ["PENDING_REVIEW", "PUBLISHED"] } }, orderBy: { createdAt: "asc" }, take: 100,
      select: { id: true, body: true, status: true, createdAt: true, user: { select: { name: true } }, post: { select: { id: true, caption: true, creator: { select: { handle: true } } } } },
    });
  }

  async search(authorization: string | undefined, query: string, limit?: number) {
    const q = query.trim();
    if (q.length < 1) return { posts: [], creators: [], hashtags: [] };
    const take = Math.min(30, Math.max(1, limit ?? 12));
    const viewerId = await this.feedViewer(authorization);
    const blockedCreatorIds = await this.feedBlockFilter(viewerId);
    const tag = q.replace(/^#/, "").toLowerCase();
    const [posts, creators, hashtags] = await Promise.all([
      this.prisma.socialPost.findMany({
        where: { status: "PUBLISHED", audience: "PUBLIC", deletedAt: null, archivedAt: null, creator: { user: { isActive: true } },
          ...(blockedCreatorIds.length ? { creatorProfileId: { notIn: blockedCreatorIds } } : {}),
          OR: [{ caption: { contains: q, mode: "insensitive" } }, { hashtags: { some: { hashtag: { tag } } } }, { products: { some: { product: { nameEn: { contains: q, mode: "insensitive" } } } } }] },
        orderBy: { createdAt: "desc" }, take, select: this.feedSelect(viewerId),
      }),
      this.prisma.creatorProfile.findMany({
        where: { user: { isActive: true }, OR: [{ handle: { contains: q.replace(/^@/, ""), mode: "insensitive" } }, { displayName: { contains: q, mode: "insensitive" } }] },
        orderBy: [{ verifiedAt: "desc" }, { createdAt: "asc" }], take: 8,
        select: { handle: true, displayName: true, avatarUrl: true, verifiedAt: true, _count: { select: { followers: true, posts: true } } },
      }),
      this.prisma.socialHashtag.findMany({ where: { tag: { contains: tag } }, orderBy: { postCount: "desc" }, take: 8 }),
    ]);
    return {
      posts: posts.map((post) => this.mapFeedItem(post)),
      creators: creators.map((creator) => ({ ...creator, verified: Boolean(creator.verifiedAt), followers: creator._count.followers, posts: creator._count.posts, _count: undefined })),
      hashtags,
    };
  }

  async trendingHashtags(limit?: string) {
    const parsed = Number(limit ?? 10);
    const take = Number.isInteger(parsed) ? Math.min(30, Math.max(1, parsed)) : 10;
    return this.prisma.socialHashtag.findMany({ where: { postCount: { gt: 0 } }, orderBy: [{ postCount: "desc" }, { updatedAt: "desc" }], take });
  }

  private storySelect() {
    return {
      id: true, mediaType: true, mediaUrl: true, caption: true, storyType: true, textContent: true,
      backgroundColor: true, linkUrl: true, status: true, createdAt: true, expiresAt: true, archivedAt: true,
      creator: { select: { handle: true, displayName: true, avatarUrl: true, verifiedAt: true } },
      product: {
        select: {
          id: true, nameEn: true, slug: true, pricePaisa: true, compareAtPricePaisa: true, stockOnHand: true,
          seller: { select: { storeName: true, storeSlug: true } },
        },
      },
      _count: { select: { views: true, reactions: true } },
    } as const;
  }

  /** Expiry is enforced in the database, not only by a viewer timer. */
  private async expireStories() {
    await this.prisma.socialStory.updateMany({
      where: { status: "ACTIVE", expiresAt: { lte: new Date() } },
      data: { status: "EXPIRED", archivedAt: new Date() },
    }).catch(() => undefined);
  }

  async stories(authorization?: string) {
    await this.expireStories();
    const viewerId = await this.feedViewer(authorization);
    const blockedCreatorIds = await this.feedBlockFilter(viewerId);
    const stories = await this.prisma.socialStory.findMany({
      where: { status: "ACTIVE", expiresAt: { gt: new Date() }, creator: { user: { isActive: true } },
        ...(blockedCreatorIds.length ? { creatorProfileId: { notIn: blockedCreatorIds } } : {}) },
      orderBy: { createdAt: "asc" }, take: 120,
      select: this.storySelect(),
    });
    const groups = new Map<string, { creator: (typeof stories)[number]["creator"]; stories: Array<(typeof stories)[number]> }>();
    for (const story of stories) {
      const key = story.creator.handle;
      const group = groups.get(key) ?? { creator: story.creator, stories: [] };
      group.stories.push(story);
      groups.set(key, group);
    }
    return { creators: [...groups.values()].map((group) => ({ ...group, creator: { ...group.creator, verified: Boolean(group.creator.verifiedAt) } })) };
  }

  async createStory(authorization: string | undefined, input: CreateSocialStoryDto) {
    const creator = await this.creatorContextForWrite(authorization);
    await this.expireStories();
    const storyType = input.storyType === "TEXT" ? "TEXT" : "MEDIA";
    const productId = input.productId?.trim() || null;
    if (productId) {
      const product = await this.prisma.product.findFirst({ where: { id: productId, status: "APPROVED" }, select: { id: true } });
      if (!product) throw new BadRequestException("Tag an approved ANAN product.");
    }
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    if (storyType === "TEXT") {
      const textContent = cleanText(input.textContent, 600);
      if (!textContent) throw new BadRequestException("Write something for this text story.");
      const color = /^#[0-9a-f]{6}$/i.test(input.backgroundColor ?? "") ? input.backgroundColor! : "#282C3F";
      const story = await this.prisma.$transaction(async (tx) => {
        await this.guardUserWrite(tx, creator);
        return tx.socialStory.create({
          data: {
            creatorProfileId: creator.id, mediaType: "IMAGE", mediaUrl: "", storyType: "TEXT",
            textContent, backgroundColor: color, caption: cleanText(input.caption, 300), productId, expiresAt,
          },
          select: this.storySelect(),
        });
      });
      return story;
    }

    if (!input.mediaType || !input.dataBase64) throw new BadRequestException("Choose a photo or video for this story.");
    // External file write first (re-checked), then the guarded outcome write.
    await this.recheckUserWrite(creator);
    const saved = input.mediaType === "VIDEO"
      ? await this.mediaStorage.saveLocalVideo(creator.id, input.dataBase64, input.caption)
      : await this.mediaStorage.saveLocalImage(creator.id, input.dataBase64, input.caption);
    const mediaId = randomUUID();
    const storyId = randomUUID();
    await this.prisma.$transaction(async (tx) => {
      await this.guardUserWrite(tx, creator);
      await tx.socialStory.create({
        data: {
          id: storyId, creatorProfileId: creator.id, mediaType: input.mediaType as never, mediaUrl: mediaPath(mediaId),
          storyType: "MEDIA", caption: cleanText(input.caption, 300), productId, expiresAt,
        },
      });
      await tx.socialMedia.create({ data: { id: mediaId, storyId, mediaType: input.mediaType as never, mediaUrl: mediaPath(mediaId), storageKey: saved.storageKey, altText: saved.altText, status: "READY" } });
    });
    return this.prisma.socialStory.findUnique({ where: { id: storyId }, select: this.storySelect() });
  }

  async recordStoryView(authorization: string | undefined, storyId: string) {
    const viewer = await this.optionalUserContext(authorization);
    const viewerId = viewer?.userId ?? null;
    const story = await this.prisma.socialStory.findFirst({ where: { id: storyId, status: "ACTIVE", expiresAt: { gt: new Date() } }, select: { id: true } });
    if (!story) throw new NotFoundException("Story not found.");
    if (!viewer || !viewerId) return { recorded: false };
    await this.prisma.$transaction(async (tx) => {
      await this.guardUserWrite(tx, viewer);
      await tx.socialStoryView.upsert({
        where: { storyId_viewerUserId: { storyId, viewerUserId: viewerId } }, create: { storyId, viewerUserId: viewerId }, update: {},
      });
    });
    return { recorded: true };
  }

  async deleteStory(authorization: string | undefined, storyId: string) {
    const creator = await this.creatorContextForWrite(authorization);
    const result = await this.prisma.$transaction(async (tx) => {
      await this.guardUserWrite(tx, creator);
      return tx.socialStory.updateMany({ where: { id: storyId, creatorProfileId: creator.id }, data: { status: "REMOVED", archivedAt: new Date() } });
    });
    if (!result.count) throw new NotFoundException("Story not found.");
    // Highlight cleanup stays best-effort as before, but behind its own guard;
    // a guard refusal is not swallowed with the cleanup failures.
    await this.prisma.$transaction(async (tx) => {
      await this.guardUserWrite(tx, creator);
      await tx.socialStoryHighlightItem.deleteMany({ where: { storyId } });
    }).catch((error: unknown) => {
      if (error instanceof UnauthorizedException) throw error;
      return undefined;
    });
    return { id: storyId, removed: true };
  }

  async reactToStory(authorization: string | undefined, storyId: string, emoji: string) {
    const context = await this.userContext(authorization);
    const { userId } = context;
    const allowed = ["❤️", "😍", "🔥", "👏", "😮", "😂"];
    if (!allowed.includes(emoji)) throw new BadRequestException("Choose one of the story reactions.");
    const story = await this.prisma.socialStory.findFirst({
      where: { id: storyId, status: "ACTIVE", expiresAt: { gt: new Date() }, creator: { user: { isActive: true } } }, select: { id: true },
    });
    if (!story) throw new NotFoundException("Story not found.");
    await this.prisma.$transaction(async (tx) => {
      await this.guardUserWrite(tx, context);
      await tx.socialStoryReaction.upsert({
        where: { storyId_userId: { storyId, userId } }, create: { storyId, userId, emoji }, update: { emoji },
      });
    });
    const counts = await this.prisma.socialStoryReaction.groupBy({ by: ["emoji"], where: { storyId }, _count: { id: true } });
    return { reacted: true, emoji, counts: counts.map((row) => ({ emoji: row.emoji, count: row._count.id })) };
  }

  async storyViewers(authorization: string | undefined, storyId: string) {
    const creator = await this.creatorContext(authorization);
    const story = await this.prisma.socialStory.findFirst({ where: { id: storyId, creatorProfileId: creator.id }, select: { id: true, expiresAt: true, status: true } });
    if (!story) throw new NotFoundException("Story not found.");
    const views = await this.prisma.socialStoryView.findMany({ where: { storyId }, orderBy: { createdAt: "desc" }, take: 200 });
    const viewers = await this.prisma.user.findMany({ where: { id: { in: views.map((view) => view.viewerUserId).filter((id): id is string => Boolean(id)) } }, select: { id: true, name: true } });
    const names = new Map(viewers.map((user) => [user.id, user.name]));
    return {
      storyId, count: views.length, expired: story.status !== "ACTIVE" || story.expiresAt <= new Date(),
      viewers: views.filter((view) => view.viewerUserId).map((view) => ({ userId: view.viewerUserId, name: names.get(view.viewerUserId!) ?? "ANAN member", viewedAt: view.createdAt })),
    };
  }

  async storyArchive(authorization: string | undefined) {
    const creator = await this.creatorContext(authorization);
    await this.expireStories();
    const stories = await this.prisma.socialStory.findMany({
      where: { creatorProfileId: creator.id, status: { in: ["ACTIVE", "EXPIRED"] } },
      orderBy: { createdAt: "desc" }, take: 100,
      select: {
        ...this.storySelect(),
        highlightItems: { select: { highlight: { select: { id: true, title: true } } } },
        reactions: { select: { emoji: true, userId: true }, take: 50 },
      },
    });
    return stories.map((story) => ({
      ...story,
      expired: story.status !== "ACTIVE" || story.expiresAt <= new Date(),
      highlights: story.highlightItems.map((item) => item.highlight),
    }));
  }

  async publicStoryHighlights(handle: string) {
    const creator = await this.prisma.creatorProfile.findUnique({ where: { handle: handle.toLowerCase() }, select: { id: true, user: { select: { isActive: true } } } });
    if (!creator || !creator.user.isActive) throw new NotFoundException("Creator not found.");
    const highlights = await this.prisma.socialStoryHighlight.findMany({
      where: { creatorProfileId: creator.id }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      include: { items: { orderBy: { sortOrder: "asc" }, include: { story: { select: this.storySelect() } } } },
    });
    return highlights.map((highlight) => ({
      id: highlight.id, title: highlight.title, coverUrl: highlight.coverUrl,
      stories: highlight.items.map((item) => item.story).filter((story) => story.status !== "REMOVED"),
    }));
  }

  async myStoryHighlights(authorization: string | undefined) {
    const creator = await this.creatorContext(authorization);
    return this.prisma.socialStoryHighlight.findMany({
      where: { creatorProfileId: creator.id }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      include: { _count: { select: { items: true } } },
    });
  }

  async createStoryHighlight(authorization: string | undefined, input: CreateStoryHighlightDto) {
    const creator = await this.creatorContextForWrite(authorization);
    const title = input.title.trim().slice(0, 40);
    if (!title) throw new BadRequestException("Give this highlight a name.");
    const storyIds = [...new Set((input.storyIds ?? []).filter((id) => /^[a-z0-9-]{10,64}$/i.test(id)))].slice(0, 30);
    const stories = storyIds.length
      ? await this.prisma.socialStory.findMany({ where: { id: { in: storyIds }, creatorProfileId: creator.id, status: { not: "REMOVED" } }, select: { id: true, mediaUrl: true }, orderBy: { createdAt: "asc" } })
      : [];
    if (storyIds.length && !stories.length) throw new BadRequestException("Choose stories from your own archive.");
    const highlight = await this.prisma.$transaction(async (tx) => {
      await this.guardUserWrite(tx, creator);
      return tx.socialStoryHighlight.create({
        data: {
          creatorProfileId: creator.id, title,
          coverUrl: input.coverUrl?.trim() || stories[0]?.mediaUrl || null,
          items: { create: stories.map((story, index) => ({ storyId: story.id, sortOrder: index })) },
        },
        include: { _count: { select: { items: true } } },
      });
    }).catch((error: unknown) => {
      if (error instanceof Error && "code" in error && (error as { code?: string }).code === "P2002") throw new ConflictException("A highlight with that name already exists.");
      throw error;
    });
    return highlight;
  }

  async addStoryToHighlight(authorization: string | undefined, highlightId: string, storyId: string) {
    const creator = await this.creatorContextForWrite(authorization);
    const highlight = await this.prisma.socialStoryHighlight.findFirst({ where: { id: highlightId, creatorProfileId: creator.id }, select: { id: true } });
    if (!highlight) throw new NotFoundException("Highlight not found.");
    const story = await this.prisma.socialStory.findFirst({ where: { id: storyId, creatorProfileId: creator.id, status: { not: "REMOVED" } }, select: { id: true, mediaUrl: true } });
    if (!story) throw new NotFoundException("Story not found in your archive.");
    const count = await this.prisma.socialStoryHighlightItem.count({ where: { highlightId } });
    await this.prisma.$transaction(async (tx) => {
      await this.guardUserWrite(tx, creator);
      await tx.socialStoryHighlightItem.upsert({
        where: { highlightId_storyId: { highlightId, storyId } },
        create: { highlightId, storyId, sortOrder: count }, update: {},
      });
    });
    return { added: true };
  }

  async removeStoryFromHighlight(authorization: string | undefined, highlightId: string, storyId: string) {
    const creator = await this.creatorContextForWrite(authorization);
    const highlight = await this.prisma.socialStoryHighlight.findFirst({ where: { id: highlightId, creatorProfileId: creator.id }, select: { id: true } });
    if (!highlight) throw new NotFoundException("Highlight not found.");
    await this.prisma.$transaction(async (tx) => {
      await this.guardUserWrite(tx, creator);
      await tx.socialStoryHighlightItem.deleteMany({ where: { highlightId, storyId } });
    });
    return { removed: true };
  }

  async deleteStoryHighlight(authorization: string | undefined, highlightId: string) {
    const creator = await this.creatorContextForWrite(authorization);
    const result = await this.prisma.$transaction(async (tx) => {
      await this.guardUserWrite(tx, creator);
      return tx.socialStoryHighlight.deleteMany({ where: { id: highlightId, creatorProfileId: creator.id } });
    });
    if (!result.count) throw new NotFoundException("Highlight not found.");
    return { deleted: true };
  }

  async myCollections(authorization: string | undefined) {
    const creator = await this.creatorContext(authorization);
    return this.prisma.socialCollection.findMany({
      where: { creatorProfileId: creator.id }, orderBy: { createdAt: "desc" },
      include: { _count: { select: { items: true } }, items: { orderBy: { sortOrder: "asc" }, take: 4, select: { post: { select: { id: true, mediaUrl: true, mediaType: true } } } } },
    });
  }

  async createCollection(authorization: string | undefined, input: CreateSocialCollectionDto) {
    const creator = await this.creatorContextForWrite(authorization);
    const name = input.name.trim();
    if (!name) throw new BadRequestException("Collection name is required.");
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.guardUserWrite(tx, creator);
        return tx.socialCollection.create({
          data: { creatorProfileId: creator.id, name, description: cleanText(input.description, 300), isPublic: input.isPublic ?? true },
        });
      });
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") throw new ConflictException("You already have a collection with that name.");
      throw error;
    }
  }

  async addCollectionItem(authorization: string | undefined, collectionId: string, postId: string) {
    const creator = await this.creatorContextForWrite(authorization);
    const collection = await this.prisma.socialCollection.findFirst({ where: { id: collectionId, creatorProfileId: creator.id }, select: { id: true } });
    if (!collection) throw new NotFoundException("Collection not found.");
    const post = await this.prisma.socialPost.findFirst({ where: { id: postId, creatorProfileId: creator.id, status: "PUBLISHED", deletedAt: null }, select: { id: true } });
    if (!post) throw new BadRequestException("Only your published posts can be added.");
    await this.prisma.$transaction(async (tx) => {
      await this.guardUserWrite(tx, creator);
      const count = await tx.socialCollectionItem.count({ where: { collectionId } });
      await tx.socialCollectionItem.upsert({
        where: { collectionId_postId: { collectionId, postId } },
        create: { collectionId, postId, sortOrder: count }, update: {},
      });
    });
    return { collectionId, postId, added: true };
  }

  async removeCollectionItem(authorization: string | undefined, collectionId: string, postId: string) {
    const creator = await this.creatorContextForWrite(authorization);
    const collection = await this.prisma.socialCollection.findFirst({ where: { id: collectionId, creatorProfileId: creator.id }, select: { id: true } });
    if (!collection) throw new NotFoundException("Collection not found.");
    await this.prisma.$transaction(async (tx) => {
      await this.guardUserWrite(tx, creator);
      await tx.socialCollectionItem.deleteMany({ where: { collectionId, postId } });
    });
    return { collectionId, postId, removed: true };
  }

  async notificationsUnread(authorization: string | undefined) {
    const { userId } = await this.userContext(authorization);
    return { unread: await this.prisma.socialNotification.count({ where: { recipientUserId: userId, readAt: null } }) };
  }

  async markAllNotificationsRead(authorization: string | undefined) {
    const context = await this.userContext(authorization);
    const result = await this.prisma.$transaction(async (tx) => {
      await this.guardUserWrite(tx, context);
      return tx.socialNotification.updateMany({ where: { recipientUserId: context.userId, readAt: null }, data: { readAt: new Date() } });
    });
    return { read: result.count };
  }

  async createAppeal(authorization: string | undefined, input: CreateSocialAppealDto) {
    const context = await this.userContext(authorization);
    const { userId } = context;
    const message = input.message?.trim() ?? "";
    if (!message) throw new BadRequestException("Explain why this decision should be reviewed.");
    if (!["POST", "COMMENT", "ACCOUNT"].includes(input.targetType)) throw new BadRequestException("Invalid appeal target.");
    // Appeals exist to challenge an adverse decision on your own content.
    // Anything else (someone else's content, a live post, an arbitrary
    // account id) is refused instead of entering the queue.
    if (input.targetType === "POST") {
      const post = await this.prisma.socialPost.findFirst({
        where: { id: input.targetId, creator: { userId } }, select: { id: true, status: true },
      });
      if (!post) throw new NotFoundException("The content you are appealing was not found.");
      if (!["REJECTED", "HIDDEN"].includes(post.status)) {
        throw new ConflictException("Only a rejected or hidden post can be appealed.");
      }
    } else if (input.targetType === "COMMENT") {
      const comment = await this.prisma.socialPostComment.findFirst({
        where: { id: input.targetId, userId }, select: { id: true, status: true },
      });
      if (!comment) throw new NotFoundException("The content you are appealing was not found.");
      if (!["HIDDEN", "REMOVED"].includes(comment.status)) {
        throw new ConflictException("Only a hidden or removed comment can be appealed.");
      }
    } else if (input.targetId !== userId) {
      throw new NotFoundException("The content you are appealing was not found.");
    }
    await this.enforceSocialRateLimit(context, "APPEAL", 5);
    return this.prisma.$transaction(async (tx) => {
      await this.guardUserWrite(tx, context);
      // One open appeal per decision, even under concurrent submits: the
      // per-target advisory lock serialises the check-then-create.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(831712::int, hashtext(${`social-appeal:${userId}:${input.targetType}:${input.targetId}`}))`;
      const existing = await tx.socialAppeal.findFirst({
        where: { userId, targetType: input.targetType, targetId: input.targetId, status: "OPEN" }, select: { id: true },
      });
      if (existing) throw new ConflictException("You already have an open appeal for this decision.");
      return tx.socialAppeal.create({
        data: { userId, targetType: input.targetType, targetId: input.targetId, message: message.slice(0, 2000) },
      });
    });
  }

  async myAppeals(authorization: string | undefined) {
    const { userId } = await this.userContext(authorization);
    return this.prisma.socialAppeal.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 20 });
  }

  async listSellers() {
    return this.prisma.sellerProfile.findMany({
      where: { status: "APPROVED", isPublished: true }, orderBy: { storeName: "asc" }, take: 100,
      select: { id: true, storeName: true, storeSlug: true, logoUrl: true, verifiedAt: true },
    });
  }

  async myCollaborations(authorization: string | undefined) {
    const creator = await this.creatorContext(authorization);
    return this.prisma.socialCollaboration.findMany({ where: { creatorProfileId: creator.id }, orderBy: { createdAt: "desc" }, take: 30 });
  }

  async createCollaboration(authorization: string | undefined, input: CreateSocialCollaborationDto) {
    const creator = await this.creatorContextForWrite(authorization);
    const seller = await this.prisma.sellerProfile.findFirst({ where: { id: input.sellerId, status: "APPROVED", isPublished: true }, select: { id: true } });
    if (!seller) throw new NotFoundException("Approved seller store not found.");
    return this.prisma.$transaction(async (tx) => {
      await this.guardUserWrite(tx, creator);
      return tx.socialCollaboration.create({ data: { creatorProfileId: creator.id, sellerId: seller.id, title: input.title.trim().slice(0, 120), brief: cleanText(input.brief, 2000) } });
    });
  }

  async respondCollaboration(authorization: string | undefined, id: string, status: "ACCEPTED" | "DECLINED") {
    const creator = await this.creatorContextForWrite(authorization);
    const result = await this.prisma.$transaction(async (tx) => {
      await this.guardUserWrite(tx, creator);
      return tx.socialCollaboration.updateMany({ where: { id, creatorProfileId: creator.id, status: "PENDING" }, data: { status } });
    });
    if (!result.count) throw new NotFoundException("Collaboration request not found.");
    return { id, status };
  }

  async mediaAsset(id: string) {
    const asset = await this.prisma.socialMedia.findUnique({
      where: { id }, select: { mediaUrl: true, storageKey: true, mediaType: true },
    });
    if (!asset) throw new NotFoundException("Media not found.");
    if (asset.storageKey?.startsWith("social/local/")) {
      const buffer = await this.mediaStorage.readLocalMedia(asset.storageKey);
      if (!buffer) throw new NotFoundException("Media file not found.");
      const contentType = asset.storageKey.endsWith(".png") ? "image/png" : asset.storageKey.endsWith(".webp") ? "image/webp" : asset.storageKey.endsWith(".webm") ? "video/webm" : asset.mediaType === "VIDEO" ? "video/mp4" : "image/jpeg";
      return { buffer, contentType, remoteUrl: null };
    }
    return { buffer: null, contentType: null, remoteUrl: asset.mediaUrl };
  }

  async adminOverview(authorization: string | undefined) {
    await this.adminContext(authorization);
    const now = new Date();
    const breachedWhere = (hours: number, reasons: string[]) => ({
      status: "OPEN" as const,
      reason: { in: reasons as never[] },
      createdAt: { lte: new Date(now.getTime() - hours * 3_600_000) },
    });
    const urgent = ["VIOLENCE", "SEXUAL_CONTENT"];
    const high = ["HATE", "HARASSMENT"];
    const standard = SOCIAL_REPORT_REASONS.filter((r) => !urgent.includes(r) && !high.includes(r));
    const breachedIn = async (table: { count: (args: never) => Promise<number> }) => {
      const counts = await Promise.all([
        table.count({ where: breachedWhere(moderationSlaTargetHours("VIOLENCE"), urgent) } as never),
        table.count({ where: breachedWhere(moderationSlaTargetHours("HATE"), high) } as never),
        table.count({ where: breachedWhere(moderationSlaTargetHours("SPAM"), standard) } as never),
      ]);
      return counts.reduce((sum, n) => sum + n, 0);
    };
    const [pendingPosts, openPostReports, openCommentReports, openUserReports, openAppeals, unverifiedCreators, recentActions,
      breachedPost, breachedComment, breachedUser, oldestPost, oldestComment, oldestUser] = await Promise.all([
      this.prisma.socialPost.count({ where: { status: "PENDING_REVIEW" } }),
      this.prisma.socialPostReport.count({ where: { status: "OPEN" } }),
      this.prisma.socialCommentReport.count({ where: { status: "OPEN" } }),
      this.prisma.socialUserReport.count({ where: { status: "OPEN" } }),
      this.prisma.socialAppeal.count({ where: { status: "OPEN" } }),
      this.prisma.creatorProfile.count({ where: { verifiedAt: null, user: { isActive: true } } }),
      this.prisma.socialModerationAction.findMany({ orderBy: { createdAt: "desc" }, take: 20 }),
      breachedIn(this.prisma.socialPostReport as never),
      breachedIn(this.prisma.socialCommentReport as never),
      breachedIn(this.prisma.socialUserReport as never),
      this.prisma.socialPostReport.aggregate({ where: { status: "OPEN" }, _min: { createdAt: true } }),
      this.prisma.socialCommentReport.aggregate({ where: { status: "OPEN" }, _min: { createdAt: true } }),
      this.prisma.socialUserReport.aggregate({ where: { status: "OPEN" }, _min: { createdAt: true } }),
    ]);
    const oldest = [oldestPost._min.createdAt, oldestComment._min.createdAt, oldestUser._min.createdAt]
      .filter((d): d is Date => Boolean(d))
      .sort((a, b) => a.getTime() - b.getTime())[0];
    const configured = this.socialAi.configured;
    return {
      pendingPosts, openPostReports, openCommentReports, openUserReports, openAppeals, unverifiedCreators, recentActions,
      queueHealth: {
        slaBreachedReports: breachedPost + breachedComment + breachedUser,
        oldestOpenReportAgeHours: oldest ? Math.max(0, Math.floor((now.getTime() - oldest.getTime()) / 3_600_000)) : null,
      },
      moderationAssistant: {
        configured,
        mode: configured ? "ADVISORY" : "MANUAL",
        note: configured
          ? "Advisory risk scores only; every enforcement decision is made by a human moderator."
          : "No moderation assistant is configured (SOCIAL_AI_URL unset): reports wait in the manual human queue and nothing is auto-hidden or auto-approved.",
      },
    };
  }

  async adminCommentReports(authorization: string | undefined, status?: string, reason?: string) {
    await this.adminContext(authorization);
    const where = this.queueFilter(status, reason);
    const rows = await this.prisma.socialCommentReport.findMany({
      where, orderBy: { createdAt: "asc" }, take: 100,
      include: { comment: { select: { id: true, body: true, status: true, createdAt: true, user: { select: { name: true } }, post: { select: { id: true, creator: { select: { handle: true } } } } } } },
    });
    const openCounts = rows.length
      ? await this.prisma.socialCommentReport.groupBy({
          by: ["commentId"], where: { status: "OPEN", commentId: { in: [...new Set(rows.map((row) => row.commentId))] } },
          _count: { _all: true },
        })
      : [];
    const counts = new Map(openCounts.map((row) => [row.commentId, row._count._all]));
    const now = new Date();
    return sortByModerationPriority(rows.map((row) => ({
      ...row,
      queue: moderationPriority(row.reason, row.createdAt, now, counts.get(row.commentId) ?? 1),
    })));
  }

  async reviewCommentReport(authorization: string | undefined, id: string, input: { action: "DISMISS" | "HIDE_COMMENT"; notes?: string }) {
    const admin = await this.adminContext(authorization);
    const adminUserId = admin.userId;
    return this.prisma.$transaction(async (tx) => {
      await this.guardAdminWrite(tx, admin);
      const reason = this.requireModerationReason(input.notes);
      const report = await tx.socialCommentReport.findUnique({
        where: { id },
        select: { id: true, commentId: true, status: true, reporterUserId: true, comment: { select: { userId: true, postId: true } } },
      });
      if (!report) throw new NotFoundException("Comment report not found.");
      if (report.status !== "OPEN") throw new ConflictException("This report has already been reviewed.");
      if (input.action === "HIDE_COMMENT") {
        await tx.socialPostComment.update({
          where: { id: report.commentId },
          data: { status: "HIDDEN", moderationNote: reason, reviewedAt: new Date(), reviewedByUserId: adminUserId },
        });
      }
      const updated = await tx.socialCommentReport.update({
        where: { id }, data: { status: input.action === "DISMISS" ? "DISMISSED" : "ACTION_TAKEN", reviewNotes: reason, reviewedByUserId: adminUserId, reviewedAt: new Date() },
      });
      await this.logModeration(adminUserId, "SocialCommentReport", id, "COMMENT_REPORT_" + input.action, reason, { commentId: report.commentId }, tx);
      await this.notifyModeration(tx, adminUserId, report.reporterUserId,
        input.action === "DISMISS"
          ? "Your comment report was reviewed and no policy violation was found, so no action was taken. Thank you for reporting."
          : "Your comment report was reviewed and the comment has been hidden. Thank you for reporting.",
        report.comment.postId);
      if (input.action === "HIDE_COMMENT") {
        await this.notifyModeration(tx, adminUserId, report.comment.userId,
          `Your comment was hidden by moderation. Reason: ${reason}`, report.comment.postId);
      }
      return updated;
    });
  }

  async adminUserReports(authorization: string | undefined, status?: string, reason?: string) {
    await this.adminContext(authorization);
    const where = this.queueFilter(status, reason);
    const rows = await this.prisma.socialUserReport.findMany({ where, orderBy: { createdAt: "asc" }, take: 100 });
    const openCounts = rows.length
      ? await this.prisma.socialUserReport.groupBy({
          by: ["reportedUserId"], where: { status: "OPEN", reportedUserId: { in: [...new Set(rows.map((row) => row.reportedUserId))] } },
          _count: { _all: true },
        })
      : [];
    const counts = new Map(openCounts.map((row) => [row.reportedUserId, row._count._all]));
    const now = new Date();
    return sortByModerationPriority(rows.map((row) => ({
      ...row,
      queue: moderationPriority(row.reason, row.createdAt, now, counts.get(row.reportedUserId) ?? 1),
    })));
  }

  async reviewUserReport(authorization: string | undefined, id: string, input: ReviewSocialUserReportDto) {
    const admin = await this.adminContext(authorization);
    const adminUserId = admin.userId;
    return this.prisma.$transaction(async (tx) => {
      await this.guardAdminWrite(tx, admin);
      const reason = this.requireModerationReason(input.notes);
      const report = await tx.socialUserReport.findUnique({ where: { id } });
      if (!report) throw new NotFoundException("User report not found.");
      if (report.status !== "OPEN") throw new ConflictException("This report has already been reviewed.");
      if (input.action === "SUSPEND") {
        await this.assertSocialSuspendable(tx, report.reportedUserId);
        await tx.user.update({ where: { id: report.reportedUserId }, data: { isActive: false } });
        await revokeSessionsLocked(tx, { userId: report.reportedUserId });
      }
      const updated = await tx.socialUserReport.update({
        where: { id }, data: { status: input.action === "DISMISS" ? "DISMISSED" : "ACTION_TAKEN", reviewNotes: reason, reviewedByUserId: adminUserId, reviewedAt: new Date() },
      });
      await this.logModeration(adminUserId, "SocialUserReport", id, "USER_REPORT_" + input.action, reason, { reportedUserId: report.reportedUserId }, tx);
      await this.notifyModeration(tx, adminUserId, report.reporterUserId,
        input.action === "DISMISS"
          ? "Your user report was reviewed and no policy violation was found, so no action was taken. Thank you for reporting."
          : "Your user report was reviewed and action has been taken. Thank you for reporting.");
      if (input.action === "WARN") {
        await this.notifyModeration(tx, adminUserId, report.reportedUserId,
          `You received a moderation warning. Reason: ${reason} Further violations can lead to suspension.`);
      }
      if (input.action === "SUSPEND") {
        // Recorded in-app; a suspended account cannot sign in to read it, and
        // no email/SMS is sent by this flow.
        await this.notifyModeration(tx, adminUserId, report.reportedUserId,
          `Your account was suspended by moderation. Reason: ${reason}`);
      }
      return updated;
    });
  }

  async adminAppeals(authorization: string | undefined, status?: string) {
    await this.adminContext(authorization);
    if (status && !(SOCIAL_APPEAL_STATUSES as readonly string[]).includes(status)) {
      throw new BadRequestException("Invalid appeal status.");
    }
    const rows = await this.prisma.socialAppeal.findMany({
      where: { status: (status ?? "OPEN") as "OPEN" | "APPROVED" | "REJECTED" },
      orderBy: { createdAt: "asc" }, take: 100,
    });
    const now = new Date();
    return sortByModerationPriority(rows.map((row) => ({
      ...row,
      queue: moderationPriority(null, row.createdAt, now, 1),
    })));
  }

  async reviewAppeal(authorization: string | undefined, id: string, input: ReviewSocialAppealDto) {
    const admin = await this.adminContext(authorization);
    const adminUserId = admin.userId;
    return this.prisma.$transaction(async (tx) => {
      await this.guardAdminWrite(tx, admin);
      const reason = input.action === "REJECT" ? this.requireModerationReason(input.notes) : input.notes?.trim() || null;
      const appeal = await tx.socialAppeal.findUnique({ where: { id } });
      if (!appeal) throw new NotFoundException("Appeal not found.");
      if (appeal.status !== "OPEN") throw new ConflictException("This appeal has already been reviewed.");
      if (input.action === "APPROVE") {
        if (appeal.targetType === "POST") await tx.socialPost.updateMany({ where: { id: appeal.targetId, status: { in: ["REJECTED", "HIDDEN"] } }, data: { status: "DRAFT", deletedAt: null, moderationNotes: "Appeal approved; edit and resubmit." } });
        if (appeal.targetType === "COMMENT") await tx.socialPostComment.updateMany({ where: { id: appeal.targetId, status: { in: ["HIDDEN", "REMOVED"] } }, data: { status: "PUBLISHED" } });
        if (appeal.targetType === "ACCOUNT") await tx.user.updateMany({ where: { id: appeal.userId }, data: { isActive: true } });
      }
      const updated = await tx.socialAppeal.update({ where: { id }, data: { status: input.action === "APPROVE" ? "APPROVED" : "REJECTED", reviewNotes: reason, reviewedByUserId: adminUserId, reviewedAt: new Date() } });
      await this.logModeration(adminUserId, "SocialAppeal", id, "APPEAL_" + input.action, reason, { targetType: appeal.targetType, targetId: appeal.targetId }, tx);
      await this.notifyModeration(tx, adminUserId, appeal.userId,
        input.action === "APPROVE"
          ? `Your appeal was approved.${reason ? ` Note: ${reason}` : ""}`
          : `Your appeal was reviewed and the original decision stands. Reason: ${reason}`,
        appeal.targetType === "POST" ? appeal.targetId : undefined);
      return updated;
    });
  }

  async adminCreators(authorization: string | undefined) {
    await this.adminContext(authorization);
    return this.prisma.creatorProfile.findMany({
      orderBy: { createdAt: "desc" }, take: 100,
      select: { id: true, userId: true, handle: true, displayName: true, avatarUrl: true, verifiedAt: true, createdAt: true, user: { select: { isActive: true, name: true } }, _count: { select: { posts: true, followers: true } } },
    });
  }

  async verifyCreator(authorization: string | undefined, id: string, input: VerifySocialCreatorDto) {
    const admin = await this.adminContext(authorization);
    const adminUserId = admin.userId;
    const creator = await this.prisma.$transaction(async (tx) => {
      await this.guardAdminWrite(tx, admin);
      const updated = await tx.creatorProfile.update({ where: { id }, data: { verifiedAt: input.verified ? new Date() : null, verifiedByUserId: input.verified ? adminUserId : null }, select: { id: true, verifiedAt: true } });
      await this.logModeration(adminUserId, "CreatorProfile", id, input.verified ? "CREATOR_VERIFIED" : "CREATOR_UNVERIFIED", input.notes, undefined, tx);
      return updated;
    });
    return { ...creator, verified: Boolean(creator.verifiedAt) };
  }

  async adminSuspendUser(authorization: string | undefined, userId: string, input: SuspendSocialUserDto) {
    const admin = await this.adminContext(authorization);
    const adminUserId = admin.userId;
    if (userId === adminUserId) throw new BadRequestException("You cannot suspend your own account.");
    return this.prisma.$transaction(async (tx) => {
      await this.guardAdminWrite(tx, admin);
      const reason = input.suspended ? this.requireModerationReason(input.notes) : input.notes?.trim() || null;
      await this.assertSocialSuspendable(tx, userId);
      const user = await tx.user.update({ where: { id: userId }, data: { isActive: !input.suspended }, select: { id: true, isActive: true } });
      if (input.suspended) await revokeSessionsLocked(tx, { userId });
      await this.logModeration(adminUserId, "User", userId, input.suspended ? "USER_SUSPENDED" : "USER_REINSTATED", reason, undefined, tx);
      await this.notifyModeration(tx, adminUserId, userId,
        input.suspended
          ? `Your account was suspended by moderation. Reason: ${reason}`
          : "Your account has been reinstated by moderation.");
      return user;
    });
  }

}
