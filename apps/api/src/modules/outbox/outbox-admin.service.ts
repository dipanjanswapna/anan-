import { AdminAccessService } from "../auth/admin-access.service";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import {
  BadRequestException, ConflictException, ForbiddenException, Injectable, Optional, NotFoundException, UnauthorizedException,
} from "@nestjs/common";
import { OutboxStatus } from "@prisma/client";
import { createHash } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { OutboxDispatchSummary, OutboxDispatcherService } from "./outbox-dispatcher.service";
import { lockAdminSessionForWrite, recheckAdminSessionForWrite } from "../customers/customer-session";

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
    @Optional() private readonly access?: AdminAccessService,
  ) {}

  private adminAccess(): AdminAccessService {
    return this.access ?? new AdminAccessService(this.prisma);
  }

  private async authorize(authorization?: string): Promise<{ userId: string; sessionId: string }> {
    const actor = await this.adminAccess().require(authorization, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
    return { userId: actor.id, sessionId: actor.sessionId };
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
      // Mirror the upfront PLATFORM_MANAGE check inside the writing
      // transaction: a revoked session must not requeue the event.
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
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
    const actor = await this.authorize(authorization);
    // The sweep's side effects are external sends (email/SMS handlers), so
    // they cannot share a database transaction: re-check the session
    // immediately before triggering it. The dispatcher's own timer sweep
    // is a cron exception with no user session.
    await recheckAdminSessionForWrite(this.prisma, actor.sessionId, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
    return this.dispatcher.runOnce();
  }
}
