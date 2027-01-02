import { chatSafetyWarning } from "./chat-safety";
import { AdminAccessService } from "../auth/admin-access.service";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Optional,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import {
  ChatAttachmentKind,
  ChatMessageType,
  ChatParticipantRole,
  ChatReportReason,
  ChatReportStatus,
  Prisma,
  UserRole,
} from "@prisma/client";
import { ConfigService } from "@nestjs/config";
import { createHash, randomUUID } from "node:crypto";
import * as path from "node:path";
import { PrismaService } from "../../database/prisma.service";
import { publicMediaUrl } from "../sellers/media-url";
import { MediaSweepService } from "../media/media-sweep.service";
import {
  AdminReportQueryDto,
  AdminReviewReportDto,
  BlockConversationDto,
  ConversationQueryDto,
  ReactMessageDto,
  ReportConversationDto,
  SendMessageDto,
  StartConversationDto,
  ThreadQueryDto,
  UpdateConversationDto,
  UploadAttachmentDto,
} from "./dto/chat.dto";
import {
  lockAdminSessionForWrite,
  lockSellerSessionForWrite,
  lockSessionForWrite,
  revokeSessionsLocked,
} from "../customers/customer-session";

const MAX_ATTACHMENTS = 5;
const MAX_ATTACHMENT_BYTES = 12 * 1024 * 1024;
const MESSAGE_RATE_LIMIT = 25;
const ONLINE_WINDOW_MS = 2 * 60 * 1000;
const TYPING_WINDOW_MS = 7 * 1000;

type AttachmentSpec = {
  extension: string;
  kind: ChatAttachmentKind;
  maxBytes: number;
  signature: (buffer: Buffer) => boolean;
};

const startsWith = (buffer: Buffer, bytes: number[]) =>
  buffer.length >= bytes.length && bytes.every((byte, index) => buffer[index] === byte);

