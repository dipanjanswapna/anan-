import { Injectable } from "@nestjs/common";
import { Prisma, OutboxEvent } from "@prisma/client";
import { PrismaService } from "./prisma.service";

export interface EnqueueOutboxEvent {
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  dedupeKey: string;
  payload: Prisma.InputJsonValue;
  availableAt?: Date;
}

@Injectable()
export class OutboxService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Persist an event in the caller's transaction when supplied. Domain writes
   * and their outbox event can therefore commit or roll back together.
   * A database upsert on the unique dedupe key makes concurrent retries safe.
   */
  async enqueue(
    input: EnqueueOutboxEvent,
    transaction?: Prisma.TransactionClient,
  ): Promise<OutboxEvent> {
    for (const [name, value] of Object.entries({
      eventType: input.eventType,
      aggregateType: input.aggregateType,
      aggregateId: input.aggregateId,
      dedupeKey: input.dedupeKey,
    })) {
      if (!value.trim()) throw new Error(`Outbox ${name} must not be empty.`);
    }

    const client = transaction ?? this.prisma;
    return client.outboxEvent.upsert({
      where: { dedupeKey: input.dedupeKey },
      create: {
        eventType: input.eventType,
        aggregateType: input.aggregateType,
        aggregateId: input.aggregateId,
        dedupeKey: input.dedupeKey,
        payload: input.payload,
        availableAt: input.availableAt,
      },
      update: {},
    });
  }
}
