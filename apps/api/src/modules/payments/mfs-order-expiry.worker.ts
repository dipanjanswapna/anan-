import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../../database/prisma.service";
import { MfsPaymentsService } from "./mfs/mfs.service";

/** Distinct from the seller-acceptance sweep so the two never block each other. */
const EXPIRY_WORKER_LOCK_ID = 71420261210n;

/**
 * Unpaid mobile money orders hold reserved stock. Without a sweep they would
 * hold it forever, so every poll cancels the ones that passed the payment
 * window and puts the stock back.
 *
 * A transaction-scoped advisory lock keeps the job a singleton across API
 * replicas. Cash on delivery and paid orders are never selected.
 */
@Injectable()
export class MfsOrderExpiryWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MfsOrderExpiryWorker.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly mfs: MfsPaymentsService,
  ) {}

  onModuleInit() {
    const interval = this.config.get<number>("ORDER_EXPIRY_POLL_INTERVAL_MS", 60_000);
    this.timer = setInterval(() => void this.sweep().catch((error: unknown) => {
      this.logger.error("Unpaid mobile money order sweep failed; the next poll retries.", error instanceof Error ? error.stack : String(error));
    }), interval);
    this.timer.unref();
    void this.sweep().catch((error: unknown) => {
      this.logger.error("Initial unpaid mobile money order sweep failed.", error instanceof Error ? error.stack : String(error));
    });
    this.logger.log(`Unpaid mobile money order expiry worker started (poll interval: ${interval}ms).`);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async sweep() {
    if (this.running) return;
    this.running = true;
    try {
      const windowMinutes = this.config.get<number>("MFS_PAYMENT_WINDOW_MINUTES", 60);
      const locked = await this.prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<Array<{ locked: boolean }>>`
          SELECT pg_try_advisory_xact_lock(${EXPIRY_WORKER_LOCK_ID}) AS locked
        `;
        return Boolean(rows[0]?.locked);
      });
      if (!locked) return;
      const expired = await this.mfs.expireUnpaidOrders(windowMinutes);
      if (expired) this.logger.log(`Expired ${expired} unpaid mobile money order(s).`);
    } catch (error) {
      this.logger.error("Unpaid mobile money order sweep failed; the next poll retries.", error instanceof Error ? error.stack : String(error));
    } finally {
      this.running = false;
    }
  }
}
