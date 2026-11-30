import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { OutboxEvent, OutboxStatus, Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { backoffDelayMs, expiredLeaseCutoff, shouldDeadLetter, truncateError } from "../../database/outbox-policy";
import { OutboxHandlerRegistry } from "./outbox-handler.registry";

export interface OutboxDispatchSummary {
  claimed: number;
  processed: number;
  retried: number;
  deadLettered: number;
}

type DispatchOutcome = "processed" | "retried" | "deadLettered";

/**
 * Durable dispatcher for the transactional outbox.
 *
 * Claiming uses `FOR UPDATE SKIP LOCKED`, so any number of stateless API
 * replicas can run this loop without processing the same event twice. A claim
 * writes a lease (`lockedAt` + `lockedBy`); events whose worker disappeared are
 * released back to PENDING once the lease expires. Delivery is at-least-once,
 * therefore every handler must be idempotent.
 */
@Injectable()
export class OutboxDispatcherService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxDispatcherService.name);
  private readonly workerId = `outbox-${process.pid}-${randomUUID().slice(0, 8)}`;
  private readonly enabled: boolean;
  private readonly pollIntervalMs: number;
  private readonly batchSize: number;
  private readonly leaseMs: number;
  private readonly maxAttempts: number;
  private timer?: NodeJS.Timeout;
  private inFlight: Promise<OutboxDispatchSummary> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly registry: OutboxHandlerRegistry,
  ) {
    this.enabled = this.config.get<boolean>("OUTBOX_DISPATCHER_ENABLED", true);
    this.pollIntervalMs = this.config.get<number>("OUTBOX_POLL_INTERVAL_MS", 5_000);
    this.batchSize = this.config.get<number>("OUTBOX_BATCH_SIZE", 25);
    this.leaseMs = this.config.get<number>("OUTBOX_LEASE_MS", 120_000);
    this.maxAttempts = this.config.get<number>("OUTBOX_MAX_ATTEMPTS", 8);
  }

  onModuleInit(): void {
    if (!this.enabled) {
      this.logger.log("Outbox dispatcher is disabled by configuration.");
      return;
    }
    this.timer = setInterval(() => void this.runOnce().catch((error: unknown) => {
      this.logger.error("Outbox dispatch sweep failed.", error instanceof Error ? error.stack : String(error));
    }), this.pollIntervalMs);
    this.timer.unref();
    void this.runOnce().catch((error: unknown) => {
      this.logger.error("Initial outbox dispatch sweep failed.", error instanceof Error ? error.stack : String(error));
    });
    this.logger.log(`Outbox dispatcher started (${this.workerId}, poll ${this.pollIntervalMs}ms, batch ${this.batchSize}, handlers: ${this.registry.registeredEventTypes().join(", ") || "none"}).`);
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    if (this.inFlight) await this.inFlight.catch(() => undefined);
  }

  /** One bounded sweep. Safe to call from the scheduler or an operator action. */
  async runOnce(): Promise<OutboxDispatchSummary> {
    const summary: OutboxDispatchSummary = { claimed: 0, processed: 0, retried: 0, deadLettered: 0 };
    if (this.inFlight) return summary;
    this.inFlight = this.sweep(summary);
    try {
      return await this.inFlight;
    } finally {
      this.inFlight = null;
    }
  }

  private async sweep(summary: OutboxDispatchSummary): Promise<OutboxDispatchSummary> {
    try {
      await this.releaseExpiredLeases();
      const events = await this.claimBatch();
      summary.claimed = events.length;
      for (const event of events) {
        const outcome = await this.dispatch(event);
        if (outcome === "processed") summary.processed += 1;
        else if (outcome === "retried") summary.retried += 1;
        else summary.deadLettered += 1;
      }
      if (events.length) {
        this.logger.log(`Outbox sweep: claimed ${summary.claimed}, processed ${summary.processed}, retried ${summary.retried}, dead-lettered ${summary.deadLettered}.`);
      }
    } catch (error) {
      this.logger.error("Outbox sweep aborted; unclaimed work will be retried on the next poll.", error instanceof Error ? error.stack : String(error));
    }
    return summary;
  }

  /** Returns abandoned leases to PENDING so a crashed worker cannot strand work. */
  private async releaseExpiredLeases(): Promise<number> {
    const now = new Date();
    const { cutoff } = expiredLeaseCutoff(now, this.leaseMs);
    const released = await this.prisma.$executeRaw(Prisma.sql`
      UPDATE "OutboxEvent"
      SET "status" = ${OutboxStatus.PENDING}::"OutboxStatus",
          "lockedAt" = NULL,
          "lockedBy" = NULL,
          "updatedAt" = ${now}
      WHERE "status" = ${OutboxStatus.PROCESSING}::"OutboxStatus"
        AND "lockedAt" IS NOT NULL
        AND "lockedAt" < ${cutoff}
    `);
    if (released) this.logger.warn(`Released ${released} expired outbox lease(s) back to PENDING.`);
    return released;
  }

  private async claimBatch(): Promise<OutboxEvent[]> {
    const now = new Date();
    return this.prisma.$queryRaw<OutboxEvent[]>(Prisma.sql`
      WITH claimed AS (
        SELECT "id"
        FROM "OutboxEvent"
        WHERE "status" = ${OutboxStatus.PENDING}::"OutboxStatus"
          AND "availableAt" <= ${now}
        ORDER BY "availableAt" ASC, "createdAt" ASC
        LIMIT ${this.batchSize}
        FOR UPDATE SKIP LOCKED
      )
      UPDATE "OutboxEvent" AS event
      SET "status" = ${OutboxStatus.PROCESSING}::"OutboxStatus",
          "lockedAt" = ${now},
          "lockedBy" = ${this.workerId},
          "attempts" = event."attempts" + 1,
          "updatedAt" = ${now}
      FROM claimed
      WHERE event."id" = claimed."id"
      RETURNING event.*
    `);
  }

  private async dispatch(event: OutboxEvent): Promise<DispatchOutcome> {
    const handler = this.registry.get(event.eventType);
    if (!handler) {
      return this.fail(event, new Error(`No outbox handler is registered for event type "${event.eventType}".`), true);
    }
    try {
      await handler({
        id: event.id,
        eventType: event.eventType,
        aggregateType: event.aggregateType,
        aggregateId: event.aggregateId,
        dedupeKey: event.dedupeKey,
        attempts: event.attempts,
        payload: event.payload,
      });
      return this.markProcessed(event);
    } catch (error) {
      return this.fail(event, error, false);
    }
  }

  private async markProcessed(event: OutboxEvent): Promise<DispatchOutcome> {
    const result = await this.prisma.outboxEvent.updateMany({
      where: { id: event.id, status: OutboxStatus.PROCESSING, lockedBy: this.workerId },
      data: {
        status: OutboxStatus.PROCESSED,
        processedAt: new Date(),
        lockedAt: null,
        lockedBy: null,
        lastError: null,
      },
    });
    if (result.count !== 1) {
      this.logger.warn(`Outbox event ${event.id} lost its lease before acknowledgement; it will be re-delivered.`);
    }
    return "processed";
  }

  private async fail(event: OutboxEvent, error: unknown, forceDeadLetter: boolean): Promise<DispatchOutcome> {
    const message = truncateError(error);
    const deadLetter = forceDeadLetter || shouldDeadLetter(event.attempts, this.maxAttempts);
    if (deadLetter) {
      await this.prisma.outboxEvent.updateMany({
        where: { id: event.id, status: OutboxStatus.PROCESSING, lockedBy: this.workerId },
        data: {
          status: OutboxStatus.DEAD_LETTER,
          lockedAt: null,
          lockedBy: null,
          lastError: message,
        },
      });
      this.logger.error(`Outbox event ${event.id} (${event.eventType}) moved to DEAD_LETTER after ${event.attempts} attempt(s): ${message}`);
      return "deadLettered";
    }
    const availableAt = new Date(Date.now() + backoffDelayMs(event.attempts));
    await this.prisma.outboxEvent.updateMany({
      where: { id: event.id, status: OutboxStatus.PROCESSING, lockedBy: this.workerId },
      data: {
        status: OutboxStatus.PENDING,
        availableAt,
        lockedAt: null,
        lockedBy: null,
        lastError: message,
      },
    });
    this.logger.warn(`Outbox event ${event.id} (${event.eventType}) failed attempt ${event.attempts}; retrying after ${availableAt.toISOString()}: ${message}`);
    return "retried";
  }
}
