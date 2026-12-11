import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";
import { restoreOrderItemStock } from "../../database/stock-restore";

const EXPIRY_WORKER_LOCK_ID = 71420261129n;
const EXPIRY_BATCH_SIZE = 100;

@Injectable()
export class SellerOrderExpiryWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SellerOrderExpiryWorker.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {}

  onModuleInit() {
    const interval = this.config.get<number>("ORDER_EXPIRY_POLL_INTERVAL_MS", 60_000);
    this.timer = setInterval(() => void this.sweep().catch((error: unknown) => {
      this.logger.error("Seller order expiry sweep failed; due work will be retried on the next poll.", error instanceof Error ? error.stack : String(error));
    }), interval);
    this.timer.unref();
    void this.sweep().catch((error: unknown) => {
      this.logger.error("Initial seller order expiry sweep failed.", error instanceof Error ? error.stack : String(error));
    });
    this.logger.log(`Seller order expiry worker started (poll interval: ${interval}ms).`);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async sweep() {
    if (this.running) return;
    this.running = true;
    try {
      const processed = await this.prisma.$transaction(async (tx) => {
        // A transaction-scoped advisory lock makes this singleton job safe when
        // several stateless API replicas run the same scheduler.
        const locks = await tx.$queryRaw<Array<{ locked: boolean }>>`
          SELECT pg_try_advisory_xact_lock(${EXPIRY_WORKER_LOCK_ID}) AS locked
        `;
        if (!locks[0]?.locked) return 0;

        const due = await tx.sellerOrder.findMany({
          where: { status: "PENDING_ACCEPTANCE", acceptanceDeadlineAt: { lte: new Date() } },
          select: { id: true },
          orderBy: { acceptanceDeadlineAt: "asc" },
          take: EXPIRY_BATCH_SIZE,
        });
        for (const candidate of due) await this.expireOne(tx, candidate.id);
        return due.length;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 5_000, timeout: 30_000 });

      if (processed) this.logger.log(`Processed ${processed} overdue seller-order candidate(s).`);
    } catch (error) {
      this.logger.error("Seller order expiry sweep failed; due work will be retried on the next poll.", error instanceof Error ? error.stack : String(error));
    } finally {
      this.running = false;
    }
  }

  private async expireOne(tx: Prisma.TransactionClient, sellerOrderId: string): Promise<void> {
    const item = await tx.sellerOrder.findUnique({
      where: { id: sellerOrderId },
      include: { items: true, seller: { select: { storeName: true } }, order: { select: { id: true } } },
    });
    const now = new Date();
    if (!item || item.status !== "PENDING_ACCEPTANCE" || !item.acceptanceDeadlineAt || item.acceptanceDeadlineAt > now) return;

    for (const line of item.items) {
      await restoreOrderItemStock(tx, line);
    }
    await tx.sellerOrder.update({ where: { id: item.id }, data: { status: "CANCELLED" } });
    await tx.orderEvent.create({
      data: {
        orderId: item.order.id,
        actorRole: "SYSTEM",
        eventType: "SELLER_ORDER_ACCEPTANCE_TIMEOUT",
        note: "The 24-hour seller acceptance deadline elapsed; reserved stock was restored automatically.",
        metadata: { sellerOrderId: item.id, sellerStoreName: item.seller.storeName },
      },
    });

    const siblings = await tx.sellerOrder.findMany({
      where: { orderId: item.order.id },
      select: { status: true },
    });
    if (siblings.every((row) => row.status !== "PENDING_ACCEPTANCE")) {
      const hasAcceptedWork = siblings.some((row) => ["ACCEPTED", "PROCESSING", "SHIPPED", "DELIVERED"].includes(row.status));
      await tx.order.update({
        where: { id: item.order.id },
        data: { status: hasAcceptedWork ? "PROCESSING" : "CANCELLED" },
      });
    }

    await tx.adminNotification.create({
      data: {
        type: "SELLER_ORDER_ACCEPTANCE_TIMEOUT",
        title: "Seller order automatically cancelled",
        message: `Seller order ${item.id} for ${item.seller.storeName} passed its 24-hour acceptance deadline. Stock was restored.`,
        targetType: "SELLER_ORDER",
        targetId: item.id,
        dedupeKey: `seller-order-expiry:${item.id}`,
      },
    });
  }
}
