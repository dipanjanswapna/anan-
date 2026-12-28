import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { DeliveryService } from "./delivery.service";

/**
 * Automatic delivery booking sweep.
 *
 * - Queues parcels that are accepted + parcel-ready but not booked yet
 *   (seller MANUAL mode and unpaid prepaid orders are respected inside
 *   queueAutoBooking), then processes the retry queue with backoff.
 * - One run at a time; bounded batch; one failure never stops the batch.
 * - Enable/disable with AUTO_BOOKING_ENABLED; default on outside tests.
 */
@Injectable()
export class AutoBookingWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AutoBookingWorker.name);
  private timer: ReturnType<typeof setInterval> | null = null;
  private inFlight: Promise<void> | null = null;
  private stopping = false;
  private readonly startedAt = new Date();
  private metrics = { runs: 0, queued: 0, booked: 0, failed: 0, lastRunAt: null as Date | null, lastError: null as string | null };

  constructor(
    private readonly prisma: PrismaService,
    private readonly delivery: DeliveryService,
  ) {}

  private enabled(): boolean {
    const flag = (process.env.AUTO_BOOKING_ENABLED ?? "").trim().toLowerCase();
    if (flag === "true") return true;
    if (flag === "false") return false;
    return process.env.NODE_ENV !== "test";
  }

  private intervalMs(): number {
    const raw = Number(process.env.AUTO_BOOKING_INTERVAL_MS ?? 2 * 60 * 1000);
    return Number.isFinite(raw) && raw >= 30_000 ? Math.floor(raw) : 2 * 60 * 1000;
  }

  onModuleInit(): void {
    if (!this.enabled()) return;
    this.timer = setInterval(() => void this.tick(), this.intervalMs());
    this.timer.unref?.();
  }

  health() {
    return { ...this.metrics, startedAt: this.startedAt, timerActive: Boolean(this.timer), stopping: this.stopping };
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.inFlight) await this.inFlight.catch(() => undefined);
  }

  tick(): Promise<void> {
    if (this.stopping) return Promise.resolve();
    if (this.inFlight) return this.inFlight;
    const run = this.runOnce()
      .then(() => undefined)
      .catch((error) => this.logger.warn(`Auto-booking tick failed: ${error instanceof Error ? error.message.slice(0, 200) : "unknown error"}`))
      .finally(() => { this.inFlight = null; });
    this.inFlight = run;
    return run;
  }

  async runOnce(): Promise<{ queued: number; booked: number; failed: number }> {
    this.metrics.runs += 1;
    this.metrics.lastRunAt = new Date();
    let queued = 0;
    // Accepted + packed parcels with no live booking enter the queue.
    const candidates = await this.prisma.sellerOrder.findMany({
      where: {
        status: { in: ["ACCEPTED", "PROCESSING"] },
        parcelReadyAt: { not: null },
        OR: [{ shipment: null }, { shipment: { trackingNumber: "" } }, { shipment: { cancelledAt: { not: null } } }],
      },
      orderBy: { parcelReadyAt: "asc" }, take: 25, select: { id: true },
    }).catch(() => []);
    for (const candidate of candidates) {
      if (this.stopping) break;
      try {
        const result = await this.delivery.queueAutoBooking(candidate.id, "worker-sweep");
        if (result.queued || ("booked" in result && result.booked)) queued += 1;
      } catch (error) {
        this.logger.warn(`Auto-booking queue failed for ${candidate.id}: ${error instanceof Error ? error.message.slice(0, 160) : "unknown"}`);
      }
    }
    const processed = await this.delivery.processAutoBookingQueue(25);
    this.metrics.queued += queued;
    this.metrics.booked += processed.booked;
    this.metrics.failed += processed.failed;
    this.metrics.lastError = null;
    return { queued, booked: processed.booked, failed: processed.failed };
  }
}
