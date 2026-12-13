import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { DigitalFulfillmentService } from "./digital-fulfillment.service";
import { maxProviderAttempts } from "./digital-provider";

/**
 * Settles paid orders that no request will settle on its own.
 *
 * Every tick does three things, in this order:
 *   1. reclaim abandoned delivery claims (a worker crash while an item was
 *      PROCESSING) — a paid order stuck there has no other way forward;
 *   2. re-process orders whose items have been QUEUED for minutes (a crash
 *      between "payment recorded" and the first fulfilment call);
 *   3. retry provider items that failed transiently, up to the attempt budget.
 *
 * `DIGITAL_RETRY_ENABLED=false` stops step 3 only. Steps 1 and 2 are safety
 * recovery, not retries of a supplier rejection, so disabling them would leave
 * paid orders stuck — the exact failure this worker exists to prevent.
 */
@Injectable()
export class DigitalRetryWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DigitalRetryWorker.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  /** An item QUEUED longer than this is treated as stalled, not in flight. */
  private readonly stalledAfterMs = Number(process.env.DIGITAL_STALLED_QUEUE_MS ?? 5 * 60 * 1000);

  constructor(
    private readonly prisma: PrismaService,
    private readonly fulfillment: DigitalFulfillmentService,
  ) {}

  onModuleInit() {
    if (process.env.DIGITAL_RETRY_ENABLED === "disabled") return;
    const configured = Number(process.env.DIGITAL_RETRY_INTERVAL_MS ?? 60000) || 60000;
    const interval = Math.min(Math.max(configured, 5000), 15 * 60 * 1000);
    this.timer = setInterval(() => void this.tick().catch((error: unknown) => {
      this.logger.error(`Digital fulfilment sweep failed; the next poll retries: ${error instanceof Error ? error.message : "unknown error"}`);
    }), interval);
    this.timer.unref();
    // Run once at start so a restart settles the claims the crash left behind.
    void this.tick().catch(() => undefined);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async tick() {
    if (this.running) return;
    this.running = true;
    // No process-wide lock is taken. Every item is claimed with one atomic
    // UPDATE and one claim token, so an extra replica that scans the same queue
    // only loses the race and calls no supplier. A session advisory lock would
    // be unsafe here: Prisma may release it on a different pooled connection
    // than the one that took it, leaving the lock held for the life of the pool.
    try {
      const recovery = await this.fulfillment.recoverExpiredClaims().catch((error: unknown) => {
        this.logger.error(`Delivery claim recovery failed: ${error instanceof Error ? error.message : "unknown error"}`);
        return { recovered: [], reviewed: [], failed: [] };
      });
      if (recovery.recovered.length || recovery.reviewed.length || recovery.failed.length) {
        this.logger.warn(
          `Recovered ${recovery.recovered.length} abandoned delivery claim(s); ${recovery.reviewed.length} provider claim(s) need review; ${recovery.failed.length} could not be recovered and will be retried next tick.`,
        );
      }

      const stalled = await this.fulfillment.processStalledQueuedOrders(this.stalledAfterMs).catch((error: unknown) => {
        this.logger.error(`Stalled queue sweep failed: ${error instanceof Error ? error.message : "unknown error"}`);
        return [];
      });
      if (stalled.length) this.logger.warn(`Re-processed ${stalled.length} order(s) whose fulfilment was stuck in QUEUED.`);

      if (process.env.DIGITAL_RETRY_ENABLED === "false") return;

      const failed = await this.prisma.digitalOrderItem.findMany({
        where: {
          fulfillmentStatus: "FAILED",
          attempts: { lt: maxProviderAttempts() },
          product: { deliveryMode: "PROVIDER_API" },
          order: { status: { in: ["PAID", "QUEUED", "PROCESSING", "FAILED", "PARTIALLY_DELIVERED"] } },
        },
        select: { orderId: true },
        distinct: ["orderId"],
        take: 10,
      });
      for (const row of failed) {
        const reset = await this.prisma.digitalOrderItem.updateMany({
          where: { orderId: row.orderId, fulfillmentStatus: "FAILED", attempts: { lt: maxProviderAttempts() } },
          data: { fulfillmentStatus: "QUEUED" },
        });
        if (!reset.count) continue;
        await this.fulfillment.processOrder(row.orderId, { userId: null, role: "SYSTEM" }).catch((error: unknown) => {
          this.logger.warn(`Automatic retry failed for order ${row.orderId}: ${error instanceof Error ? error.message : "unknown error"}`);
        });
      }
    } finally {
      this.running = false;
    }
  }
}
