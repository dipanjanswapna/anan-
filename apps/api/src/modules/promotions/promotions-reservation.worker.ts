import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { PromotionsService } from "./promotions.service";

/**
 * A digital checkout reserves a coupon before the manual payment is verified.
 * If the customer never pays, that reservation would otherwise hold capacity
 * forever. Paid orders are untouched: only PENDING_PAYMENT digital orders are
 * released after PROMOTION_RESERVATION_TTL_HOURS (default 24).
 */
@Injectable()
export class PromotionsReservationWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PromotionsReservationWorker.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly promotions: PromotionsService,
  ) {}

  onModuleInit() {
    if (process.env.PROMOTION_RESERVATION_WORKER === "false") return;
    const interval = Math.min(Math.max(Number(process.env.PROMOTION_RESERVATION_INTERVAL_MS ?? 600000) || 600000, 60000), 60 * 60 * 1000);
    this.timer = setInterval(() => void this.tick().catch((error: unknown) => {
      this.logger.error(`Promotion reservation sweep failed; the next poll retries: ${error instanceof Error ? error.message : "unknown error"}`);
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
      const ttlHours = Math.max(Number(process.env.PROMOTION_RESERVATION_TTL_HOURS ?? 24) || 24, 1);
      const cutoff = new Date(Date.now() - ttlHours * 60 * 60 * 1000);
      const stale = await this.prisma.promoRedemption.findMany({
        where: { status: "RESERVED", channel: "DIGITAL", reservedAt: { lt: cutoff } },
        select: { orderKey: true },
        distinct: ["orderKey"],
        take: 50,
      });
      for (const row of stale) {
        const orderId = row.orderKey.startsWith("DIGITAL:") ? row.orderKey.slice("DIGITAL:".length) : null;
        if (!orderId) continue;
        const order = await this.prisma.digitalOrder.findUnique({ where: { id: orderId }, select: { status: true } });
        if (!order || order.status !== "PENDING_PAYMENT") continue;
        await this.prisma
          .$transaction((tx) => this.promotions.release(tx, row.orderKey, { reason: "PAYMENT_NOT_RECEIVED" }))
          .catch((error: unknown) => {
            this.logger.warn(`Could not release reservation ${row.orderKey}: ${error instanceof Error ? error.message : "unknown error"}`);
          });
      }
    } finally {
      this.running = false;
    }
  }
}
