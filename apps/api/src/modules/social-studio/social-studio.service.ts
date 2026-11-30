import {
  BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, NotFoundException, UnauthorizedException,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { CreateSocialPostDto } from "./dto/create-social-post.dto";
import { UpsertCreatorProfileDto } from "./dto/upsert-creator-profile.dto";
import { SocialMediaStorageService } from "./social-media-storage.service";

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

@Injectable()
export class SocialStudioService {
  constructor(private readonly prisma: PrismaService, private readonly mediaStorage: SocialMediaStorageService) {}

  private async userContext(authorization?: string) {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("Sign in to use Creator Studio.");
    const session = await this.prisma.customerSession.findFirst({
      where: { tokenHash: sha256(match[1]), revokedAt: null, expiresAt: { gt: new Date() }, user: { isActive: true, role: { in: ["CUSTOMER", "SELLER"] } } },
      select: { id: true, userId: true },
    });
    if (!session) throw new UnauthorizedException("Your session has expired.");
    await this.prisma.customerSession.updateMany({ where: { id: session.id, revokedAt: null }, data: { lastUsedAt: new Date() } });
    return session.userId;
  }

  private async enforceSocialRateLimit(userId: string, action: string, maximum: number) {
    const now = new Date();
    const windowStart = new Date(Math.floor(now.getTime() / 60_000) * 60_000);
    // Buckets are only meaningful for the current minute, but the unique index
    // means they are never reused. Prune this user's stale buckets so the table
    // cannot grow without bound.
    await this.prisma.socialRateLimitBucket.deleteMany({
      where: { userId, action, windowStart: { lt: new Date(now.getTime() - 60 * 60 * 1000) } },
    });
    const bucket = await this.prisma.socialRateLimitBucket.upsert({
      where: { userId_action_windowStart: { userId, action, windowStart } },
      create: { userId, action, windowStart, count: 1 },
      update: { count: { increment: 1 } },
      select: { count: true },
    });
    if (bucket.count > maximum) throw new HttpException("You are doing that too often. Please try again in a minute.", HttpStatus.TOO_MANY_REQUESTS);
  }

  private async adminContext(authorization?: string) {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("An administrator session is required.");
    const session = await this.prisma.customerSession.findFirst({
      where: { tokenHash: sha256(match[1]), revokedAt: null, expiresAt: { gt: new Date() }, user: { isActive: true, role: { in: ["ADMIN", "STAFF"] } } },
      select: { id: true, userId: true, user: { select: { role: true } } },
    });
    if (!session) throw new UnauthorizedException("An active administrator session is required.");
    if (session.user.role !== "ADMIN") {
      const permission = await this.prisma.adminPermission.findUnique({
        where: { userId_permission: { userId: session.userId, permission: "SOCIAL_MODERATION" } }, select: { id: true },
      });
      if (!permission) throw new ForbiddenException("SOCIAL_MODERATION permission is required.");
    }
    return session.userId;
  }

  async myProfile(authorization?: string) {
    const userId = await this.userContext(authorization);
    return this.prisma.creatorProfile.findUnique({ where: { userId }, include: { _count: { select: { posts: true } } } });
  }

  async saveProfile(authorization: string | undefined, input: UpsertCreatorProfileDto) {
    const userId = await this.userContext(authorization);
    try {
      return await this.prisma.creatorProfile.upsert({
        where: { userId },
        create: { userId, handle: input.handle.toLowerCase(), displayName: input.displayName.trim(), bio: input.bio?.trim(), avatarUrl: input.avatarUrl },
        update: { handle: input.handle.toLowerCase(), displayName: input.displayName.trim(), bio: input.bio?.trim(), avatarUrl: input.avatarUrl },
      });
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
        handle: true, displayName: true, bio: true, avatarUrl: true, createdAt: true,
        user: { select: { isActive: true } },
        posts: {
          where: { status: "PUBLISHED" }, orderBy: { createdAt: "desc" }, take: 60,
          select: { id: true, mediaType: true, mediaUrl: true, caption: true, createdAt: true, viewCount: true, shareCount: true,
            products: { where: { product: { status: "APPROVED", seller: { status: "APPROVED" }, category: { isActive: true } } }, select: { product: { select: { id: true, nameEn: true, slug: true, pricePaisa: true } } } } },
        },
      },
    });
    if (!profile || !profile.user.isActive) throw new NotFoundException("Creator not found.");
    const { user: _user, ...publicProfile } = profile;
    return {
      ...publicProfile,
      posts: publicProfile.posts.map((post) => ({
        ...post,
        products: post.products.map(({ product }) => ({ product: { ...product, pricePaisa: product.pricePaisa.toString() } })),
      })),
    };
  }

  async creatorPostPreview(authorization: string | undefined, postId: string) {
    const userId = await this.userContext(authorization);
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
    const previewUrl = await this.mediaStorage.createQuarantinePreviewUrl(storageKey);
    return { id: post.id, mediaType: post.mediaType, previewUrl, expiresInSeconds: 60 };
  }

  async myPosts(authorization?: string) {
    const userId = await this.userContext(authorization);
    const creator = await this.prisma.creatorProfile.findUnique({ where: { userId }, select: { id: true } });
    if (!creator) return [];
    return this.prisma.socialPost.findMany({ where: { creatorProfileId: creator.id }, orderBy: { createdAt: "desc" }, take: 50, include: { products: { select: { product: { select: { id: true, nameEn: true, slug: true } } } } } });
  }

  async updatePostProducts(authorization: string | undefined, postId: string, productIds: string[]) {
    const userId = await this.userContext(authorization);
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

  async submitPost(authorization: string | undefined, id: string) {
    const userId = await this.userContext(authorization);
    const creator = await this.prisma.creatorProfile.findUnique({ where: { userId }, select: { id: true } });
    if (!creator) throw new NotFoundException("Creator profile not found.");
    const result = await this.prisma.socialPost.updateMany({
      where: { id, creatorProfileId: creator.id, status: "DRAFT" },
      data: { status: "PENDING_REVIEW" },
    });
    if (!result.count) throw new ConflictException("Only your draft posts can be submitted for review.");
    return this.prisma.socialPost.findUnique({ where: { id } });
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

  async publicFeed(limit?: string, authorization?: string, cursor?: string) {
    const parsed = Number(limit ?? 20);
    const take = Number.isInteger(parsed) ? Math.min(50, Math.max(1, parsed)) : 20;
    const viewerId = await this.feedViewer(authorization);
    const blockedCreatorIds = await this.feedBlockFilter(viewerId);
    const items = await this.prisma.socialPost.findMany({
      where: { status: "PUBLISHED", creator: { user: { isActive: true } },
        ...(blockedCreatorIds.length ? { creatorProfileId: { notIn: blockedCreatorIds } } : {}) },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: take + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: { id: true, mediaType: true, mediaUrl: true, caption: true, createdAt: true, viewCount: true, shareCount: true,
        creator: { select: { handle: true, displayName: true, avatarUrl: true } },
        products: { where: { product: { status: "APPROVED", seller: { status: "APPROVED" }, category: { isActive: true } } }, select: { product: { select: { id: true, nameEn: true, slug: true, pricePaisa: true } } } },
        _count: { select: { likes: true, comments: { where: { status: "PUBLISHED" } } } },
        likes: { where: { userId: viewerId ?? "" }, select: { id: true } },
        saves: { where: { userId: viewerId ?? "" }, select: { id: true } } },
    });
    return {
      items: items.slice(0, take).map((item) => this.mapFeedItem(item)),
      nextCursor: items.length > take ? items[take - 1]?.id ?? null : null,
    };
  }

  async followingFeed(authorization: string | undefined, limit?: string, cursor?: string) {
    const userId = await this.userContext(authorization);
    const parsed = Number(limit ?? 20);
    const take = Number.isInteger(parsed) ? Math.min(50, Math.max(1, parsed)) : 20;
    const blockedCreatorIds = await this.feedBlockFilter(userId);
    const follows = await this.prisma.creatorFollow.findMany({ where: { followerUserId: userId }, select: { creatorProfileId: true } });
    const followedIds = follows.map((item) => item.creatorProfileId).filter((id) => !blockedCreatorIds.includes(id));
    if (!followedIds.length) return { items: [], nextCursor: null };
    const items = await this.prisma.socialPost.findMany({
      where: { status: "PUBLISHED", creatorProfileId: { in: followedIds }, creator: { user: { isActive: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: take + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: { id: true, mediaType: true, mediaUrl: true, caption: true, createdAt: true, viewCount: true, shareCount: true,
        creator: { select: { handle: true, displayName: true, avatarUrl: true } },
        products: { where: { product: { status: "APPROVED", seller: { status: "APPROVED" }, category: { isActive: true } } },
          select: { product: { select: { id: true, nameEn: true, slug: true, pricePaisa: true } } } },
        _count: { select: { likes: true, comments: { where: { status: "PUBLISHED" } } } },
        likes: { where: { userId }, select: { id: true } },
        saves: { where: { userId }, select: { id: true } } },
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
    creator: { handle: string; displayName: string; avatarUrl: string | null };
    products: Array<{ product: { id: string; nameEn: string; slug: string; pricePaisa: bigint } }>;
    _count: { likes: number; comments: number };
    likes: Array<{ id: string }>; saves: Array<{ id: string }>;
  }) {
    return {
      id: item.id,
      mediaType: item.mediaType,
      mediaUrl: item.mediaUrl,
      caption: item.caption,
      createdAt: item.createdAt,
      viewCount: item.viewCount,
      shareCount: item.shareCount,
      creator: item.creator,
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
        status: "PUBLISHED", creator: { user: { isActive: true } },
        products: { some: { product: { status: "APPROVED", seller: { status: "APPROVED" }, category: { isActive: true } } } },
        ...(blockedCreatorIds.length ? { creatorProfileId: { notIn: blockedCreatorIds } } : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take,
      select: {
        id: true, mediaType: true, mediaUrl: true, caption: true, createdAt: true, viewCount: true, shareCount: true,
        creator: { select: { handle: true, displayName: true, avatarUrl: true } },
        products: { where: { product: { status: "APPROVED", seller: { status: "APPROVED" }, category: { isActive: true } } },
          select: { product: { select: { id: true, nameEn: true, slug: true, pricePaisa: true } } } },
      },
    });
    return {
      items: items.map((item) => ({
        ...item,
        products: item.products.map(({ product }) => ({ product: { ...product, pricePaisa: product.pricePaisa.toString() } })),
      })),
    };
  }

  /** Single published post with its engagement state and approved comments. */
  async publicPost(authorization: string | undefined, postId: string) {
    const viewerId = await this.feedViewer(authorization);
    const blockedCreatorIds = await this.feedBlockFilter(viewerId);
    const post = await this.prisma.socialPost.findFirst({
      where: {
        id: postId, status: "PUBLISHED", creator: { user: { isActive: true } },
        ...(blockedCreatorIds.length ? { creatorProfileId: { notIn: blockedCreatorIds } } : {}),
      },
      select: {
        id: true, mediaType: true, mediaUrl: true, caption: true, createdAt: true, viewCount: true, shareCount: true,
        creator: { select: { handle: true, displayName: true, avatarUrl: true, bio: true } },
        products: { where: { product: { status: "APPROVED", seller: { status: "APPROVED" }, category: { isActive: true } } },
          select: { product: { select: { id: true, nameEn: true, slug: true, pricePaisa: true } } } },
        _count: { select: { likes: true, comments: { where: { status: "PUBLISHED" } } } },
        likes: { where: { userId: viewerId ?? "" }, select: { id: true } },
        saves: { where: { userId: viewerId ?? "" }, select: { id: true } },
        comments: {
          where: { status: "PUBLISHED", user: { isActive: true } },
          orderBy: { createdAt: "asc" },
          take: 100,
          select: { id: true, body: true, createdAt: true, user: { select: { name: true } } },
        },
      },
    });
    if (!post) throw new NotFoundException("Published post not found.");
    const { comments, ...feedItem } = post;
    return { ...this.mapFeedItem(feedItem), comments };
  }

  /** Vertical Reels feed: published videos only, newest first, cursor paged. */
  async reelsFeed(limit?: string, authorization?: string, cursor?: string) {
    const parsed = Number(limit ?? 10);
    const take = Number.isInteger(parsed) ? Math.min(20, Math.max(1, parsed)) : 10;
    const viewerId = await this.feedViewer(authorization);
    const blockedCreatorIds = await this.feedBlockFilter(viewerId);
    const items = await this.prisma.socialPost.findMany({
      where: {
        status: "PUBLISHED", mediaType: "VIDEO", creator: { user: { isActive: true } },
        ...(blockedCreatorIds.length ? { creatorProfileId: { notIn: blockedCreatorIds } } : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: take + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true, mediaType: true, mediaUrl: true, caption: true, createdAt: true, viewCount: true, shareCount: true,
        creator: { select: { handle: true, displayName: true, avatarUrl: true } },
        products: { where: { product: { status: "APPROVED", seller: { status: "APPROVED" }, category: { isActive: true } } },
          select: { product: { select: { id: true, nameEn: true, slug: true, pricePaisa: true } } } },
        _count: { select: { likes: true, comments: { where: { status: "PUBLISHED" } } } },
        likes: { where: { userId: viewerId ?? "" }, select: { id: true } },
        saves: { where: { userId: viewerId ?? "" }, select: { id: true } },
      },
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
        status: "PUBLISHED", creator: { user: { isActive: true } },
        createdAt: { gte: new Date(Date.now() - windowDays * 86_400_000) },
        ...(blockedCreatorIds.length ? { creatorProfileId: { notIn: blockedCreatorIds } } : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 120,
      select: {
        id: true, mediaType: true, mediaUrl: true, caption: true, createdAt: true, viewCount: true, shareCount: true,
        creator: { select: { handle: true, displayName: true, avatarUrl: true } },
        products: { where: { product: { status: "APPROVED", seller: { status: "APPROVED" }, category: { isActive: true } } },
          select: { product: { select: { id: true, nameEn: true, slug: true, pricePaisa: true } } } },
        _count: { select: { likes: true, comments: { where: { status: "PUBLISHED" } } } },
        likes: { where: { userId: viewerId ?? "" }, select: { id: true } },
        saves: { where: { userId: viewerId ?? "" }, select: { id: true } },
      },
    });
    const score = (item: (typeof candidates)[number]) =>
      item._count.likes * 3 + item._count.comments * 2 + item.shareCount * 2 + Math.floor(item.viewCount / 25) + item.saves.length;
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
    const viewerId = await this.optionalUserId(authorization);
    const post = await this.prisma.socialPost.findFirst({
      where: { id: postId, status: "PUBLISHED", creator: { user: { isActive: true } } },
      select: { id: true },
    });
    if (!post) throw new NotFoundException("Published post not found.");
    if (viewerId) await this.enforceSocialRateLimit(viewerId, "VIEW", 240);
    const updated = await this.prisma.socialPost.update({
      where: { id: postId },
      data: { viewCount: { increment: 1 } },
      select: { viewCount: true },
    });
    return { id: postId, viewCount: updated.viewCount };
  }

  /** Counts one share action so trending ranking can use it. */
  async recordShare(authorization: string | undefined, postId: string) {
    const viewerId = await this.optionalUserId(authorization);
    const post = await this.prisma.socialPost.findFirst({
      where: { id: postId, status: "PUBLISHED", creator: { user: { isActive: true } } },
      select: { id: true, mediaUrl: true, mediaType: true },
    });
    if (!post) throw new NotFoundException("Published post not found.");
    if (viewerId) await this.enforceSocialRateLimit(viewerId, "SHARE", 30);
    const updated = await this.prisma.socialPost.update({
      where: { id: postId },
      data: { shareCount: { increment: 1 } },
      select: { shareCount: true },
    });
    return { id: postId, shareCount: updated.shareCount, mediaUrl: post.mediaUrl, mediaType: post.mediaType };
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
    const adminUserId = await this.adminContext(authorization);
    const post = await this.prisma.socialPost.findUnique({ where: { id }, select: { id: true, status: true, mediaType: true, mediaUrl: true } });
    if (!post) throw new NotFoundException("Post not found.");
    if (post.status !== "PENDING_REVIEW") throw new ConflictException("Only pending posts can be processed.");
    let storageKey: string;
    try { storageKey = new URL(post.mediaUrl).pathname.split("/").filter(Boolean).map(decodeURIComponent).join("/"); }
    catch { throw new ConflictException("Post media URL is invalid."); }
    if (!storageKey.startsWith("social/quarantine/")) throw new ConflictException("Post media is not in quarantine.");
    const processed = await this.mediaStorage.processQuarantinedMedia(storageKey, post.mediaType);
    await this.prisma.$transaction(async (tx) => {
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

  async reviewPost(authorization: string | undefined, id: string, input: { action: "APPROVE" | "REJECT"; notes?: string }) {
    const adminUserId = await this.adminContext(authorization);
    if (!["APPROVE", "REJECT"].includes(input.action) || (input.notes?.length ?? 0) > 1000) throw new BadRequestException("Invalid moderation decision.");
    return this.prisma.$transaction(async (tx) => {
      if (input.action === "APPROVE") {
        const candidate = await tx.socialPost.findUnique({ where: { id }, select: { status: true, mediaUrl: true } });
        if (!candidate) throw new NotFoundException("Post not found.");
        if (candidate.status !== "PENDING_REVIEW") throw new ConflictException("Only pending posts can be reviewed.");
        if (candidate.mediaUrl.includes("/social/quarantine/")) {
          throw new ConflictException("This media is still quarantined. It must pass the media safety pipeline before publication.");
        }
      }
      const result = await tx.socialPost.updateMany({
        where: { id, status: "PENDING_REVIEW" },
        data: {
          status: input.action === "APPROVE" ? "PUBLISHED" : "REJECTED",
          moderationNotes: input.notes?.trim() || null, reviewedAt: new Date(), reviewedByUserId: adminUserId,
        },
      });
      if (!result.count) {
        const exists = await tx.socialPost.findUnique({ where: { id }, select: { id: true } });
        if (!exists) throw new NotFoundException("Post not found.");
        throw new ConflictException("Only pending posts can be reviewed.");
      }
      const updated = await tx.socialPost.findUniqueOrThrow({ where: { id } });
      await tx.adminAuditLog.create({ data: {
        actorUserId: adminUserId, action: "SOCIAL_POST_" + input.action, targetType: "SocialPost", targetId: id,
        metadata: { notes: input.notes?.trim() || null },
      } });
      return updated;
    });
  }

  async reportPost(authorization: string | undefined, postId: string, input: { reason: string; details?: string }) {
    const reporterUserId = await this.userContext(authorization);
    const post = await this.prisma.socialPost.findFirst({
      where: { id: postId, status: "PUBLISHED", creator: { user: { isActive: true } } },
      select: { id: true, creator: { select: { userId: true } } },
    });
    if (!post) throw new NotFoundException("Published post not found.");
    if (post.creator.userId === reporterUserId) throw new BadRequestException("You cannot report your own post.");
    await this.enforceSocialRateLimit(reporterUserId, "REPORT", 5);
    try {
      return await this.prisma.socialPostReport.create({
        data: { postId, reporterUserId, reason: input.reason as never, details: input.details?.trim() || null },
        select: { id: true, reason: true, status: true, createdAt: true },
      });
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
        throw new ConflictException("You have already reported this post.");
      }
      throw error;
    }
  }

  async blockCreator(authorization: string | undefined, handle: string) {
    const blockerUserId = await this.userContext(authorization);
    const creator = await this.prisma.creatorProfile.findFirst({
      where: { handle: handle.toLowerCase(), user: { isActive: true } }, select: { id: true, userId: true },
    });
    if (!creator) throw new NotFoundException("Creator not found.");
    if (creator.userId === blockerUserId) throw new BadRequestException("You cannot block your own creator profile.");
    await this.prisma.creatorBlock.upsert({
      where: { blockerUserId_creatorProfileId: { blockerUserId, creatorProfileId: creator.id } },
      create: { blockerUserId, creatorProfileId: creator.id },
      update: {},
    });
    return { blocked: true, handle: handle.toLowerCase() };
  }

  async myBlockedCreators(authorization?: string) {
    const blockerUserId = await this.userContext(authorization);
    const blocks = await this.prisma.creatorBlock.findMany({
      where: { blockerUserId }, orderBy: { createdAt: "desc" },
      select: { createdAt: true, creator: { select: { handle: true, displayName: true, avatarUrl: true } } },
    });
    return blocks.map((block) => ({ ...block.creator, blockedAt: block.createdAt }));
  }

  async creatorBlockStatus(authorization: string | undefined, handle: string) {
    const blockerUserId = await this.userContext(authorization);
    const creator = await this.prisma.creatorProfile.findUnique({ where: { handle: handle.toLowerCase() }, select: { id: true } });
    if (!creator) throw new NotFoundException("Creator not found.");
    const block = await this.prisma.creatorBlock.findUnique({ where: { blockerUserId_creatorProfileId: { blockerUserId, creatorProfileId: creator.id } }, select: { id: true } });
    return { blocked: Boolean(block), handle: handle.toLowerCase() };
  }

  async unblockCreator(authorization: string | undefined, handle: string) {
    const blockerUserId = await this.userContext(authorization);
    const creator = await this.prisma.creatorProfile.findUnique({ where: { handle: handle.toLowerCase() }, select: { id: true } });
    if (!creator) return { blocked: false, handle: handle.toLowerCase() };
    await this.prisma.creatorBlock.deleteMany({ where: { blockerUserId, creatorProfileId: creator.id } });
    return { blocked: false, handle: handle.toLowerCase() };
  }

  async moderationReports(authorization: string | undefined, status?: string) {
    await this.adminContext(authorization);
    if (status && !["OPEN", "DISMISSED", "ACTION_TAKEN"].includes(status)) throw new BadRequestException("Invalid report status.");
    return this.prisma.socialPostReport.findMany({
      where: status ? { status: status as "OPEN" | "DISMISSED" | "ACTION_TAKEN" } : { status: "OPEN" },
      orderBy: { createdAt: "asc" }, take: 100,
      select: {
        id: true, reason: true, details: true, status: true, createdAt: true,
        post: { select: { id: true, mediaType: true, mediaUrl: true, caption: true, status: true, creator: { select: { handle: true, displayName: true } } } },
      },
    });
  }

  async reviewReport(authorization: string | undefined, id: string, input: { action: "DISMISS" | "HIDE_POST"; notes?: string }) {
    const adminUserId = await this.adminContext(authorization);
    return this.prisma.$transaction(async (tx) => {
      const report = await tx.socialPostReport.findUnique({ where: { id }, select: { id: true, postId: true, status: true } });
      if (!report) throw new NotFoundException("Report not found.");
      if (report.status !== "OPEN") throw new ConflictException("This report has already been reviewed.");
      if (input.action === "HIDE_POST") {
        await tx.socialPost.updateMany({ where: { id: report.postId, status: "PUBLISHED" }, data: { status: "HIDDEN" } });
      }
      const updated = await tx.socialPostReport.update({
        where: { id },
        data: {
          status: input.action === "DISMISS" ? "DISMISSED" : "ACTION_TAKEN",
          reviewNotes: input.notes?.trim() || null, reviewedByUserId: adminUserId, reviewedAt: new Date(),
        },
        select: { id: true, status: true, reviewNotes: true, reviewedAt: true },
      });
      await tx.adminAuditLog.create({
        data: {
          actorUserId: adminUserId, action: "SOCIAL_REPORT_" + input.action,
          targetType: "SocialPostReport", targetId: id,
          metadata: { postId: report.postId, notes: input.notes?.trim() || null },
        },
      });
      return updated;
    });
  }


  async followCreator(authorization: string | undefined, handle: string) {
    const followerUserId = await this.userContext(authorization);
    const creator = await this.prisma.creatorProfile.findFirst({ where: { handle: handle.toLowerCase(), user: { isActive: true } }, select: { id: true, userId: true, displayName: true } });
    if (!creator) throw new NotFoundException("Creator not found.");
    await this.enforceSocialRateLimit(followerUserId, "FOLLOW", 20);
    if (creator.userId === followerUserId) throw new BadRequestException("You cannot follow yourself.");
    const existing = await this.prisma.creatorFollow.findUnique({ where: { followerUserId_creatorProfileId: { followerUserId, creatorProfileId: creator.id } }, select: { id: true } });
    if (!existing) {
      try {
        await this.prisma.$transaction(async (tx) => {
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
    const followerUserId = await this.userContext(authorization);
    const creator = await this.prisma.creatorProfile.findUnique({ where: { handle: handle.toLowerCase() }, select: { id: true } });
    if (!creator) return { following: false, handle: handle.toLowerCase() };
    await this.prisma.creatorFollow.deleteMany({ where: { followerUserId, creatorProfileId: creator.id } });
    return { following: false, handle: handle.toLowerCase() };
  }

  async myAnalytics(authorization?: string) {
    const userId = await this.userContext(authorization);
    const creator = await this.prisma.creatorProfile.findUnique({
      where: { userId },
      select: { id: true, handle: true, displayName: true, createdAt: true },
    });
    if (!creator) throw new NotFoundException("Create your Creator Profile to view analytics.");

    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const [followers, newFollowers, publishedPosts, pendingPosts, rejectedPosts, likes, comments, views, topPosts] = await Promise.all([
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
        where: { creatorProfileId: creator.id, status: "PUBLISHED" },
        orderBy: { createdAt: "desc" }, take: 10,
        select: { id: true, caption: true, mediaType: true, createdAt: true,
          _count: { select: { likes: true, comments: { where: { status: "PUBLISHED" } } } } },
      }),
    ]);

    const interactions30d = likes + comments;
    return {
      creator: { handle: creator.handle, displayName: creator.displayName, memberSince: creator.createdAt },
      period: { days: 30, since },
      audience: { followers, newFollowers30d: newFollowers },
      content: { publishedPosts, pendingPosts, rejectedPosts, totalViews: views._sum.viewCount ?? 0, totalShares: views._sum.shareCount ?? 0 },
      engagement: { likes30d: likes, comments30d: comments, interactions30d },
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
      select: { id: true, userId: true, handle: true, displayName: true, _count: { select: { followers: true, posts: true } } },
    });
    if (!creator) throw new NotFoundException("Creator not found.");
    const [publishedPosts, likes, following] = await Promise.all([
      this.prisma.socialPost.count({ where: { creatorProfileId: creator.id, status: "PUBLISHED" } }),
      this.prisma.socialPostLike.count({ where: { post: { creatorProfileId: creator.id, status: "PUBLISHED" } } }),
      this.optionalUserId(authorization).then((userId) => userId ? this.prisma.creatorFollow.findUnique({ where: { followerUserId_creatorProfileId: { followerUserId: userId, creatorProfileId: creator.id } }, select: { id: true } }) : null),
    ]);
    return { handle: creator.handle, displayName: creator.displayName, followers: creator._count.followers, publishedPosts, likes, following: Boolean(following) };
  }

  private async optionalUserId(authorization?: string): Promise<string | null> {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) return null;
    const session = await this.prisma.customerSession.findFirst({
      where: { tokenHash: sha256(match[1]), revokedAt: null, expiresAt: { gt: new Date() }, user: { isActive: true } },
      select: { userId: true },
    });
    return session?.userId ?? null;
  }

  async toggleLike(authorization: string | undefined, postId: string) {
    const userId = await this.userContext(authorization);
    const post = await this.prisma.socialPost.findFirst({ where: { id: postId, status: "PUBLISHED", creator: { user: { isActive: true } } }, select: { id: true, creator: { select: { userId: true } } } });
    if (!post) throw new NotFoundException("Published post not found.");
    await this.enforceSocialRateLimit(userId, "LIKE", 60);
    const existing = await this.prisma.socialPostLike.findUnique({ where: { userId_postId: { userId, postId } }, select: { id: true } });
    if (existing) {
      await this.prisma.socialPostLike.delete({ where: { id: existing.id } });
      return { liked: false, likes: await this.prisma.socialPostLike.count({ where: { postId } }) };
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.socialPostLike.create({ data: { userId, postId } });
      if (post.creator.userId !== userId) await tx.socialNotification.create({ data: {
        recipientUserId: post.creator.userId, actorUserId: userId, postId, type: "POST_LIKE", message: "Someone liked your post.",
      } });
    });
    return { liked: true, likes: await this.prisma.socialPostLike.count({ where: { postId } }) };
  }

  async createComment(authorization: string | undefined, postId: string, input: { body: string }) {
    const userId = await this.userContext(authorization);
    const post = await this.prisma.socialPost.findFirst({ where: { id: postId, status: "PUBLISHED", creator: { user: { isActive: true } } }, select: { id: true } });
    if (!post) throw new NotFoundException("Published post not found.");
    await this.enforceSocialRateLimit(userId, "COMMENT", 8);
    const body = input.body.trim();
    if (!body || body.length > 1000) throw new BadRequestException("Comment must be between 1 and 1000 characters.");
    return this.prisma.socialPostComment.create({
      data: { userId, postId, body, status: "PENDING_REVIEW" },
      select: { id: true, body: true, status: true, createdAt: true },
    });
  }

  async publicComments(postId: string, limit?: string) {
    const parsed = Number(limit ?? 30);
    const take = Number.isInteger(parsed) ? Math.min(50, Math.max(1, parsed)) : 30;
    const post = await this.prisma.socialPost.findFirst({ where: { id: postId, status: "PUBLISHED", creator: { user: { isActive: true } } }, select: { id: true } });
    if (!post) throw new NotFoundException("Published post not found.");
    return this.prisma.socialPostComment.findMany({
      where: { postId, status: "PUBLISHED", user: { isActive: true } }, orderBy: { createdAt: "asc" }, take,
      select: { id: true, body: true, createdAt: true, user: { select: { name: true } } },
    });
  }

  async reviewComment(authorization: string | undefined, id: string, input: { action: "APPROVE" | "HIDE" | "REMOVE"; notes?: string }) {
    const adminUserId = await this.adminContext(authorization);
    const status = input.action === "APPROVE" ? "PUBLISHED" : input.action === "HIDE" ? "HIDDEN" : "REMOVED";
    return this.prisma.$transaction(async (tx) => {
      const comment = await tx.socialPostComment.findUnique({ where: { id }, select: { id: true, status: true, post: { select: { creator: { select: { userId: true } } } } } });
      if (!comment) throw new NotFoundException("Comment not found.");
      if (comment.status !== "PENDING_REVIEW") throw new ConflictException("Only pending comments can be reviewed.");
      const updated = await tx.socialPostComment.update({ where: { id }, data: { status, moderationNote: input.notes?.trim() || null, reviewedAt: new Date(), reviewedByUserId: adminUserId }, select: { id: true, status: true, reviewedAt: true } });
      if (status === "PUBLISHED") await tx.socialNotification.create({ data: { recipientUserId: comment.post.creator.userId, actorUserId: adminUserId, type: "NEW_COMMENT", message: "A new comment on your post was approved." } });
      await tx.adminAuditLog.create({ data: { actorUserId: adminUserId, action: "SOCIAL_COMMENT_" + input.action, targetType: "SocialPostComment", targetId: id, metadata: { notes: input.notes?.trim() || null } } });
      return updated;
    });
  }

  async toggleSave(authorization: string | undefined, postId: string) {
    const userId = await this.userContext(authorization);
    const post = await this.prisma.socialPost.findFirst({ where: { id: postId, status: "PUBLISHED", creator: { user: { isActive: true } } }, select: { id: true } });
    if (!post) throw new NotFoundException("Published post not found.");
    const existing = await this.prisma.socialPostSave.findUnique({ where: { userId_postId: { userId, postId } }, select: { id: true } });
    if (existing) {
      await this.prisma.socialPostSave.delete({ where: { id: existing.id } });
      return { saved: false };
    }
    await this.prisma.socialPostSave.create({ data: { userId, postId } });
    return { saved: true };
  }

  async savedPosts(authorization: string | undefined) {
    const userId = await this.userContext(authorization);
    return this.prisma.socialPostSave.findMany({
      where: { userId, post: { status: "PUBLISHED", creator: { user: { isActive: true } } } },
      orderBy: { createdAt: "desc" }, take: 100,
      select: { createdAt: true, post: { select: { id: true, mediaType: true, mediaUrl: true, caption: true, createdAt: true, creator: { select: { handle: true, displayName: true, avatarUrl: true } }, products: { select: { product: { select: { id: true, nameEn: true, slug: true } } } } } } },
    });
  }

  async notifications(authorization: string | undefined) {
    const userId = await this.userContext(authorization);
    return this.prisma.socialNotification.findMany({
      where: { recipientUserId: userId }, orderBy: { createdAt: "desc" }, take: 50,
      select: { id: true, type: true, message: true, readAt: true, createdAt: true, actor: { select: { name: true } }, post: { select: { id: true } } },
    });
  }

  async markNotificationRead(authorization: string | undefined, id: string) {
    const userId = await this.userContext(authorization);
    const result = await this.prisma.socialNotification.updateMany({ where: { id, recipientUserId: userId, readAt: null }, data: { readAt: new Date() } });
    if (!result.count) {
      const exists = await this.prisma.socialNotification.findFirst({ where: { id, recipientUserId: userId }, select: { id: true } });
      if (!exists) throw new NotFoundException("Notification not found.");
    }
    return { read: true };
  }

  async adminCommentQueue(authorization: string | undefined) {
    await this.adminContext(authorization);
    return this.prisma.socialPostComment.findMany({
      where: { status: "PENDING_REVIEW" }, orderBy: { createdAt: "asc" }, take: 100,
      select: { id: true, body: true, createdAt: true, user: { select: { name: true } }, post: { select: { id: true, caption: true, creator: { select: { handle: true } } } } },
    });
  }

}
