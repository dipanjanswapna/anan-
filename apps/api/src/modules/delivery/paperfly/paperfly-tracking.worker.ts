import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaService } from "../../../database/prisma.service";
import { CourierClient } from "../courier-client";
import { DeliveryService } from "../delivery.service";
import { SellerCouriersService } from "../seller-couriers.service";

/**
 * Scheduled Paperfly tracking sync for open shipments.
 *
 * - Runs on an interval (default 15 minutes) and handles a small batch per tick.
 * - One run at a time; shutdown waits for the run in flight (no cut in half).
 * - Only PAPERFLY shipments that are not delivered, returned or cancelled are
 *   polled, oldest update first.
 * - A failure on one shipment is logged and skipped; it never stops the batch.
 * - Paperfly's document has no rate-limit figure, so the tick is deliberately
 *   slow: one request at a time with a gap between shipments. Ask Paperfly for
 *   the real limit before lowering the interval.
 * - The update lands through the same `applyStatusUpdate` path as webhooks:
 *   no backward status move, timeline event, COD record untouched.
 *
 * Enable with `PAPERFLY_TRACKING_ENABLED=true`; disable with `false`. Default is
 * on outside tests.
 */
@Injectable()
export class PaperflyTrackingWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PaperflyTrackingWorker.name);
  private timer: ReturnType<typeof setInterval> | null = null;
  private inFlight: Promise<void> | null = null;
  private stopping = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly client: CourierClient,
    private readonly delivery: DeliveryService,
    private readonly sellerCouriers: SellerCouriersService,
  ) {}

  private enabled(): boolean {
    const flag = (process.env.PAPERFLY_TRACKING_ENABLED ?? "").trim().toLowerCase();
    if (flag === "true") return true;
    if (flag === "false") return false;
    return process.env.NODE_ENV !== "test";
  }

  private intervalMs(): number {
    const raw = Number(process.env.PAPERFLY_TRACKING_INTERVAL_MS ?? 15 * 60 * 1000);
    return Number.isFinite(raw) && raw >= 60_000 ? Math.floor(raw) : 15 * 60 * 1000;
  }

  onModuleInit(): void {
    if (!this.enabled()) return;
    const ms = this.intervalMs();
    this.timer = setInterval(() => void this.tick(), ms);
    this.timer.unref?.();
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.inFlight) await this.inFlight.catch(() => undefined);
  }

  /** One tick; public so an operator/test can run it directly. */
  tick(): Promise<void> {
    if (this.stopping) return Promise.resolve();
    if (this.inFlight) return this.inFlight;
    const run: Promise<void> = this.runOnce()
      .then(() => undefined)
      .catch((error) => this.logger.warn(`Paperfly tracking tick failed: ${error instanceof Error ? error.message : "unknown error"}`))
      .finally(() => {
        this.inFlight = null;
      });
    this.inFlight = run;
    return run;
  }

  async runOnce(): Promise<{ checked: number; updated: number; failed: number }> {
    const batch = Math.min(100, Math.max(1, Number(process.env.PAPERFLY_TRACKING_BATCH ?? 25) || 25));
    const rows = await this.prisma.courierShipment.findMany({
      where: {
        provider: "PAPERFLY",
        status: { notIn: ["DELIVERED", "RETURNED"] },
        cancelledAt: null,
        OR: [{ consignmentId: { not: null } }, { trackingNumber: { not: "" } }, { merchantOrderId: { not: null } }],
      },
      orderBy: { updatedAt: "asc" },
      take: batch,
      select: { id: true, consignmentId: true, trackingNumber: true, merchantOrderId: true, sellerCourierAccountId: true, provider: true },
    });
    let checked = 0;
    let updated = 0;
    let failed = 0;
    for (const shipment of rows) {
      if (this.stopping) break;
      checked += 1;
      try {
        const overrides = await this.sellerCouriers.shipmentCredentials(shipment);
        const status = await this.client.fetchStatus(
          "PAPERFLY",
          shipment.consignmentId ?? shipment.trackingNumber,
          shipment.merchantOrderId ?? undefined,
          overrides,
        );
        if (status.mapping !== "UNKNOWN" || status.providerStatus) {
          await this.delivery.applyStatusUpdate(shipment.id, status, "COURIER_STATUS_REFRESHED");
          updated += 1;
        }
      } catch (error) {
        failed += 1;
        this.logger.warn(
          `Paperfly tracking failed for shipment ${shipment.id}: ${error instanceof Error ? error.message.slice(0, 200) : "unknown error"}`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    return { checked, updated, failed };
  }
}
