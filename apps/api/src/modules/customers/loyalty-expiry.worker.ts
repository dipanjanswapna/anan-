import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";
import { POINTS_EXPIRY_MONTHS, pointsExpiryCutoff } from "./loyalty-policy";
import { LoyaltyService } from "./loyalty.service";

const EXPIRY_WORKER_LOCK_ID = 727001202612n;
const EXPIRY_BATCH_SIZE = 200;

interface ExpiredEarnRow {
  id: string;
  accountId: string;
  userId: string;
  sellerOrderId: string;
  points: number;
}

/**
 * Daily sweep that expires loyalty points older than the validity window.
 *
 * It is safe with several API replicas: a transaction-scoped advisory lock
 * makes only one replica do the work, and every earn row is expired at most
 * once because a POINT_EXPIRY row with the same seller order is created.
 */
@Injectable()
export class LoyaltyExpiryWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LoyaltyExpiryWorker.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly loyalty: LoyaltyService,
  ) {}

  onModuleInit() {
    const months = this.config.get<number>("LOYALTY_EXPIRY_MONTHS", POINTS_EXPIRY_MONTHS);
    const interval = this.config.get<number>("LOYALTY_EXPIRY_INTERVAL_MS", 21_600_000);
    this.timer = setInterval(() => void this.sweep().catch((error: unknown) => {
      this.logger.error("Loyalty expiry sweep failed; due points will be retried on the next run.", error instanceof Error ? error.stack : String(error));
    }), interval);
    this.timer.unref();
    void this.sweep().catch((error: unknown) => {
      this.logger.error("Initial loyalty expiry sweep failed.", error instanceof Error ? error.stack : String(error));
    });
    this.logger.log(`Loyalty expiry worker started (window: ${months} month(s), interval: ${interval}ms).`);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async sweep(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    const months = this.config.get<number>("LOYALTY_EXPIRY_MONTHS", POINTS_EXPIRY_MONTHS);
    try {
      const processed = await this.prisma.$transaction(async (tx) => {
        const locks = await tx.$queryRaw<Array<{ locked: boolean }>>`
          SELECT pg_try_advisory_xact_lock(${EXPIRY_WORKER_LOCK_ID}) AS locked
        `;
        if (!locks[0]?.locked) return 0;

        const cutoff = pointsExpiryCutoff(new Date(), months);
        const candidates = await tx.$queryRaw<ExpiredEarnRow[]>`
          SELECT l.id, l."accountId", l."userId", l."sellerOrderId", l.points
          FROM "LoyaltyLedger" l
          WHERE l.type = 'ORDER_EARN'
            AND l.points > 0
            AND l."createdAt" <= ${cutoff}
            AND NOT EXISTS (
              SELECT 1 FROM "LoyaltyLedger" e
              WHERE e."sellerOrderId" = l."sellerOrderId" AND e.type = 'POINT_EXPIRY'
            )
          ORDER BY l."createdAt" ASC
          LIMIT ${EXPIRY_BATCH_SIZE}
        `;
        for (const row of candidates) await this.loyalty.expireEarnedPoints(tx, row, months);
        return candidates.length;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 5_000, timeout: 30_000 });

      if (processed) this.logger.log(`Expired loyalty points for ${processed} earned row(s).`);
      return processed;
    } finally {
      this.running = false;
    }
  }
}
