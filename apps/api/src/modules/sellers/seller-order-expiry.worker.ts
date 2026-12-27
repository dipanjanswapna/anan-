import { ConflictException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";
import { WorkerRunner } from "../../database/background-worker";
import { restoreOrderItemStock } from "../../database/stock-restore";
import { aggregateParentOrderStatus } from "../../common/parent-order-status";
import { isPaidExpiryBlocked, paidExpiryDedupeKey } from "./seller-order-expiry-rules";

const EXPIRY_WORKER_LOCK_ID = 71420261129n;
const EXPIRY_BATCH_SIZE = 100;

@Injectable()
export class SellerOrderExpiryWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SellerOrderExpiryWorker.name);
  private readonly runner = new WorkerRunner(SellerOrderExpiryWorker.name, this.logger);
  private running = false;

  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {}

  onModuleInit() {
    const interval = this.config.get<number>("ORDER_EXPIRY_POLL_INTERVAL_MS", 60_000);
    this.runner.start(() => this.sweep(), interval, { runNow: true });
    this.logger.log(`Seller order expiry worker started (poll interval: ${interval}ms).`);
  }

  /** Waits for a running sweep so a shutdown cannot cut a part-done expiry. */
  onModuleDestroy() {
    return this.runner.stop();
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
      include: { items: true, seller: { select: { storeName: true } }, order: { select: { id: true, paymentStatus: true } } },
    });
    const now = new Date();
    if (!item || item.status !== "PENDING_ACCEPTANCE" || !item.acceptanceDeadlineAt || item.acceptanceDeadlineAt > now) return;

    // A paid order must not be cancelled and restocked without a refund.
    // Leave it pending for manual review instead of moving money silently.
    if (isPaidExpiryBlocked(item.order.paymentStatus)) {
      await tx.adminNotification.create({
        data: {
          type: "SELLER_ORDER_ACCEPTANCE_TIMEOUT_PAID",
          title: "Paid seller order needs manual review",
          message: `Seller order ${item.id} for ${item.seller.storeName} passed its 24-hour acceptance deadline, but it is already paid. It was not auto-cancelled.`,
          targetType: "SELLER_ORDER",
          targetId: item.id,
          dedupeKey: paidExpiryDedupeKey(item.id),
        },
      });
      return;
    }

    for (const line of item.items) {
      await restoreOrderItemStock(tx, line);
    }
    const claimedSellerOrder = await tx.sellerOrder.updateMany({
      where: { id: item.id, status: "PENDING_ACCEPTANCE" },
      data: { status: "CANCELLED" },
    });
    if (claimedSellerOrder.count !== 1) throw new ConflictException("Seller order state changed while expiring.");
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
      await tx.order.update({
        where: { id: item.order.id },
        data: { status: aggregateParentOrderStatus(siblings.map((row) => row.status)) as any },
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
