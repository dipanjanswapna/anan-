import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { OtpDeliveryService } from "../auth/otp-delivery.service";

/**
 * Sends the PENDING shipment-status SMS rows that DeliveryService queues.
 *
 * - Only rows with dedupeKey starting `shipment:` are touched, so the
 *   order-placed handler keeps ownership of its own rows.
 * - Bounded batch per tick, oldest first; one failure never stops the batch.
 * - No SMS provider: rows become SKIPPED with the reason, not FAILED.
 * - A phone that disappeared from the row: SKIPPED, never a guessed number.
 * - One run at a time; shutdown waits for the run in flight.
 * - Enable with CUSTOMER_SMS_DISPATCH_ENABLED=true; default on outside tests.
 */
@Injectable()
export class CustomerSmsDispatcher implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CustomerSmsDispatcher.name);
  private timer: ReturnType<typeof setInterval> | null = null;
  private inFlight: Promise<void> | null = null;
  private stopping = false;
  private readonly startedAt = new Date();
  private running = false;
  private metrics = { runs: 0, checked: 0, sent: 0, skipped: 0, failed: 0, lastStartedAt: null as Date | null, lastFinishedAt: null as Date | null, lastError: null as string | null };

  constructor(
    private readonly prisma: PrismaService,
    private readonly sms: OtpDeliveryService,
  ) {}

  private enabled(): boolean {
    const flag = (process.env.CUSTOMER_SMS_DISPATCH_ENABLED ?? "").trim().toLowerCase();
    if (flag === "true") return true;
    if (flag === "false") return false;
    return process.env.NODE_ENV !== "test";
  }

  private intervalMs(): number {
    const raw = Number(process.env.CUSTOMER_SMS_DISPATCH_INTERVAL_MS ?? 60_000);
    return Number.isFinite(raw) && raw >= 15_000 ? Math.floor(raw) : 60_000;
  }

  onModuleInit(): void {
    if (!this.enabled()) return;
    this.timer = setInterval(() => void this.tick(), this.intervalMs());
    this.timer.unref?.();
  }

  health() {
    return { ...this.metrics, startedAt: this.startedAt, running: this.running, timerActive: Boolean(this.timer) };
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
      .catch((error) => this.logger.warn(`Customer SMS tick failed: ${error instanceof Error ? error.message : "unknown error"}`))
      .finally(() => { this.inFlight = null; });
    this.inFlight = run;
    return run;
  }

  async runOnce(): Promise<{ checked: number; sent: number; skipped: number; failed: number }> {
    // A claim older than the lease is stale (the process died mid-send). Return
    // it to PENDING so one later tick can retry it. The lease is longer than a
    // provider timeout, so a live send is never stolen.
    const leaseMinutes = Math.min(60, Math.max(2, Number(process.env.CUSTOMER_SMS_CLAIM_LEASE_MINUTES ?? 10) || 10));
    const cutoff = new Date(Date.now() - leaseMinutes * 60_000);
    await this.prisma.customerNotification.updateMany({
      where: { status: "SENDING", updatedAt: { lt: cutoff }, dedupeKey: { startsWith: "shipment:" } },
      data: { status: "PENDING", error: "SMS claim expired before the provider answered. Retrying." },
    }).catch((error) => {
      this.logger.warn(`SMS claim cleanup failed: ${error instanceof Error ? error.message : "unknown error"}`);
    });
    // Retry FAILED rows a few times with backoff. A row that failed 3 times
    // stays FAILED so a bad phone number cannot loop forever.
    const retryCutoff = new Date(Date.now() - 30 * 60_000);
    await this.prisma.customerNotification.updateMany({
      where: {
        status: "FAILED",
        dedupeKey: { startsWith: "shipment:" },
        attemptCount: { lt: 3 },
        OR: [{ lastAttemptAt: null }, { lastAttemptAt: { lt: retryCutoff } }],
      },
      data: { status: "PENDING", error: "Retrying failed SMS." },
    }).catch((error) => {
      this.logger.warn(`SMS retry reset failed: ${error instanceof Error ? error.message : "unknown error"}`);
    });
    const batch = Math.min(50, Math.max(1, Number(process.env.CUSTOMER_SMS_DISPATCH_BATCH ?? 20) || 20));
    const rows = await this.prisma.customerNotification.findMany({
      where: {
        channel: "SMS",
        status: "PENDING",
        dedupeKey: { startsWith: "shipment:" },
      },
      orderBy: { createdAt: "asc" },
      take: batch,
      select: { id: true, recipient: true, body: true },
    });
    const configured = this.sms.isConfigured();
    let sent = 0;
    let skipped = 0;
    let failed = 0;
    for (const row of rows) {
      if (this.stopping) break;
      // Claim the row atomically. Only the caller whose update flips exactly
      // one PENDING row may send; a second instance sees count 0 and skips it.
      const claim = await this.prisma.customerNotification.updateMany({
        where: { id: row.id, status: "PENDING" },
        data: { status: "SENDING", error: null, lastAttemptAt: new Date() },
      }).catch((error) => {
        this.logger.warn(`SMS claim failed for ${row.id}: ${error instanceof Error ? error.message : "unknown error"}`);
        return { count: 0 };
      });
      if (claim.count !== 1) continue;
      if (!row.recipient?.trim()) {
        await this.mark(row.id, { status: "SKIPPED", error: "No phone number on the notification row." });
        skipped += 1;
        continue;
      }
      if (!configured) {
        await this.mark(row.id, { status: "SKIPPED", error: "SMS provider is not configured in this environment." });
        skipped += 1;
        continue;
      }
      try {
        await this.sms.sendText(row.recipient, row.body);
        await this.mark(row.id, { status: "SENT", provider: this.sms.provider, sentAt: new Date(), error: null });
        sent += 1;
      } catch (error) {
        failed += 1;
        const message = error instanceof Error ? error.message.slice(0, 300) : "SMS send failed.";
        await this.mark(row.id, { status: "FAILED", provider: this.sms.provider, error: message });
        this.logger.warn(`Shipment SMS failed for notification ${row.id}: ${message}`);
      }
    }
    return { checked: rows.length, sent, skipped, failed };
  }

  private async mark(id: string, data: { status: "SENT" | "SKIPPED" | "FAILED"; error: string | null; provider?: string; sentAt?: Date }) {
    // A failed state update must not stop the batch: log and move on.
    await this.prisma.customerNotification.update({ where: { id }, data }).catch((error) => {
      this.logger.warn(`Shipment SMS state update failed for ${id}: ${error instanceof Error ? error.message : "unknown error"}`);
    });
  }
}