const attachmentSpecs: Record<string, AttachmentSpec> = {
  "image/jpeg": {
    extension: "jpg",
    kind: ChatAttachmentKind.IMAGE,
    maxBytes: 10 * 1024 * 1024,
    signature: (buffer) => buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
  },
  "image/png": {
    extension: "png",
    kind: ChatAttachmentKind.IMAGE,
    maxBytes: 10 * 1024 * 1024,
    signature: (buffer) => startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  },
  "image/webp": {
    extension: "webp",
    kind: ChatAttachmentKind.IMAGE,
    maxBytes: 10 * 1024 * 1024,
    signature: (buffer) => buffer.length > 12 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP",
  },
  "image/avif": {
    extension: "avif",
    kind: ChatAttachmentKind.IMAGE,
    maxBytes: 10 * 1024 * 1024,
    signature: (buffer) => buffer.length > 12 && buffer.toString("ascii", 4, 8) === "ftyp" && buffer.toString("ascii", 8, 12).includes("avif"),
  },
  "image/gif": {
    extension: "gif",
    kind: ChatAttachmentKind.IMAGE,
    maxBytes: 10 * 1024 * 1024,
    signature: (buffer) => buffer.toString("ascii", 0, 4) === "GIF8",
  },
  "video/mp4": {
    extension: "mp4",
    kind: ChatAttachmentKind.VIDEO,
    maxBytes: MAX_ATTACHMENT_BYTES,
    signature: (buffer) => buffer.length > 12 && buffer.toString("ascii", 4, 8) === "ftyp",
  },
  "video/webm": {
    extension: "webm",
    kind: ChatAttachmentKind.VIDEO,
    maxBytes: MAX_ATTACHMENT_BYTES,
    signature: (buffer) => startsWith(buffer, [0x1a, 0x45, 0xdf, 0xa3]),
  },
  "video/quicktime": {
    extension: "mov",
    kind: ChatAttachmentKind.VIDEO,
    maxBytes: MAX_ATTACHMENT_BYTES,
    signature: (buffer) => buffer.length > 12 && buffer.toString("ascii", 4, 8) === "ftyp",
  },
  "application/pdf": {
    extension: "pdf",
    kind: ChatAttachmentKind.FILE,
    maxBytes: 8 * 1024 * 1024,
    signature: (buffer) => buffer.length > 4 && buffer.toString("ascii", 0, 5) === "%PDF-",
  },
  "application/zip": {
    extension: "zip",
    kind: ChatAttachmentKind.FILE,
    maxBytes: 8 * 1024 * 1024,
    signature: (buffer) => startsWith(buffer, [0x50, 0x4b, 0x03, 0x04]),
  },
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": {
    extension: "docx",
    kind: ChatAttachmentKind.FILE,
    maxBytes: 8 * 1024 * 1024,
    signature: (buffer) => startsWith(buffer, [0x50, 0x4b, 0x03, 0x04]),
  },
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": {
    extension: "xlsx",
    kind: ChatAttachmentKind.FILE,
    maxBytes: 8 * 1024 * 1024,
    signature: (buffer) => startsWith(buffer, [0x50, 0x4b, 0x03, 0x04]),
  },
  "application/msword": {
    extension: "doc",
    kind: ChatAttachmentKind.FILE,
    maxBytes: 8 * 1024 * 1024,
    signature: (buffer) => startsWith(buffer, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
  },
  "application/vnd.ms-excel": {
    extension: "xls",
    kind: ChatAttachmentKind.FILE,
    maxBytes: 8 * 1024 * 1024,
    signature: (buffer) => startsWith(buffer, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
  },
  "text/plain": {
    extension: "txt",
    kind: ChatAttachmentKind.FILE,
    maxBytes: 2 * 1024 * 1024,
    signature: () => true,
  },
};

type ChatActor = {
  sessionId: string;
  userId: string;
  role: UserRole;
  name: string | null;
  chatBlockedAt: Date | null;
  seller: { id: string; storeName: string; storeSlug: string } | null;
};

const conversationInclude = {
  product: {
    select: {
      id: true,
      nameEn: true,
      nameBn: true,
      slug: true,
      pricePaisa: true,
      compareAtPricePaisa: true,
      stockOnHand: true,
      warrantyDays: true,
      returnDays: true,
      returnEligible: true,
      shortDescriptionEn: true,
      images: { where: { status: "APPROVED" }, orderBy: { sortOrder: "asc" }, take: 1, select: { storageKey: true, altText: true } },
    },
  },
  seller: { select: { id: true, userId: true, storeName: true, storeSlug: true } },
  buyer: { select: { id: true, name: true } },
  order: { select: { id: true, status: true, paymentStatus: true, totalPaisa: true, createdAt: true } },
  participants: {
    select: {
      userId: true,
      role: true,
      lastReadAt: true,
      lastSeenAt: true,
      typingAt: true,
      archivedAt: true,
      hiddenAt: true,
      unreadCount: true,
      user: { select: { id: true, name: true } },
    },
  },
} satisfies Prisma.ConversationInclude;

const messageInclude = {
  attachments: { select: { id: true, fileName: true, mimeType: true, sizeBytes: true, kind: true } },
  reactions: { select: { emoji: true, userId: true } },
  replyTo: { select: { id: true, body: true, type: true, senderUserId: true, deletedAt: true } },
} satisfies Prisma.ChatMessageInclude;

type ConversationRow = Prisma.ConversationGetPayload<{ include: typeof conversationInclude }>;
type MessageRow = Prisma.ChatMessageGetPayload<{ include: typeof messageInclude }>;

@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly access?: AdminAccessService,
    @Optional() private readonly sweep?: MediaSweepService,
    @Optional() private readonly config?: ConfigService,
  ) {}

  /**
   * Attachment bytes go through the shared MediaSweepService object driver
   * (local disk in development, Supabase Storage or S3/R2 when configured)
   * so they survive a Render deploy/restart (KI-091). ChatModule does not
   * import MediaModule; the driver is stateless apart from config, so
   * build it directly when Nest has not injected one. Attachments are
   * never given a public URL: reads stay behind attachmentForParticipant /
   * adminAttachment and fetch bytes with server credentials.
   */
  private mediaDriver(): MediaSweepService {
    return this.sweep ?? new MediaSweepService(this.prisma, this.config ?? new ConfigService());
  }

  private adminAccess(): AdminAccessService {
    return this.access ?? new AdminAccessService(this.prisma);
  }

  private tokenHash(authorization?: string): string {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("Please sign in to use marketplace chat.");
    return createHash("sha256").update(match[1]).digest("hex");
  }

  private async actor(authorization?: string, allowAdmin = false): Promise<ChatActor> {
    const tokenHash = this.tokenHash(authorization);
    const roles: UserRole[] = allowAdmin
      ? [UserRole.CUSTOMER, UserRole.SELLER, UserRole.ADMIN, UserRole.STAFF]
      : [UserRole.CUSTOMER, UserRole.SELLER];
    const session = await this.prisma.customerSession.findFirst({
      where: {
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { isActive: true, role: { in: roles } },
      },
      select: {
        id: true,
        user: {
          select: {
            id: true,
            name: true,
            role: true,
            chatBlockedAt: true,
            sellerProfile: { select: { id: true, storeName: true, storeSlug: true, status: true } },
          },
        },
      },
    });
    if (!session) throw new UnauthorizedException("Your session has expired. Please sign in again.");
    if (session.user.role === UserRole.SELLER && session.user.sellerProfile?.status !== "APPROVED") {
      throw new UnauthorizedException("An approved seller account is required for seller chat.");
    }
    await this.prisma.customerSession.update({
      where: { id: session.id },
      data: { lastUsedAt: new Date() },
    });
    return {
      sessionId: session.id,
      userId: session.user.id,
      role: session.user.role,
      name: session.user.name,
      chatBlockedAt: session.user.chatBlockedAt,
      seller: session.user.sellerProfile
        ? { id: session.user.sellerProfile.id, storeName: session.user.sellerProfile.storeName, storeSlug: session.user.sellerProfile.storeSlug }
        : null,
    };
  }

  private async customerActor(authorization?: string): Promise<ChatActor> {
    const actor = await this.actor(authorization);
    if (actor.role !== UserRole.CUSTOMER) throw new ForbiddenException("Buyer chat requires a customer account.");
    return actor;
  }

  private assertCanChat(actor: ChatActor) {
    if (actor.chatBlockedAt) {
      throw new ForbiddenException("Chat has been restricted on this account. Please contact ANAN support.");
    }
  }

  /**
   * In-transaction session re-check for chat writes (KI-116): the upfront
   * actor() check alone leaves a window where a revoke (or a seller
   * suspension, or a chat block landing mid-request) still lets the write
   * commit. The guard matching the actor's role runs first inside the
   * writing transaction, behind the same per-session lock the revoke paths
   * take. It never widens access: customers re-check as CUSTOMER, sellers
   * must still be APPROVED, admins still need CATALOG_MANAGE.
   */
  private async guardChatWrite(
    tx: Prisma.TransactionClient,
    actor: ChatActor,
    options: { requireCanChat?: boolean } = {},
  ): Promise<void> {
    if (actor.role === UserRole.SELLER) {
      await lockSellerSessionForWrite(tx, actor.sessionId);
    } else if (actor.role === UserRole.ADMIN || actor.role === UserRole.STAFF) {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
    } else {
      await lockSessionForWrite(tx, actor.sessionId, { role: UserRole.CUSTOMER });
    }
    if (options.requireCanChat) {
      const user = await tx.user.findUnique({
        where: { id: actor.userId },
        select: { chatBlockedAt: true },
      });
      if (user?.chatBlockedAt) {
        throw new ForbiddenException("Chat has been restricted on this account. Please contact ANAN support.");
      }
    }
  }

  /** Short re-check transaction for the duplicate-message early return. */
  private async recheckChatWrite(actor: ChatActor): Promise<void> {
    await this.prisma.$transaction((tx) => this.guardChatWrite(tx, actor, { requireCanChat: true }));
  }

  private async adminActor(authorization?: string): Promise<ChatActor> {
    await this.adminAccess().require(authorization, ADMIN_PERMISSIONS.CATALOG_MANAGE);
    return this.actor(authorization, true);
  }

  private async participantOrThrow(actor: ChatActor, conversationId: string) {
    const participant = await this.prisma.conversationParticipant.findUnique({
      where: { conversationId_userId: { conversationId, userId: actor.userId } },
      select: {
        id: true,
        role: true,
        lastReadAt: true,
        lastSeenAt: true,
        unreadCount: true,
        archivedAt: true,
        hiddenAt: true,
        conversation: {
          select: { id: true, buyerUserId: true, sellerId: true, productId: true, orderId: true, seller: { select: { userId: true } } },
        },
      },
    });
    // A non-participant gets the same response as a missing conversation, so a
    // seller cannot probe whether another store has a particular chat id.
    if (!participant) throw new NotFoundException("Conversation not found.");
    if (actor.role === UserRole.CUSTOMER && participant.role !== ChatParticipantRole.BUYER) {
      throw new NotFoundException("Conversation not found.");
    }
    if (actor.role === UserRole.SELLER) {
      if (participant.role !== ChatParticipantRole.SELLER || participant.conversation.sellerId !== actor.seller?.id) {
        throw new NotFoundException("Conversation not found.");
      }
    }
    if (actor.role === UserRole.CUSTOMER && participant.conversation.buyerUserId !== actor.userId) {
      throw new NotFoundException("Conversation not found.");
    }
    return participant;
  }

  private productView(product: ConversationRow["product"]) {
    const image = product.images[0];
    return {
      id: product.id,
      nameEn: product.nameEn,
      nameBn: product.nameBn,
      slug: product.slug,
      pricePaisa: product.pricePaisa.toString(),
      compareAtPricePaisa: product.compareAtPricePaisa?.toString() ?? null,
      stockOnHand: product.stockOnHand,
      warrantyDays: product.warrantyDays,
      returnDays: product.returnDays,
      returnEligible: product.returnEligible,
      shortDescription: product.shortDescriptionEn,
      image: image ? { url: publicMediaUrl(image.storageKey), altText: image.altText } : null,
    };
  }

  private orderView(order: ConversationRow["order"]) {
    if (!order) return null;
    return {
      id: order.id,
      status: order.status,
      paymentStatus: order.paymentStatus,
      totalPaisa: order.totalPaisa.toString(),
      createdAt: order.createdAt.toISOString(),
    };
  }

  private counterpartView(conversation: ConversationRow, actor: ChatActor) {
    if (actor.role === UserRole.SELLER) {
      const participant = conversation.participants.find((item) => item.userId === conversation.buyerUserId);
      return {
        userId: conversation.buyerUserId,
        name: conversation.buyer.name?.trim() || "ANAN customer",
        storeName: null,
        storeSlug: null,
        role: "BUYER" as const,
        online: this.isOnline(participant?.lastSeenAt),
        typing: this.isTyping(participant?.typingAt),
      };
    }
    const participant = conversation.participants.find((item) => item.userId === conversation.seller.userId);
    return {
      userId: conversation.seller.userId,
      name: conversation.seller.storeName,
      storeName: conversation.seller.storeName,
      storeSlug: conversation.seller.storeSlug,
      role: "SELLER" as const,
      online: this.isOnline(participant?.lastSeenAt),
      typing: this.isTyping(participant?.typingAt),
    };
  }

  private isOnline(value?: Date | null) {
    return Boolean(value && Date.now() - value.getTime() < ONLINE_WINDOW_MS);
  }

  private isTyping(value?: Date | null) {
    return Boolean(value && Date.now() - value.getTime() < TYPING_WINDOW_MS);
  }

  private serializeAttachment(attachment: MessageRow["attachments"][number]) {
    return {
      id: attachment.id,
      fileName: attachment.fileName,
      mimeType: attachment.mimeType,
      sizeBytes: attachment.sizeBytes,
      kind: attachment.kind,
      url: `/api/chat/attachments/${encodeURIComponent(attachment.id)}`,
    };
  }

  private serializeMessage(message: MessageRow, actor: ChatActor, otherLastReadAt?: Date | null, otherLastSeenAt?: Date | null) {
    return {
      id: message.id,
      conversationId: message.conversationId,
      senderUserId: message.senderUserId,
      mine: message.senderUserId === actor.userId,
      type: message.type,
      body: message.deletedAt ? null : message.body,
      deleted: Boolean(message.deletedAt),
      createdAt: message.createdAt.toISOString(),
      attachments: message.attachments.map((attachment) => this.serializeAttachment(attachment)),
      replyTo: message.replyTo
        ? {
            id: message.replyTo.id,
            body: message.replyTo.deletedAt ? "This message was deleted." : message.replyTo.body,
            type: message.replyTo.type,
            mine: message.replyTo.senderUserId === actor.userId,
          }
        : null,
      reactions: Object.entries(
        message.reactions.reduce<Record<string, { count: number; mine: boolean }>>((groups, reaction) => {
          const group = groups[reaction.emoji] ?? { count: 0, mine: false };
          group.count += 1;
          group.mine = group.mine || reaction.userId === actor.userId;
          groups[reaction.emoji] = group;
          return groups;
        }, {}),
      ).map(([emoji, value]) => ({ emoji, ...value })),
      read: Boolean(otherLastReadAt && message.senderUserId === actor.userId && message.createdAt <= otherLastReadAt),
      delivered: Boolean(otherLastSeenAt && message.senderUserId === actor.userId && message.createdAt <= otherLastSeenAt),
    };
  }

  private async loadConversation(conversationId: string) {
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      include: conversationInclude,
    });
    if (!conversation) throw new NotFoundException("Conversation not found.");
    return conversation;
  }

  async startConversation(authorization: string | undefined, input: StartConversationDto) {
    const actor = await this.customerActor(authorization);
    this.assertCanChat(actor);
    const product = await this.prisma.product.findFirst({
      where: {
        id: input.productId,
        status: "APPROVED",
        seller: { status: "APPROVED" },
        category: { isActive: true, archivedAt: null },
      },
      select: { id: true, sellerId: true, seller: { select: { userId: true } } },
    });
    if (!product) throw new NotFoundException("This product is not available for chat.");
    if (product.seller.userId === actor.userId) throw new BadRequestException("You cannot start a chat with your own store.");

    const existingBlock = await this.prisma.chatBlock.findFirst({
      where: {
        OR: [
          { blockerUserId: actor.userId, blockedUserId: product.seller.userId },
          { blockerUserId: product.seller.userId, blockedUserId: actor.userId },
        ],
      },
      select: { id: true },
    });
    if (existingBlock) throw new ForbiddenException("Messaging is unavailable for this conversation.");

    let orderId: string | null = null;
    if (input.orderId) {
      const order = await this.prisma.order.findFirst({
        where: {
          id: input.orderId,
          userId: actor.userId,
          sellerOrders: { some: { sellerId: product.sellerId, items: { some: { productId: product.id } } } },
        },
        select: { id: true },
      });
      if (!order) throw new NotFoundException("That order is not available for this conversation.");
      orderId = order.id;
    }

    const conversation = await this.prisma.$transaction(async (tx) => {
      await this.guardChatWrite(tx, actor, { requireCanChat: true });
      const row = await tx.conversation.upsert({
        where: {
          buyerUserId_sellerId_productId: {
            buyerUserId: actor.userId,
            sellerId: product.sellerId,
            productId: product.id,
          },
        },
        create: {
          buyerUserId: actor.userId,
          sellerId: product.sellerId,
          productId: product.id,
          orderId,
          participants: {
            create: [
              { userId: actor.userId, role: ChatParticipantRole.BUYER, lastSeenAt: new Date() },
              { userId: product.seller.userId, role: ChatParticipantRole.SELLER, lastSeenAt: new Date() },
            ],
          },
        },
        update: {
          ...(orderId ? { orderId } : {}),
        },
        include: conversationInclude,
      });
      await tx.conversationParticipant.updateMany({
        where: { conversationId: row.id, userId: actor.userId },
        data: { hiddenAt: null, lastSeenAt: new Date() },
      });
      return row;
    });
    await this.touchSeller(actor, conversation.id);
    return this.threadPayload(conversation, actor, conversation.participants.find((item) => item.userId === actor.userId)!, [], false);
  }

  private async touchSeller(actor: ChatActor, conversationId: string) {
    if (actor.role !== UserRole.SELLER) return;
    await this.prisma.conversationParticipant.updateMany({
      where: { conversationId, userId: actor.userId },
      data: { lastSeenAt: new Date() },
    });
  }

  async listConversations(authorization: string | undefined, query: ConversationQueryDto) {
    const actor = await this.actor(authorization);
    await this.prisma.conversationParticipant.updateMany({
      where: { userId: actor.userId },
      data: { lastSeenAt: new Date() },
    });
    const search = query.search?.trim();
    const archivedFilter =
      query.view === "archived" ? { not: null } : query.view === "all" ? undefined : null;
    const rows = await this.prisma.conversationParticipant.findMany({
      where: {
        userId: actor.userId,
        hiddenAt: null,
        ...(archivedFilter !== undefined ? { archivedAt: archivedFilter } : {}),
        ...(search
          ? {
              conversation: {
                OR: [
                  { product: { nameEn: { contains: search, mode: "insensitive" as const } } },
                  { product: { nameBn: { contains: search, mode: "insensitive" as const } } },
                  { seller: { storeName: { contains: search, mode: "insensitive" as const } } },
                  { buyer: { name: { contains: search, mode: "insensitive" as const } } },
                  { lastMessagePreview: { contains: search, mode: "insensitive" as const } },
                ],
              },
            }
          : {}),
      },
      include: { conversation: { include: conversationInclude } },
      orderBy: [{ conversation: { lastMessageAt: { sort: "desc", nulls: "last" } } }, { conversation: { createdAt: "desc" } }],
      take: query.limit,
    });

    return {
      conversations: rows.map((row) => {
        const conversation = row.conversation;
        return {
          id: conversation.id,
          product: this.productView(conversation.product),
          order: this.orderView(conversation.order),
          counterpart: this.counterpartView(conversation, actor),
          lastMessagePreview: conversation.lastMessagePreview,
          lastMessageAt: conversation.lastMessageAt?.toISOString() ?? null,
          unreadCount: row.unreadCount,
          archived: Boolean(row.archivedAt),
          updatedAt: conversation.updatedAt.toISOString(),
        };
      }),
      unreadCount: rows.reduce((sum, row) => sum + row.unreadCount, 0),
    };
  }

  private threadPayload(
    conversation: ConversationRow,
    actor: ChatActor,
    participant: { lastReadAt: Date | null; archivedAt: Date | null },
    messages: MessageRow[],
    hasMore: boolean,
  ) {
    const other =
      actor.role === UserRole.SELLER
        ? conversation.participants.find((item) => item.userId === conversation.buyerUserId)
        : conversation.participants.find((item) => item.userId === conversation.seller.userId);
    return {
      conversation: {
        id: conversation.id,
        product: this.productView(conversation.product),
        order: this.orderView(conversation.order),
        counterpart: this.counterpartView(conversation, actor),
        archived: Boolean(participant.archivedAt),
        lastReadAt: participant.lastReadAt?.toISOString() ?? null,
        otherLastReadAt: other?.lastReadAt?.toISOString() ?? null,
      },
      messages: messages.map((message) => this.serializeMessage(message, actor, other?.lastReadAt, other?.lastSeenAt)),
      hasMore,
    };
  }

  async getConversation(authorization: string | undefined, conversationId: string, query: ThreadQueryDto) {
    const actor = await this.actor(authorization);
    const participant = await this.participantOrThrow(actor, conversationId);
    await this.prisma.conversationParticipant.update({
      where: { id: participant.id },
      data: { lastSeenAt: new Date(), hiddenAt: null },
    });
    if (participant.hiddenAt) {
      participant.hiddenAt = null;
    }
    const before = query.before
      ? await this.prisma.chatMessage.findFirst({
          where: { id: query.before, conversationId },
          select: { createdAt: true },
        })
      : null;
    const messages = await this.prisma.chatMessage.findMany({
      where: {
        conversationId,
        ...(before ? { createdAt: { lt: before.createdAt } } : {}),
      },
      include: messageInclude,
      orderBy: { createdAt: "desc" },
      take: query.limit + 1,
    });
    const hasMore = messages.length > query.limit;
    const page = messages.slice(0, query.limit).reverse();
    const conversation = await this.loadConversation(conversationId);
    return this.threadPayload(conversation, actor, participant, page, hasMore);
  }

  async markRead(authorization: string | undefined, conversationId: string) {
    const actor = await this.actor(authorization);
    const participant = await this.participantOrThrow(actor, conversationId);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await this.guardChatWrite(tx, actor);
      await tx.conversationParticipant.update({
        where: { id: participant.id },
        data: { lastReadAt: now, lastSeenAt: now, unreadCount: 0 },
      });
      await tx.chatNotification.updateMany({
        where: { userId: actor.userId, conversationId, readAt: null },
        data: { readAt: now },
      });
    });
    return { conversationId, readAt: now.toISOString() };
  }

  async sendMessage(authorization: string | undefined, conversationId: string, input: SendMessageDto) {
    const actor = await this.actor(authorization);
    this.assertCanChat(actor);
    const participant = await this.participantOrThrow(actor, conversationId);
    const body = (input.body ?? "").trim();
    const attachmentIds = [...new Set(input.attachmentIds ?? [])];
    if (!body && !attachmentIds.length && !input.productId && !input.orderId) {
      throw new BadRequestException("Write a message or attach a file.");
    }
    if (body.length > 4000) throw new BadRequestException("Messages must be 4,000 characters or fewer.");
    if (attachmentIds.length > MAX_ATTACHMENTS) throw new BadRequestException(`Attach up to ${MAX_ATTACHMENTS} files per message.`);

    const conversation = await this.loadConversation(conversationId);
    const otherUserId =
      actor.role === UserRole.SELLER ? conversation.buyerUserId : conversation.seller.userId;
    if (input.productId && input.productId !== conversation.productId) {
      throw new BadRequestException("Only the product in this conversation can be shared here.");
    }
    if (input.orderId && conversation.orderId !== input.orderId) {
      throw new BadRequestException("That order is not part of this conversation.");
    }
    const blocked = await this.prisma.chatBlock.findFirst({
      where: {
        OR: [
          { blockerUserId: actor.userId, blockedUserId: otherUserId },
          { blockerUserId: otherUserId, blockedUserId: actor.userId },
        ],
      },
      select: { id: true },
    });
    if (blocked) throw new ForbiddenException("Messaging is unavailable in this conversation.");

    const existing = await this.prisma.chatMessage.findFirst({
      where: { conversationId, senderUserId: actor.userId, clientMessageId: input.clientMessageId },
      include: messageInclude,
    });
    if (existing) {
      // Idempotent replay writes nothing, but a session revoked since the
      // upfront check must not keep reading the thread through this route.
      await this.recheckChatWrite(actor);
      const receipt = conversation.participants.find((item) => item.userId !== actor.userId);
      return {
        message: this.serializeMessage(existing, actor, receipt?.lastReadAt, receipt?.lastSeenAt),
        duplicate: true,
      };
    }

    const recent = await this.prisma.chatMessage.count({
      where: { conversationId, senderUserId: actor.userId, createdAt: { gte: new Date(Date.now() - 60_000) } },
    });
    if (recent >= MESSAGE_RATE_LIMIT) {
      throw new HttpException("You are sending messages too quickly. Please wait a moment.", HttpStatus.TOO_MANY_REQUESTS);
    }

    const attachments = attachmentIds.length
      ? await this.prisma.chatAttachment.findMany({
          where: { id: { in: attachmentIds }, uploaderUserId: actor.userId, messageId: null, status: "READY" },
          select: { id: true, kind: true, fileName: true },
        })
      : [];
    if (attachments.length !== attachmentIds.length) {
      throw new BadRequestException("One or more attachments are invalid or already used.");
    }
    if (input.replyToId) {
      const reply = await this.prisma.chatMessage.findFirst({
        where: { id: input.replyToId, conversationId },
        select: { id: true },
      });
      if (!reply) throw new BadRequestException("The message being replied to is not in this conversation.");
    }

    const type = input.productId
      ? ChatMessageType.PRODUCT
      : input.orderId
        ? ChatMessageType.ORDER
        : !body && attachments.some((attachment) => attachment.kind === "VIDEO")
          ? ChatMessageType.VIDEO
          : !body && attachments.some((attachment) => attachment.kind === "IMAGE")
            ? ChatMessageType.IMAGE
            : !body && attachments.length
              ? ChatMessageType.FILE
              : ChatMessageType.TEXT;
    const preview = body
      ? body.slice(0, 140)
      : type === ChatMessageType.IMAGE
        ? "📷 Photo"
        : type === ChatMessageType.VIDEO
          ? "🎬 Video"
          : type === ChatMessageType.PRODUCT
            ? "Product details"
            : type === ChatMessageType.ORDER
              ? "Order details"
              : attachments[0]?.fileName
                ? `📎 ${attachments[0].fileName}`
                : "New message";
    const now = new Date();

    const created = await this.prisma.$transaction(async (tx) => {
      await this.guardChatWrite(tx, actor, { requireCanChat: true });
      const message = await tx.chatMessage.create({
        data: {
          conversationId,
          senderUserId: actor.userId,
          type,
          body: body || null,
          replyToId: input.replyToId ?? null,
          clientMessageId: input.clientMessageId,
          productId: input.productId ?? null,
          orderId: input.orderId ?? null,
        },
        include: messageInclude,
      });
      if (attachments.length) {
        await tx.chatAttachment.updateMany({
          where: { id: { in: attachments.map((attachment) => attachment.id) }, uploaderUserId: actor.userId, messageId: null },
          data: { messageId: message.id },
        });
      }
      await tx.conversation.update({
        where: { id: conversationId },
        data: { lastMessageAt: now, lastMessagePreview: preview },
      });
      await tx.conversationParticipant.update({
        where: { id: participant.id },
        data: { hiddenAt: null, lastSeenAt: now, typingAt: null },
      });
      await tx.conversationParticipant.updateMany({
        where: { conversationId, userId: { not: actor.userId } },
        data: { unreadCount: { increment: 1 }, hiddenAt: null, typingAt: null },
      });
      await tx.chatNotification.upsert({
        where: { userId_messageId: { userId: otherUserId, messageId: message.id } },
        create: { userId: otherUserId, conversationId, messageId: message.id },
        update: {},
      });
      return tx.chatMessage.findUniqueOrThrow({ where: { id: message.id }, include: messageInclude });
    });
    const receipt = conversation.participants.find((item) => item.userId !== actor.userId);
    // Vacation/off-hours auto-reply from the shop (seller-set), once per hour per conversation.
    let autoReply: string | null = null;
    if (actor.role !== UserRole.SELLER) {
      const shop = await this.prisma.sellerProfile.findUnique({
        where: { id: conversation.sellerId },
        select: { chatAutoReply: true, vacationMode: true, vacationEndsAt: true },
      }).catch(() => null);
      const onVacation = shop?.vacationMode && (!shop.vacationEndsAt || shop.vacationEndsAt > new Date());
      if (shop?.chatAutoReply && onVacation) autoReply = shop.chatAutoReply;
    }
    return {
      message: this.serializeMessage(created, actor, receipt?.lastReadAt, receipt?.lastSeenAt),
      duplicate: false,
      safetyWarning: chatSafetyWarning(body),
      autoReply,
    };
  }

  async updateConversation(authorization: string | undefined, conversationId: string, input: UpdateConversationDto) {
    const actor = await this.actor(authorization);
    const participant = await this.participantOrThrow(actor, conversationId);
    const data: Prisma.ConversationParticipantUpdateInput = {};
    if (input.archived !== undefined) data.archivedAt = input.archived ? new Date() : null;
    if (input.hidden !== undefined) {
      data.hiddenAt = input.hidden ? new Date() : null;
      if (input.hidden) data.archivedAt = new Date();
    }
    if (!Object.keys(data).length) throw new BadRequestException("Nothing to update.");
    await this.prisma.$transaction(async (tx) => {
      await this.guardChatWrite(tx, actor);
      await tx.conversationParticipant.update({ where: { id: participant.id }, data });
    });
    return { conversationId, archived: input.archived ?? Boolean(participant.archivedAt), hidden: input.hidden ?? Boolean(participant.hiddenAt) };
  }

  async setTyping(authorization: string | undefined, conversationId: string, typing: boolean) {
    const actor = await this.actor(authorization);
    this.assertCanChat(actor);
    const participant = await this.participantOrThrow(actor, conversationId);
    await this.prisma.$transaction(async (tx) => {
      await this.guardChatWrite(tx, actor, { requireCanChat: true });
      await tx.conversationParticipant.update({
        where: { id: participant.id },
        data: { typingAt: typing ? new Date() : null, lastSeenAt: new Date() },
      });
    });
    return { conversationId, typing };
  }

  async blockConversation(authorization: string | undefined, conversationId: string, input: BlockConversationDto) {
    const actor = await this.actor(authorization);
    const participant = await this.participantOrThrow(actor, conversationId);
    const conversation = await this.loadConversation(conversationId);
    const otherUserId = actor.role === UserRole.SELLER ? conversation.buyerUserId : conversation.seller.userId;
    if (otherUserId === actor.userId) throw new BadRequestException("You cannot block yourself.");
    await this.prisma.$transaction(async (tx) => {
      await this.guardChatWrite(tx, actor);
      await tx.chatBlock.upsert({
        where: { blockerUserId_blockedUserId: { blockerUserId: actor.userId, blockedUserId: otherUserId } },
        create: { blockerUserId: actor.userId, blockedUserId: otherUserId, reason: input.reason?.trim().slice(0, 300) || null },
        update: { reason: input.reason?.trim().slice(0, 300) || null },
      });
      await tx.chatAuditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "CHAT_USER_BLOCKED",
          targetType: "User",
          targetId: otherUserId,
          conversationId,
          metadata: { participantId: participant.id },
        },
      });
    });
    return { conversationId, blocked: true };
  }

  async unblockConversation(authorization: string | undefined, conversationId: string) {
    const actor = await this.actor(authorization);
    await this.participantOrThrow(actor, conversationId);
    const conversation = await this.loadConversation(conversationId);
    const otherUserId = actor.role === UserRole.SELLER ? conversation.buyerUserId : conversation.seller.userId;
    await this.prisma.$transaction(async (tx) => {
      await this.guardChatWrite(tx, actor);
      await tx.chatBlock.deleteMany({ where: { blockerUserId: actor.userId, blockedUserId: otherUserId } });
      await tx.chatAuditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "CHAT_USER_UNBLOCKED",
          targetType: "User",
          targetId: otherUserId,
          conversationId,
        },
      });
    });
    return { conversationId, blocked: false };
  }

  async blockState(authorization: string | undefined, conversationId: string) {
    const actor = await this.actor(authorization);
    await this.participantOrThrow(actor, conversationId);
    const conversation = await this.loadConversation(conversationId);
    const otherUserId = actor.role === UserRole.SELLER ? conversation.buyerUserId : conversation.seller.userId;
    const block = await this.prisma.chatBlock.findUnique({
      where: { blockerUserId_blockedUserId: { blockerUserId: actor.userId, blockedUserId: otherUserId } },
      select: { id: true },
    });
    return { conversationId, blocked: Boolean(block) };
  }

  async reportConversation(authorization: string | undefined, conversationId: string, input: ReportConversationDto) {
    const actor = await this.actor(authorization);
    const participant = await this.participantOrThrow(actor, conversationId);
    const conversation = await this.loadConversation(conversationId);
    const reportedUserId = actor.role === UserRole.SELLER ? conversation.buyerUserId : conversation.seller.userId;
    if (input.messageId) {
      const message = await this.prisma.chatMessage.findFirst({
        where: { id: input.messageId, conversationId },
        select: { id: true },
      });
      if (!message) throw new BadRequestException("The reported message is not in this conversation.");
    }
    const report = await this.prisma.$transaction(async (tx) => {
      await this.guardChatWrite(tx, actor);
      const created = await tx.chatReport.create({
        data: {
          conversationId,
          reporterUserId: actor.userId,
          reportedUserId,
          messageId: input.messageId ?? null,
          reason: input.reason as ChatReportReason,
          details: input.details?.trim().slice(0, 2000) || null,
        },
        select: { id: true, status: true, createdAt: true },
      });
      await tx.chatAuditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "CHAT_REPORT_FILED",
          targetType: "ChatReport",
          targetId: created.id,
          conversationId,
          metadata: { reason: input.reason, participantId: participant.id, messageId: input.messageId ?? null },
        },
      });
      await tx.adminNotification.create({
        data: {
          type: "CHAT_REPORT",
          title: "New chat safety report",
          message: `A ${input.reason.replaceAll("_", " ").toLowerCase()} report needs review.`,
          targetType: "ChatReport",
          targetId: created.id,
          dedupeKey: `chat-report:${created.id}`,
        },
      });
      return created;
    });
    return { report: { ...report, createdAt: report.createdAt.toISOString() } };
  }

  async reactToMessage(authorization: string | undefined, messageId: string, input: ReactMessageDto) {
    const actor = await this.actor(authorization);
    this.assertCanChat(actor);
    const message = await this.prisma.chatMessage.findUnique({
      where: { id: messageId },
      select: { id: true, conversationId: true },
    });
    if (!message) throw new NotFoundException("Message not found.");
    await this.participantOrThrow(actor, message.conversationId);
    await this.prisma.$transaction(async (tx) => {
      await this.guardChatWrite(tx, actor, { requireCanChat: true });
      const existing = await tx.chatMessageReaction.findUnique({
        where: { messageId_userId_emoji: { messageId, userId: actor.userId, emoji: input.emoji } },
      });
      if (existing) {
        await tx.chatMessageReaction.delete({ where: { id: existing.id } });
      } else {
        await tx.chatMessageReaction.create({ data: { messageId, userId: actor.userId, emoji: input.emoji } });
      }
    });
    const reactions = await this.prisma.chatMessageReaction.findMany({
      where: { messageId },
      select: { emoji: true, userId: true },
    });
    return {
      messageId,
      reactions: Object.entries(
        reactions.reduce<Record<string, { count: number; mine: boolean }>>((groups, reaction) => {
          const group = groups[reaction.emoji] ?? { count: 0, mine: false };
          group.count += 1;
          group.mine = group.mine || reaction.userId === actor.userId;
          groups[reaction.emoji] = group;
          return groups;
        }, {}),
      ).map(([emoji, value]) => ({ emoji, ...value })),
    };
  }

  async uploadAttachment(authorization: string | undefined, input: UploadAttachmentDto) {
    const actor = await this.actor(authorization);
    this.assertCanChat(actor);
    const contentType = input.contentType.toLowerCase().split(";")[0].trim();
    const spec = attachmentSpecs[contentType];
    if (!spec) throw new BadRequestException("Use a JPEG, PNG, WebP, AVIF, GIF, MP4, WebM, MOV, PDF, Office, ZIP or text file.");
    if (input.sizeBytes > spec.maxBytes) throw new BadRequestException("That file is too large for chat.");
    const comma = input.dataBase64.indexOf(",");
    const raw = comma >= 0 ? input.dataBase64.slice(comma + 1) : input.dataBase64;
    const buffer = Buffer.from(raw, "base64");
    if (!buffer.length || buffer.length !== input.sizeBytes) throw new BadRequestException("The uploaded file could not be read correctly.");
    if (buffer.length > spec.maxBytes) throw new BadRequestException("That file is too large for chat.");
    if (!spec.signature(buffer)) throw new BadRequestException("The file contents do not match its declared type.");

    const safeName = path
      .basename(input.fileName)
      .replace(/[\u0000-\u001f\u007f]/g, "")
      .replace(/[^\w.\- ()&]/g, "_")
      .slice(0, 140) || `attachment.${spec.extension}`;
    const storageKey = `chat/${actor.userId}/${randomUUID()}.${spec.extension}`;
    // The object write is external to the database transaction, so re-check
    // before it and again inside the transaction that records the
    // attachment; a revoke landing in between removes the orphaned object.
    await this.recheckChatWrite(actor);
    await this.mediaDriver().putObject(storageKey, buffer, contentType, { cacheControl: "private, no-store", visibility: "private" });
    let attachment;
    try {
      attachment = await this.prisma.$transaction(async (tx) => {
        await this.guardChatWrite(tx, actor, { requireCanChat: true });
        return tx.chatAttachment.create({
          data: {
            uploaderUserId: actor.userId,
            storageKey,
            fileName: safeName,
            mimeType: contentType,
            sizeBytes: buffer.length,
            kind: spec.kind,
            status: "READY",
          },
          select: { id: true, fileName: true, mimeType: true, sizeBytes: true, kind: true },
        });
      });
    } catch (error) {
      await this.mediaDriver().deleteObject(storageKey, { visibility: "private" }).catch(() => undefined);
      throw error;
    }
    return {
      attachment: { ...attachment, url: `/api/chat/attachments/${encodeURIComponent(attachment.id)}` },
      validation: "File type and signature validated",
    };
  }

  async attachmentForParticipant(authorization: string | undefined, attachmentId: string) {
    const actor = await this.actor(authorization);
    const attachment = await this.prisma.chatAttachment.findUnique({
      where: { id: attachmentId },
      include: { message: { select: { conversationId: true } } },
    });
    if (!attachment) throw new NotFoundException("Attachment not found.");
    if (attachment.message) {
      await this.participantOrThrow(actor, attachment.message.conversationId);
    } else if (attachment.uploaderUserId !== actor.userId) {
      throw new NotFoundException("Attachment not found.");
    }
    return this.readAttachment(attachment.storageKey, attachment.fileName, attachment.mimeType, attachment.kind);
  }

  private async readAttachment(storageKey: string, fileName: string, mimeType: string, kind: ChatAttachmentKind) {
    // Callers have already done the participant/admin access check; bytes
    // are fetched with server credentials, never via a public URL.
    let buffer: Buffer | null;
    try {
      buffer = await this.mediaDriver().getObject(storageKey, { visibility: "private" });
    } catch {
      buffer = null;
    }
    if (!buffer) throw new NotFoundException("The attachment file is no longer available.");
    return { buffer, fileName, mimeType, kind };
  }

  async unreadSummary(authorization: string | undefined) {
    // Admins and staff have no buyer/seller conversations, but the storefront
    // header still asks for a badge. Returning zero keeps their session intact
    // instead of turning a harmless read into a 401 that clears the cookie.
    const actor = await this.actor(authorization, true);
    const [participants, notifications] = await Promise.all([
      this.prisma.conversationParticipant.aggregate({
        where: { userId: actor.userId, hiddenAt: null },
        _sum: { unreadCount: true },
      }),
      this.prisma.chatNotification.count({ where: { userId: actor.userId, readAt: null } }),
    ]);
    return { unread: participants._sum.unreadCount ?? 0, notifications };
  }

  async latestIncoming(actor: ChatActor) {
    await this.prisma.conversationParticipant.updateMany({
      where: { userId: actor.userId },
      data: { lastSeenAt: new Date() },
    });
    return this.prisma.chatMessage.findFirst({
      where: {
        senderUserId: { not: actor.userId },
        conversation: { participants: { some: { userId: actor.userId, hiddenAt: null } } },
      },
      orderBy: { createdAt: "desc" },
      select: { id: true, conversationId: true, createdAt: true },
    });
  }

  async streamActor(authorization?: string) {
    return this.actor(authorization);
  }

  // -------------------------------------------------------------------------
  // Admin moderation
  // -------------------------------------------------------------------------

  async adminListReports(authorization: string | undefined, query: AdminReportQueryDto) {
    await this.adminActor(authorization);
    const [reports, counts] = await Promise.all([
      this.prisma.chatReport.findMany({
        where: query.status === "ALL" ? {} : { status: query.status as ChatReportStatus },
        orderBy: { createdAt: "desc" },
        take: query.limit,
        include: {
          conversation: {
            include: {
              product: { select: { id: true, nameEn: true, slug: true } },
              seller: { select: { storeName: true, storeSlug: true } },
              buyer: { select: { id: true, name: true } },
            },
          },
          reporter: { select: { id: true, name: true, role: true } },
          reportedUser: { select: { id: true, name: true, role: true, chatBlockedAt: true, isActive: true } },
          resolvedBy: { select: { id: true, name: true } },
          message: { select: { id: true, body: true, type: true, createdAt: true } },
        },
      }),
      this.prisma.chatReport.groupBy({ by: ["status"], _count: { _all: true } }),
    ]);
    return {
      counts: counts.map((group) => ({ status: group.status, count: group._count._all })),
      reports: reports.map((report) => ({
        id: report.id,
        reason: report.reason,
        details: report.details,
        status: report.status,
        actionTaken: report.actionTaken,
        resolutionNotes: report.resolutionNotes,
        createdAt: report.createdAt.toISOString(),
        resolvedAt: report.resolvedAt?.toISOString() ?? null,
        resolvedBy: report.resolvedBy,
        reporter: report.reporter,
        reportedUser: report.reportedUser,
        message: report.message
          ? { ...report.message, createdAt: report.message.createdAt.toISOString() }
          : null,
        conversation: {
          id: report.conversation.id,
          product: report.conversation.product,
          seller: report.conversation.seller,
          buyer: report.conversation.buyer,
        },
      })),
    };
  }

  async adminReportDetail(authorization: string | undefined, reportId: string) {
    const actor = await this.adminActor(authorization);
    const report = await this.prisma.chatReport.findUnique({
      where: { id: reportId },
      include: {
        conversation: {
          include: {
            ...conversationInclude,
            messages: { include: { ...messageInclude, sender: { select: { id: true, name: true, role: true } } }, orderBy: { createdAt: "desc" }, take: 100 },
          },
        },
        reporter: { select: { id: true, name: true, role: true } },
        reportedUser: { select: { id: true, name: true, role: true, chatBlockedAt: true, isActive: true } },
        resolvedBy: { select: { id: true, name: true } },
      },
    });
    if (!report) throw new NotFoundException("Report not found.");
    await this.prisma.chatAuditLog.create({
      data: {
        actorUserId: actor.userId,
        action: "CHAT_REPORT_VIEWED",
        targetType: "ChatReport",
        targetId: report.id,
        conversationId: report.conversationId,
        metadata: { reportedUserId: report.reportedUserId, status: report.status },
      },
    });
    const otherLastRead = report.conversation.participants[0]?.lastReadAt ?? null;
    return {
      report: {
        id: report.id,
        reason: report.reason,
        details: report.details,
        status: report.status,
        actionTaken: report.actionTaken,
        resolutionNotes: report.resolutionNotes,
        createdAt: report.createdAt.toISOString(),
        resolvedAt: report.resolvedAt?.toISOString() ?? null,
        resolvedBy: report.resolvedBy,
        reporter: report.reporter,
        reportedUser: report.reportedUser,
        reportedMessageId: report.messageId,
      },
      conversation: {
        id: report.conversation.id,
        product: this.productView(report.conversation.product),
        order: this.orderView(report.conversation.order),
        provider:
          report.conversation.seller.storeName,
        buyer: report.conversation.buyer,
      },
      messages: report.conversation.messages
        .slice()
        .reverse()
        .map((message) => ({
          id: message.id,
          sender: message.sender,
          type: message.type,
          body: message.deletedAt ? null : message.body,
          createdAt: message.createdAt.toISOString(),
          attachments: message.attachments.map((attachment) => ({
            id: attachment.id,
            fileName: attachment.fileName,
            mimeType: attachment.mimeType,
            sizeBytes: attachment.sizeBytes,
            kind: attachment.kind,
            url: `/api/admin/chat/attachments/${encodeURIComponent(attachment.id)}`,
          })),
          reported: message.id === report.messageId,
        })),
      privacyNotice: "Only this reported conversation is visible. This view is recorded in the chat audit log.",
      otherLastReadAt: otherLastRead?.toISOString() ?? null,
    };
  }

  async adminReviewReport(authorization: string | undefined, reportId: string, input: AdminReviewReportDto) {
    const actor = await this.adminActor(authorization);
    const report = await this.prisma.chatReport.findUnique({
      where: { id: reportId },
      select: { id: true, conversationId: true, reportedUserId: true, status: true },
    });
    if (!report) throw new NotFoundException("Report not found.");
    const notes = input.notes?.trim().slice(0, 2000) || null;
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await this.guardChatWrite(tx, actor);
      await tx.chatReport.update({
        where: { id: reportId },
        data: {
          status: input.status as ChatReportStatus,
          actionTaken: input.action,
          resolutionNotes: notes,
          resolvedByUserId: actor.userId,
          resolvedAt: input.status === "RESOLVED" || input.status === "DISMISSED" ? now : null,
        },
      });
      if (input.action === "BLOCK_CHAT") {
        await tx.user.update({
          where: { id: report.reportedUserId },
          data: { chatBlockedAt: now, chatBlockedReason: notes || `Chat moderation: ${input.status.toLowerCase()}` },
        });
      }
      if (input.action === "SUSPEND") {
        await tx.user.update({ where: { id: report.reportedUserId }, data: { isActive: false } });
        await revokeSessionsLocked(tx, { userId: report.reportedUserId }, now);
      }
      await tx.chatAuditLog.create({
        data: {
          actorUserId: actor.userId,
          action: `CHAT_REPORT_${input.status}`,
          targetType: "ChatReport",
          targetId: reportId,
          conversationId: report.conversationId,
          metadata: { action: input.action, notes, reportedUserId: report.reportedUserId },
        },
      });
      if (input.status === "RESOLVED" || input.status === "DISMISSED") {
        await tx.adminNotification.updateMany({
          where: { targetType: "ChatReport", targetId: reportId, readAt: null },
          data: { readAt: now },
        });
      }
    });
    return { reportId, status: input.status, action: input.action, reviewedAt: now.toISOString() };
  }

  async adminAttachment(authorization: string | undefined, attachmentId: string) {
    await this.adminActor(authorization);
    const attachment = await this.prisma.chatAttachment.findUnique({
      where: { id: attachmentId },
      include: { message: { select: { conversation: { select: { reports: { select: { id: true }, take: 1 } } } } } },
    });
    if (!attachment?.message?.conversation.reports.length) throw new NotFoundException("Attachment not found.");
    return this.readAttachment(attachment.storageKey, attachment.fileName, attachment.mimeType, attachment.kind);
  }

  async adminStats(authorization: string | undefined) {
    await this.adminActor(authorization);
    const [open, underReview, resolved, blocked, reportsToday] = await Promise.all([
      this.prisma.chatReport.count({ where: { status: "OPEN" } }),
      this.prisma.chatReport.count({ where: { status: "UNDER_REVIEW" } }),
      this.prisma.chatReport.count({ where: { status: "RESOLVED" } }),
      this.prisma.user.count({ where: { chatBlockedAt: { not: null } } }),
      this.prisma.chatReport.count({ where: { createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } } }),
    ]);
    return { open, underReview, resolved, blocked, reportsToday };
  }
}
