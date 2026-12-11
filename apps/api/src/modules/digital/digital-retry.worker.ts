import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { DigitalFulfillmentService } from "./digital-fulfillment.service";
import { maxProviderAttempts } from "./digital-provider";

/**
 * Retries provider orders that failed for a transient reason. The interval is
 * deliberately conservative: supplier APIs are usually rate limited and a
 * retry must never compete with an Admin action. Retryable failures stop
 * automatically after DIGITAL_PROVIDER_MAX_ATTEMPTS and move to review.
 */
@Injectable()
export class DigitalRetryWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DigitalRetryWorker.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly fulfillment: DigitalFulfillmentService,
  ) {}

  onModuleInit() {
    if (process.env.DIGITAL_RETRY_ENABLED === "false") return;
    const configured = Number(process.env.DIGITAL_RETRY_INTERVAL_MS ?? 60000) || 60000;
    const interval = Math.min(Math.max(configured, 5000), 15 * 60 * 1000);
    this.timer = setInterval(() => void this.tick().catch((error: unknown) => {
      this.logger.error(`Digital retry sweep failed; the next poll retries: ${error instanceof Error ? error.message : "unknown error"}`);
    }), interval);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      // Recovery comes first: an abandoned claim is a stuck paid order, and it
      // must be settled before the normal retry scan looks at the queue.
      const recovery = await this.fulfillment.recoverExpiredClaims().catch((error: unknown) => {
        this.logger.error(`Delivery claim recovery failed: ${error instanceof Error ? error.message : "unknown error"}`);
        return { recovered: [], reviewed: [] };
      });
      if (recovery.recovered.length || recovery.reviewed.length) {
        this.logger.warn(
          `Recovered ${recovery.recovered.length} abandoned delivery claim(s); ${recovery.reviewed.length} provider claim(s) need review.`,
        );
      }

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
