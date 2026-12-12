import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { buildConversionEvent, metaAppConfig, metaErrorMessage, metaSendConversionEvents } from "./meta-client";

/**
 * Sends queued server conversion events to Meta (Conversions API).
 *
 * One row per storefront event. Purchase rows are queued when a seller
 * order is delivered; the event id is also sent to the browser pixel, so
 * Meta deduplicates instead of counting the purchase twice. Retries use
 * exponential backoff up to a small cap, then stop and leave the row FAILED
 * for an Admin to inspect. A Meta outage never blocks checkout or delivery.
 */
@Injectable()
export class MetaConversionsService {
  private readonly logger = new Logger(MetaConversionsService.name);
  private static readonly MAX_ATTEMPTS = 8;

  constructor(private readonly prisma: PrismaService) {}

  /** Queue a Purchase event. Safe to call twice: eventId is unique. */
  async queuePurchase(input: {
    sellerOrderId: string;
    orderId: string;
    amountPaisa: bigint;
    currency: string;
    productIds: string[];
    tx?: unknown;
  }): Promise<void> {
    const eventId = `purchase-${input.sellerOrderId}`;
    const client = (input.tx as PrismaService | undefined) ?? this.prisma;
    await client.metaConversionEvent.upsert({
      where: { eventId },
      create: {
        eventId,
        eventName: "Purchase",
        orderId: input.orderId,
        sellerOrderId: input.sellerOrderId,
        status: "PENDING",
        payload: { amountPaisa: input.amountPaisa.toString(), currency: input.currency, productIds: input.productIds } as never,
      },
      update: {},
    });
  }

  async processPending(limit = 25): Promise<{ sent: number; failed: number; skipped: number }> {
    const cfg = metaAppConfig();
    const token = cfg.companyAccessToken;
    if (!token || !cfg.pixelId) {
      return { sent: 0, failed: 0, skipped: limit };
    }
    const now = new Date();
    const rows = await this.prisma.metaConversionEvent.findMany({
      where: {
        status: "PENDING",
        OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
      },
      orderBy: { createdAt: "asc" },
      take: limit,
    });
    let sent = 0;
    let failed = 0;
    for (const row of rows) {
      try {
        const payload = (row.payload ?? {}) as { amountPaisa?: string; currency?: string; productIds?: string[] };
        const amount = payload.amountPaisa ? Number(BigInt(payload.amountPaisa)) / 100 : 0;
        const event = buildConversionEvent({
          eventName: row.eventName,
          eventTime: Math.floor(row.createdAt.getTime() / 1000),
          eventId: row.eventId,
          actionSource: "website",
          customData: {
            ...(amount > 0 ? { currency: payload.currency || "BDT", value: amount } : {}),
            ...(payload.productIds?.length ? { content_ids: payload.productIds, content_type: "product" } : {}),
            ...(row.orderId ? { order_id: row.orderId } : {}),
          },
        });
        await metaSendConversionEvents(token, cfg.pixelId, [event]);
        await this.prisma.metaConversionEvent.update({
          where: { id: row.id },
          data: { status: "SENT", sentAt: new Date(), attempts: { increment: 1 }, lastError: null },
        });
        sent += 1;
      } catch (error) {
        const attempts = row.attempts + 1;
        const message = metaErrorMessage(error, token);
        const exhausted = attempts >= MetaConversionsService.MAX_ATTEMPTS;
        const backoffMs = Math.min(60 * 60 * 1000, 60 * 1000 * 2 ** attempts);
        await this.prisma.metaConversionEvent.update({
          where: { id: row.id },
          data: {
            status: exhausted ? "FAILED" : "PENDING",
            attempts,
            lastError: message.slice(0, 500),
            nextRetryAt: exhausted ? null : new Date(Date.now() + backoffMs),
          },
        });
        failed += 1;
        this.logger.warn(`Meta conversion ${row.eventId} failed (attempt ${attempts}): ${message}`);
      }
    }
    return { sent, failed, skipped: rows.length === 0 ? limit : 0 };
  }
}
