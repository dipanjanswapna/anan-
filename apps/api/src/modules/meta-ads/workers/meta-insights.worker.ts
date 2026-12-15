import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../../../database/prisma.service";
import { WorkerRunner } from "../../../database/background-worker";
import { MetaAdsService } from "../meta-ads.service";

/**
 * Hourly Meta Insights sync. Instead of a seller/admin pressing "Sync
 * insights" by hand, this worker pulls fresh numbers from Meta about once an
 * hour for every pushed campaign, enforces the per-campaign spend cap
 * (auto-pause), refreshes token expiry from Meta and sends one alert per
 * token that ends within 7 days (or already expired).
 *
 * A transaction-scoped advisory lock stops two API replicas sweeping at the
 * same time. Disabled with META_INSIGHTS_WORKER=false.
 */
@Injectable()
export class MetaInsightsWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MetaInsightsWorker.name);
  private readonly runner = new WorkerRunner(MetaInsightsWorker.name, this.logger);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly metaAds: MetaAdsService,
  ) {}

  onModuleInit() {
    const enabled = String(process.env.META_INSIGHTS_WORKER ?? "true").toLowerCase();
    if (enabled === "false" || enabled === "0") {
      this.logger.log("Meta Insights worker is disabled by META_INSIGHTS_WORKER.");
      return;
    }
    const intervalMs = this.config.get<number>("META_INSIGHTS_POLL_INTERVAL_MS", 3_600_000);
    this.runner.start(() => this.sweep(), intervalMs, { runNow: true });
  }

  /** Waits for a running sync so a shutdown cannot cut an insights write. */
  onModuleDestroy() {
    return this.runner.stop();
  }

  private async sweep() {
    if (this.running) return;
    this.running = true;
    try {
      const result = await this.prisma.$transaction(async () => {
        await this.prisma.$executeRaw`SELECT pg_advisory_xact_lock(7142026121215)`;
        return this.metaAds.autoSyncInsights({ staleMinutes: 55, limit: 50 });
      });
      if (result.synced > 0 || result.failed > 0 || result.tokenAlerts > 0) {
        this.logger.log(`Meta insights auto-sync: synced ${result.synced}, failed ${result.failed}, token alerts ${result.tokenAlerts}.`);
      }
    } finally {
      this.running = false;
    }
  }
}
