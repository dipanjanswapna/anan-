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
   * The unique dedupe key makes retried requests safe.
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
    const existing = await client.outboxEvent.findUnique({
      where: { dedupeKey: input.dedupeKey },
    });
    if (existing) return existing;

    try {
      return await client.outboxEvent.create({
        data: {
          eventType: input.eventType,
          aggregateType: input.aggregateType,
          aggregateId: input.aggregateId,
          dedupeKey: input.dedupeKey,
          payload: input.payload,
          availableAt: input.availableAt,
        },
      });
    } catch (error) {
      // A concurrent retry may win the unique-key race. Read its committed row.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const duplicate = await client.outboxEvent.findUnique({
          where: { dedupeKey: input.dedupeKey },
        });
        if (duplicate) return duplicate;
      }
      throw error;
    }
  }
}
