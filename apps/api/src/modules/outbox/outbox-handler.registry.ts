import { Injectable, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";

export const OUTBOX_EVENT_TYPES = {
  ORDER_PLACED: "ORDER_PLACED",
  PAYMENT_CONFIRMED: "PAYMENT_CONFIRMED",
} as const;

export type OutboxEventType = (typeof OUTBOX_EVENT_TYPES)[keyof typeof OUTBOX_EVENT_TYPES];

export interface OutboxEventEnvelope {
  id: string;
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  dedupeKey: string;
  /** Attempt count including the current delivery attempt. */
  attempts: number;
  payload: Prisma.JsonValue;
}

/**
 * A handler performs the side effect for one event type. It must be idempotent:
 * the outbox guarantees at-least-once delivery, so the same event can be
 * retried after a crash or a lease expiry.
 */
export type OutboxHandler = (event: OutboxEventEnvelope) => Promise<void>;

@Injectable()
export class OutboxHandlerRegistry {
  private readonly logger = new Logger(OutboxHandlerRegistry.name);
  private readonly handlers = new Map<string, OutboxHandler>();

  register(eventType: string, handler: OutboxHandler): void {
    if (!eventType.trim()) throw new Error("Outbox handler event type must not be empty.");
    if (this.handlers.has(eventType)) throw new Error(`An outbox handler is already registered for "${eventType}".`);
    this.handlers.set(eventType, handler);
  }

  get(eventType: string): OutboxHandler | undefined {
    return this.handlers.get(eventType);
  }

  registeredEventTypes(): string[] {
    return [...this.handlers.keys()].sort();
  }

  has(eventType: string): boolean {
    return this.handlers.has(eventType);
  }

  warnMissingHandlers(eventTypes: string[]): void {
    const missing = eventTypes.filter((eventType) => !this.handlers.has(eventType));
    if (missing.length) {
      this.logger.warn(`Outbox events without a registered handler will be dead-lettered: ${missing.join(", ")}`);
    }
  }
}
