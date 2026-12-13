import { Injectable, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";
import { upsertByDedupeKey } from "./dedupe-upsert";
import { OUTBOX_EVENT_TYPES, OutboxEventEnvelope, OutboxHandlerRegistry } from "./outbox-handler.registry";

interface PaymentConfirmedPayload {
  orderId: string;
  attemptId: string;
  tranId: string;
  amountPaisa: string;
  currency: string;
}

function readPaymentConfirmedPayload(payload: Prisma.JsonValue): PaymentConfirmedPayload {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    throw new Error("PAYMENT_CONFIRMED payload must be a JSON object.");
  }
  const record = payload as Record<string, Prisma.JsonValue>;
  const orderId = record.orderId;
  const attemptId = record.attemptId;
  const tranId = record.tranId;
  const amountPaisa = record.amountPaisa;
  const currency = record.currency ?? "BDT";
  if (typeof orderId !== "string" || !orderId.trim()) throw new Error("PAYMENT_CONFIRMED payload is missing orderId.");
  if (typeof attemptId !== "string" || !attemptId.trim()) throw new Error("PAYMENT_CONFIRMED payload is missing attemptId.");
  if (typeof tranId !== "string" || !tranId.trim()) throw new Error("PAYMENT_CONFIRMED payload is missing tranId.");
  if (typeof amountPaisa !== "string" || !/^\d+$/.test(amountPaisa)) {
    throw new Error("PAYMENT_CONFIRMED payload has an invalid amountPaisa.");
  }
  if (typeof currency !== "string" || currency.trim() !== "BDT") {
    throw new Error("PAYMENT_CONFIRMED payload has an unsupported currency.");
  }
  return { orderId, attemptId, tranId, amountPaisa, currency };
}

function formatBdt(amountPaisa: string): string {
  const paisa = BigInt(amountPaisa);
  const whole = paisa / 100n;
  const fraction = (paisa % 100n).toString().padStart(2, "0");
  return `৳${whole.toLocaleString("en-US")}.${fraction}`;
}

/**
 * Operations handler for a confirmed online payment (IPN validation or an
 * Admin review approval). It writes an AdminNotification with a stable dedupe
 * key, so an at-least-once redelivery cannot duplicate the alert and a second
 * IPN for the same order is a no-op. No money moves here: the order was
 * already marked PAID inside the payment transaction.
 */
@Injectable()
export class PaymentConfirmedOutboxHandler {
  private readonly logger = new Logger(PaymentConfirmedOutboxHandler.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: OutboxHandlerRegistry,
  ) {
    // Registered in the constructor so the dispatcher can never claim the
    // event before the handler exists and dead-letter it.
    this.registry.register(OUTBOX_EVENT_TYPES.PAYMENT_CONFIRMED, (event) => this.handle(event));
  }

  async handle(event: OutboxEventEnvelope): Promise<void> {
    const payload = readPaymentConfirmedPayload(event.payload);
    if (payload.orderId !== event.aggregateId) {
      throw new Error(`PAYMENT_CONFIRMED aggregate ${event.aggregateId} does not match payload order ${payload.orderId}.`);
    }
    const dedupeKey = `payment-confirmed:${payload.orderId}`;
    await upsertByDedupeKey(() =>
      this.prisma.adminNotification.upsert({
        where: { dedupeKey },
        create: {
          type: "PAYMENT_CONFIRMED",
          title: "Online payment confirmed",
          message: `Order ${payload.orderId} was paid online for ${formatBdt(payload.amountPaisa)} (transaction ${payload.tranId}).`,
          targetType: "ORDER",
          targetId: payload.orderId,
          dedupeKey,
        },
        update: {},
      }),
    );
    this.logger.debug(`Recorded payment notification for order ${payload.orderId} (outbox event ${event.id}).`);
  }
}
