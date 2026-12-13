import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../../database/prisma.service";
import { PaymentsService } from "./payments.service";

/** Distinct from the mobile-money sweep so the two jobs never block each other. */
const ONLINE_EXPIRY_WORKER_LOCK_ID = 71420261211n;

/**
 * Hosted checkout (SSLCommerz) and bKash merchant orders reserve stock when
 * the order is created. If the buyer closes the gateway page, no IPN ever
 * arrives, so without a sweep the stock and the coupon stay reserved forever.
 *
 * Every poll cancels unpaid online orders older than the payment window and
 * puts their stock back. A PAID attempt is never selected, so a slow IPN
 * cannot cancel a paid order. A transaction-scoped advisory lock keeps the job
 * a singleton across API replicas.
 */
@Injectable()
export class OnlineOrderExpiryWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OnlineOrderExpiryWorker.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly payments: PaymentsService,
  ) {}

  onModuleInit() {
    if (this.config.get<string>("ONLINE_ORDER_EXPIRY_ENABLED", "true") === "false") {
      this.logger.log("Online order expiry worker is disabled by configuration.");
      return;
    }
    const interval = Number(this.config.get<string>("ONLINE_ORDER_EXPIRY_POLL_INTERVAL_MS", "300000")) || 300_000;
    this.timer = setInterval(
      () =>
        void this.sweep().catch((error: unknown) => {
          this.logger.error("Online unpaid order sweep failed; the next poll retries.", error instanceof Error ? error.stack : String(error));
        }),
      interval,
    );
    this.timer.unref();
    void this.sweep().catch((error: unknown) => {
      this.logger.error("Initial online unpaid order sweep failed.", error instanceof Error ? error.stack : String(error));
    });
    this.logger.log(`Online unpaid order expiry worker started (poll interval: ${interval}ms).`);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async sweep() {
    if (this.running) return;
    this.running = true;
    try {
      const windowMinutes = Number(this.config.get<string>("ONLINE_PAYMENT_WINDOW_MINUTES", "120")) || 120;
      const locked = await this.prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<Array<{ locked: boolean }>>`
          SELECT pg_try_advisory_xact_lock(${ONLINE_EXPIRY_WORKER_LOCK_ID}) AS locked
        `;
        return Boolean(rows[0]?.locked);
      });
      if (!locked) return;
      const expired = await this.payments.expireAbandonedOnlineOrders(windowMinutes);
      if (expired) this.logger.log(`Expired ${expired} unpaid online order(s).`);
    } catch (error) {
      this.logger.error("Online unpaid order sweep failed; the next poll retries.", error instanceof Error ? error.stack : String(error));
    } finally {
      this.running = false;
    }
  }
}
