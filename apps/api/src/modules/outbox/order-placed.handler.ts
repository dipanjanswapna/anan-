import { Injectable, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";
import { upsertByDedupeKey } from "./dedupe-upsert";
import { OUTBOX_EVENT_TYPES, OutboxEventEnvelope, OutboxHandlerRegistry } from "./outbox-handler.registry";
import { CustomerNotificationHandler } from "./customer-notification.handler";

interface OrderPlacedPayload {
  orderId: string;
  totalPaisa: string;
  sellerOrderCount: number;
  itemCount: number;
}

function readOrderPlacedPayload(payload: Prisma.JsonValue): OrderPlacedPayload {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    throw new Error("ORDER_PLACED payload must be a JSON object.");
  }
  const record = payload as Record<string, Prisma.JsonValue>;
  const orderId = record.orderId;
  const totalPaisa = record.totalPaisa;
  const sellerOrderCount = record.sellerOrderCount;
  const itemCount = record.itemCount;
  if (typeof orderId !== "string" || !orderId.trim()) throw new Error("ORDER_PLACED payload is missing orderId.");
  if (typeof totalPaisa !== "string" || !/^\d+$/.test(totalPaisa)) throw new Error("ORDER_PLACED payload has an invalid totalPaisa.");
  if (typeof sellerOrderCount !== "number" || !Number.isInteger(sellerOrderCount) || sellerOrderCount < 1) {
    throw new Error("ORDER_PLACED payload has an invalid sellerOrderCount.");
  }
  if (typeof itemCount !== "number" || !Number.isInteger(itemCount) || itemCount < 1) {
    throw new Error("ORDER_PLACED payload has an invalid itemCount.");
  }
  return { orderId, totalPaisa, sellerOrderCount, itemCount };
}

function formatBdt(amountPaisa: string): string {
  const paisa = BigInt(amountPaisa);
  const whole = paisa / 100n;
  const fraction = (paisa % 100n).toString().padStart(2, "0");
  return `৳${whole.toLocaleString("en-US")}.${fraction}`;
}

/**
 * Operations handler for a newly placed order. It writes an AdminNotification
 * with a stable dedupe key, so an at-least-once redelivery cannot duplicate the
 * alert. No customer-visible side effect happens here.
 */
@Injectable()
export class OrderPlacedOutboxHandler {
  private readonly logger = new Logger(OrderPlacedOutboxHandler.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: OutboxHandlerRegistry,
    private readonly customerNotification: CustomerNotificationHandler,
  ) {
    // Registered in the constructor: every provider is constructed before any
    // onModuleInit lifecycle hook runs, so the dispatcher can never claim an
    // ORDER_PLACED event before its handler exists and dead-letter it.
    this.registry.register(OUTBOX_EVENT_TYPES.ORDER_PLACED, (event) => this.handle(event));
  }

  async handle(event: OutboxEventEnvelope): Promise<void> {
    const payload = readOrderPlacedPayload(event.payload);
    if (payload.orderId !== event.aggregateId) {
      throw new Error(`ORDER_PLACED aggregate ${event.aggregateId} does not match payload order ${payload.orderId}.`);
    }
    const dedupeKey = `order-placed:${payload.orderId}`;
    await upsertByDedupeKey(() =>
      this.prisma.adminNotification.upsert({
        where: { dedupeKey },
        create: {
          type: "ORDER_PLACED",
          title: "New order received",
          message: `Order ${payload.orderId} was placed for ${formatBdt(payload.totalPaisa)} across ${payload.sellerOrderCount} seller order(s) and ${payload.itemCount} item(s).`,
          targetType: "ORDER",
          targetId: payload.orderId,
          dedupeKey,
        },
        update: {},
      }),
    );
    this.logger.debug(`Recorded operations notification for order ${payload.orderId} (outbox event ${event.id}).`);
    // Customer SMS/email in the same delivery: per-channel dedupe keys make
    // a redelivery safe, and unconfigured providers record SKIPPED rows
    // instead of failing the order.
    await this.customerNotification.notifyOrderPlaced(payload.orderId, payload.totalPaisa, payload.itemCount);
  }
}
