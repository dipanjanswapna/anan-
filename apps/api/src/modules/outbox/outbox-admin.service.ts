import {
  BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException,
} from "@nestjs/common";
import { OutboxStatus } from "@prisma/client";
import { createHash } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { OutboxDispatchSummary, OutboxDispatcherService } from "./outbox-dispatcher.service";

const OUTBOX_PERMISSION = "OUTBOX_MANAGE";
const OUTBOX_STATUSES: OutboxStatus[] = [
  OutboxStatus.PENDING,
  OutboxStatus.PROCESSING,
  OutboxStatus.PROCESSED,
  OutboxStatus.DEAD_LETTER,
];

@Injectable()
export class OutboxAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly dispatcher: OutboxDispatcherService,
  ) {}

  private async authorize(authorization?: string): Promise<{ userId: string }> {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("An administrator session is required.");
    const tokenHash = createHash("sha256").update(match[1]).digest("hex");
    const session = await this.prisma.customerSession.findFirst({
      where: { tokenHash, revokedAt: null, expiresAt: { gt: new Date() }, user: { isActive: true, role: { in: ["ADMIN", "STAFF"] } } },
      select: { id: true, userId: true, user: { select: { role: true } } },
    });
    if (!session) throw new UnauthorizedException("An active administrator session is required.");
    if (session.user.role !== "ADMIN") {
      const permission = await this.prisma.adminPermission.findUnique({
        where: { userId_permission: { userId: session.userId, permission: OUTBOX_PERMISSION } },
        select: { id: true },
      });
      if (!permission) throw new ForbiddenException("Outbox management permission is required.");
    }
    await this.prisma.customerSession.updateMany({ where: { id: session.id, revokedAt: null }, data: { lastUsedAt: new Date() } });
    return { userId: session.userId };
  }

  async list(authorization: string | undefined, status?: string, pageValue = "1") {
    await this.authorize(authorization);
    if (status && !OUTBOX_STATUSES.includes(status as OutboxStatus)) {
      throw new BadRequestException("Invalid outbox status filter.");
    }
    const page = Number(pageValue);
    if (!Number.isInteger(page) || page < 1 || page > 10_000) throw new BadRequestException("Page must be a positive integer.");
    const limit = 25;
    const where = status ? { status: status as OutboxStatus } : {};
    const [total, events] = await Promise.all([
      this.prisma.outboxEvent.count({ where }),
      this.prisma.outboxEvent.findMany({
        where,
        orderBy: [{ createdAt: "desc" }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true, eventType: true, aggregateType: true, aggregateId: true, dedupeKey: true,
          status: true, attempts: true, availableAt: true, lockedAt: true, lockedBy: true,
          processedAt: true, lastError: true, createdAt: true, updatedAt: true,
        },
      }),
    ]);
    return {
      events: events.map((event) => ({
        ...event,
        availableAt: event.availableAt.toISOString(),
        lockedAt: event.lockedAt?.toISOString() ?? null,
        processedAt: event.processedAt?.toISOString() ?? null,
        createdAt: event.createdAt.toISOString(),
        updatedAt: event.updatedAt.toISOString(),
      })),
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  async stats(authorization?: string) {
    await this.authorize(authorization);
    const now = new Date();
    const [grouped, oldestPending, deadLetters] = await Promise.all([
      this.prisma.outboxEvent.groupBy({ by: ["status"], _count: { _all: true } }),
      this.prisma.outboxEvent.findFirst({
        where: { status: OutboxStatus.PENDING },
        orderBy: { createdAt: "asc" },
        select: { id: true, eventType: true, createdAt: true, attempts: true },
      }),
      this.prisma.outboxEvent.count({ where: { status: OutboxStatus.DEAD_LETTER } }),
    ]);
    const counts = Object.fromEntries(OUTBOX_STATUSES.map((status) => [status, 0])) as Record<string, number>;
    for (const row of grouped) counts[row.status] = row._count._all;
    return {
      counts,
      deadLetterCount: deadLetters,
      oldestPending: oldestPending
        ? {
            id: oldestPending.id,
            eventType: oldestPending.eventType,
            attempts: oldestPending.attempts,
            ageSeconds: Math.max(0, Math.floor((now.getTime() - oldestPending.createdAt.getTime()) / 1000)),
          }
        : null,
      note: "Delivery is at-least-once. A PROCESSED event does not prove an external provider accepted a side effect that has its own retry semantics.",
    };
  }

  async replay(authorization: string | undefined, id: string) {
    const actor = await this.authorize(authorization);
    return this.prisma.$transaction(async (tx) => {
      const event = await tx.outboxEvent.findUnique({ where: { id }, select: { id: true, status: true, eventType: true } });
      if (!event) throw new NotFoundException("Outbox event not found.");
      if (event.status !== OutboxStatus.DEAD_LETTER) {
        throw new ConflictException("Only dead-letter events can be replayed. Pending events are already queued.");
      }
      const replayed = await tx.outboxEvent.updateMany({
        where: { id, status: OutboxStatus.DEAD_LETTER },
        data: {
          status: OutboxStatus.PENDING,
          attempts: 0,
          availableAt: new Date(),
          lockedAt: null,
          lockedBy: null,
          processedAt: null,
          lastError: null,
        },
      });
      if (!replayed.count) throw new ConflictException("This event was already replayed by another operator.");
      await tx.adminAuditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "OUTBOX_EVENT_REPLAYED",
          targetType: "OUTBOX_EVENT",
          targetId: id,
          metadata: { eventType: event.eventType },
        },
      });
      return { id, status: OutboxStatus.PENDING, message: "Event requeued for delivery. Attempts were reset." };
    }, { isolationLevel: "Serializable" });
  }

  async dispatchNow(authorization?: string): Promise<OutboxDispatchSummary> {
    await this.authorize(authorization);
    return this.dispatcher.runOnce();
  }
}
