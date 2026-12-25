import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaService } from "../../../database/prisma.service";
import { DeliveryService } from "../delivery.service";

/**
 * Scheduled Pathao tracking sync for open shipments.
 *
 * - One run at a time; shutdown waits for the run in flight.
 * - Bounded batch (default 25, max 100), oldest update first.
 * - One failure is logged and skipped; the batch goes on.
 * - Each parcel uses the same account that booked it (seller or central).
 * - Updates land through applyStatusUpdate, so no backward move and no
 *   duplicate notification.
 * - Enable with PATHAO_TRACKING_ENABLED=true; default on outside tests.
 */
@Injectable()
export class PathaoTrackingWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PathaoTrackingWorker.name);
  private timer: ReturnType<typeof setInterval> | null = null;
  private inFlight: Promise<void> | null = null;
  private stopping = false;
  private readonly startedAt = new Date();
  private metrics = { runs: 0, checked: 0, updated: 0, failed: 0, lastStartedAt: null as Date | null, lastFinishedAt: null as Date | null, lastError: null as string | null };

  constructor(
    private readonly prisma: PrismaService,
    private readonly delivery: DeliveryService,
  ) {}

  private enabled(): boolean {
    const flag = (process.env.PATHAO_TRACKING_ENABLED ?? "").trim().toLowerCase();
    if (flag === "true") return true;
    if (flag === "false") return false;
    return process.env.NODE_ENV !== "test";
  }

  private intervalMs(): number {
    const raw = Number(process.env.PATHAO_TRACKING_INTERVAL_MS ?? 20 * 60 * 1000);
    return Number.isFinite(raw) && raw >= 60_000 ? Math.floor(raw) : 20 * 60 * 1000;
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
    const run: Promise<void> = this.runOnce()
      .then(() => undefined)
      .catch((error) => this.logger.warn(`Pathao tracking tick failed: ${error instanceof Error ? error.message : "unknown error"}`))
      .finally(() => { this.inFlight = null; });
    this.inFlight = run;
    return run;
  }

  async runOnce(): Promise<{ checked: number; updated: number; failed: number }> {
    this.metrics.runs += 1;
    this.metrics.lastStartedAt = new Date();
    const batch = Math.min(100, Math.max(1, Number(process.env.PATHAO_TRACKING_BATCH ?? 25) || 25));
    const rows = await this.prisma.courierShipment.findMany({
      where: {
        provider: "PATHAO",
        status: { notIn: ["DELIVERED", "RETURNED"] },
        cancelledAt: null,
        OR: [{ consignmentId: { not: null } }, { trackingNumber: { not: "" } }],
      },
      orderBy: { updatedAt: "asc" },
      take: batch,
      select: { id: true },
    });
    let checked = 0;
    let updated = 0;
    let failed = 0;
    for (const shipment of rows) {
      if (this.stopping) break;
      checked += 1;
      try {
        const result = await this.delivery.refreshPathaoForWorker(shipment.id);
        if (result.applied) updated += 1;
      } catch (error) {
        failed += 1;
        this.logger.warn(`Pathao tracking failed for shipment ${shipment.id}: ${error instanceof Error ? error.message.slice(0, 200) : "unknown error"}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
    this.metrics.checked += checked;
    this.metrics.updated += updated;
    this.metrics.failed += failed;
    this.metrics.lastFinishedAt = new Date();
    this.metrics.lastError = null;
    return { checked, updated, failed };
  }
}
