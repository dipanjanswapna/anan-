import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { RecoveryHandlerRegistry } from "./recovery-handler.registry";
import { RecoveryService } from "./recovery.service";

export interface RecoveryProcessorSummary {
  claimed: number;
  completed: number;
  failed: number;
  released: number;
}

/**
 * Claims due PENDING recovery jobs and runs the owning feature's safe
 * verification handler. It never sends money or retries a payment; handlers
 * must be read-only checks or idempotent verifications.
 *
 * - Only operations with a registered handler are selected.
 * - A job is claimed atomically, so two API replicas cannot run the same job.
 * - An expired lease goes back to PENDING for another worker.
 * - One failing job never stops the batch.
 * - Enable with RECOVERY_PROCESSOR_ENABLED=true; default on outside tests.
 */
@Injectable()
export class RecoveryProcessor implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RecoveryProcessor.name);
  private readonly workerId = `recovery-${process.pid}-${randomUUID().slice(0, 8)}`;
  private timer: ReturnType<typeof setInterval> | null = null;
  private inFlight: Promise<void> | null = null;
  private stopping = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly recovery: RecoveryService,
    private readonly registry: RecoveryHandlerRegistry,
  ) {}

  private enabled(): boolean {
    const flag = (process.env.RECOVERY_PROCESSOR_ENABLED ?? "").trim().toLowerCase();
    if (flag === "true") return true;
    if (flag === "false") return false;
    return process.env.NODE_ENV !== "test";
  }

  private intervalMs(): number {
    const raw = Number(process.env.RECOVERY_PROCESSOR_INTERVAL_MS ?? 60_000);
    return Number.isFinite(raw) && raw >= 15_000 ? Math.floor(raw) : 60_000;
  }

  private batchSize(): number {
    const raw = Number(process.env.RECOVERY_PROCESSOR_BATCH ?? 10);
    return Number.isFinite(raw) && raw >= 1 ? Math.min(50, Math.floor(raw)) : 10;
  }

  private leaseMs(): number {
    const raw = Number(process.env.RECOVERY_PROCESSOR_LEASE_MS ?? 120_000);
    return Number.isFinite(raw) && raw >= 30_000 ? Math.floor(raw) : 120_000;
  }

  onModuleInit(): void {
    if (!this.enabled()) return;
    this.timer = setInterval(() => void this.tick(), this.intervalMs());
    this.timer.unref?.();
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
      .catch((error) => this.logger.warn(`Recovery processor tick failed: ${error instanceof Error ? error.message : "unknown error"}`))
      .finally(() => { this.inFlight = null; });
    this.inFlight = run;
    return run;
  }

  async runOnce(): Promise<RecoveryProcessorSummary> {
    const summary: RecoveryProcessorSummary = { claimed: 0, completed: 0, failed: 0, released: 0 };
    const operations = this.registry.registeredOperations();
    if (!operations.length) return summary;

    const now = new Date();
    try {
      const released = await this.prisma.recoveryJob.updateMany({
        where: { status: "PROCESSING", leaseExpiresAt: { lt: now } },
        data: { status: "PENDING", lockedBy: null, leaseExpiresAt: null, lastError: "Recovery claim expired before the worker finished." },
      });
      summary.released = released.count;
    } catch (error) {
      this.logger.warn(`Recovery lease cleanup failed: ${error instanceof Error ? error.message : "unknown error"}`);
    }

    let candidates: { id: string }[] = [];
    try {
      candidates = await this.prisma.recoveryJob.findMany({
        where: { status: "PENDING", availableAt: { lte: now }, operation: { in: operations } },
        orderBy: { availableAt: "asc" },
        take: this.batchSize(),
        select: { id: true },
      });
    } catch (error) {
      this.logger.warn(`Recovery candidate query failed: ${error instanceof Error ? error.message : "unknown error"}`);
      return summary;
    }

    for (const candidate of candidates) {
      if (this.stopping) break;
      const job = await this.recovery.claim(candidate.id, this.workerId, this.leaseMs()).catch((error) => {
        this.logger.warn(`Recovery claim failed for ${candidate.id}: ${error instanceof Error ? error.message : "unknown error"}`);
        return null;
      });
      if (!job) continue;
      summary.claimed += 1;
      const handler = this.registry.get(job.operation);
      if (!handler) {
        summary.failed += 1;
        await this.recovery.fail(job.id, this.workerId, new Error(`No recovery handler is registered for ${job.operation}.`)).catch((error) => {
          this.logger.warn(`Recovery fail update failed for ${job.id}: ${error instanceof Error ? error.message : "unknown error"}`);
        });
        continue;
      }
      try {
        const result = await handler(job);
        await this.recovery.complete(job.id, this.workerId, result?.note);
        summary.completed += 1;
      } catch (error) {
        summary.failed += 1;
        await this.recovery.fail(job.id, this.workerId, error).catch((failError) => {
          this.logger.warn(`Recovery fail update failed for ${job.id}: ${failError instanceof Error ? failError.message : "unknown error"}`);
        });
      }
    }
    if (summary.claimed) {
      this.logger.log(`Recovery processor: claimed ${summary.claimed}, completed ${summary.completed}, failed ${summary.failed}, released ${summary.released}.`);
    }
    return summary;
  }
}