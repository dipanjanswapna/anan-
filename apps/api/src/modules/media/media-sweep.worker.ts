import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../../database/prisma.service";
import { WorkerRunner } from "../../database/background-worker";
import { MediaSweepService } from "./media-sweep.service";

/**
 * Media orphan sweep worker.
 *
 * Runs one cleanup pass per interval when `MEDIA_SWEEP_ENABLED=true`; off by
 * default so a deployment never deletes storage until an operator turns it on.
 * The pass is a dry run unless `MEDIA_SWEEP_APPLY=true`, so the first runs only
 * report what they would remove.
 *
 * Safe with several API replicas: a transaction-scoped advisory lock makes one
 * replica do the work, and the sweep itself only removes unreferenced objects
 * older than `MEDIA_SWEEP_GRACE_HOURS` (default 24). Runs at most once per
 * interval and waits for an in-flight pass on shutdown.
 */
@Injectable()
export class MediaSweepWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MediaSweepWorker.name);
  private readonly runner = new WorkerRunner(MediaSweepWorker.name, this.logger);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly sweep: MediaSweepService,
  ) {}

  private enabled(): boolean {
    return String(this.config.get<string>("MEDIA_SWEEP_ENABLED") ?? "false").toLowerCase() === "true";
  }

  private apply(): boolean {
    return String(this.config.get<string>("MEDIA_SWEEP_APPLY") ?? "false").toLowerCase() === "true";
  }

  private intervalMs(): number {
    const hours = Number(this.config.get<string>("MEDIA_SWEEP_INTERVAL_HOURS") ?? "24");
    const safe = Number.isFinite(hours) && hours > 0 ? hours : 24;
    return Math.max(1, Math.min(168, safe)) * 60 * 60 * 1000;
  }

  onModuleInit() {
    if (!this.enabled()) return;
    // First pass one interval after boot: a rolling deploy cannot start a
    // sweep before the instance is serving.
    this.runner.start(() => this.run(), this.intervalMs());
    this.logger.log(`Media orphan sweep enabled (apply=${this.apply()}).`);
  }

  /** Let a running pass finish so no delete is cut in half. */
  async onModuleDestroy() {
    await this.runner.stop();
  }

  /** One pass. Exposed for tests and for an operator-run script. */
  async run(): Promise<void> {
    if (!this.enabled()) return;
    await this.runner.execute(async () => {
      const locked = await this.prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<Array<{ locked: boolean }>>`
          SELECT pg_try_advisory_xact_lock(831_710) AS locked
        `;
        return Boolean(rows[0]?.locked);
      });
      if (!locked) return;
      const result = await this.sweep.sweep({ apply: this.apply() });
      this.logger.log(
        `Media sweep: scanned ${result.scanned}, orphans ${result.orphans}, deleted ${result.deleted}, failed ${result.failed}` +
          (result.dryRun ? " (dry run)" : ""),
      );
    });
  }
}
