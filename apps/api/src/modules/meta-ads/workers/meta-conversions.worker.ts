import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../../../database/prisma.service";
import { MetaConversionsService } from "../meta-conversions.service";

/**
 * Background sender for queued Meta Conversions API events. Polls every
 * minute, takes a transaction-scoped advisory lock so several API replicas
 * never send the same event twice, and stops at once when the worker is off.
 */
@Injectable()
export class MetaConversionsWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MetaConversionsWorker.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly conversions: MetaConversionsService,
  ) {}

  onModuleInit() {
    const enabled = String(process.env.META_CONVERSIONS_WORKER ?? "true").toLowerCase();
    if (enabled === "false" || enabled === "0") {
      this.logger.log("Meta Conversions worker is disabled by META_CONVERSIONS_WORKER.");
      return;
    }
    const intervalMs = this.config.get<number>("META_CONVERSIONS_POLL_INTERVAL_MS", 60_000);
    this.timer = setInterval(() => void this.sweep().catch((error: unknown) => {
      this.logger.error("Meta conversion sweep failed; the next poll retries.", error instanceof Error ? error.stack : String(error));
    }), intervalMs);
    this.timer.unref();
    void this.sweep().catch((error: unknown) => {
      this.logger.error("Initial Meta conversion sweep failed.", error instanceof Error ? error.stack : String(error));
    });
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async sweep() {
    if (this.running) return;
    this.running = true;
    try {
      const locked = await this.prisma.$transaction(async () => {
        await this.prisma.$executeRaw`SELECT pg_advisory_xact_lock(7142026121214)`;
        return this.conversions.processPending(25);
      });
      if (locked.sent > 0 || locked.failed > 0) {
        this.logger.log(`Meta conversions: sent ${locked.sent}, failed ${locked.failed}.`);
      }
    } finally {
      this.running = false;
    }
  }
}
