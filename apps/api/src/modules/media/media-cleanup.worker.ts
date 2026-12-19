import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../../database/prisma.service";
import { MediaSweepService } from "./media-sweep.service";

/**
 * Processes MediaCleanupJob queue: retries failed R2 deletions.
 * Off by default; enable with MEDIA_CLEANUP_ENABLED=true.
 */
@Injectable()
export class MediaCleanupWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MediaCleanupWorker.name);
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly sweep: MediaSweepService,
  ) {}

  onModuleInit() {
    const enabled = this.config.get<string>("MEDIA_CLEANUP_ENABLED") === "true";
    if (!enabled) return;
    const intervalMs = Number(this.config.get<string>("MEDIA_CLEANUP_INTERVAL_MS")) || 60_000;
    this.timer = setInterval(() => this.tick().catch((e) => this.logger.warn(e)), intervalMs);
    this.logger.log("Media cleanup worker started.");
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const jobs = await this.prisma.mediaCleanupJob.findMany({
        where: { status: { in: ["PENDING", "FAILED"] }, attempts: { lt: 5 } },
        orderBy: { createdAt: "asc" },
        take: 20,
      });
      for (const job of jobs) {
        await this.prisma.mediaCleanupJob.update({
          where: { id: job.id },
          data: { status: "PROCESSING", attempts: { increment: 1 } },
        });
        try {
          await this.sweep.deleteObject(job.storageKey);
          await this.prisma.mediaCleanupJob.update({
            where: { id: job.id },
            data: { status: "DONE", lastError: null },
          });
        } catch (error) {
          await this.prisma.mediaCleanupJob.update({
            where: { id: job.id },
            data: {
              status: "FAILED",
              lastError: error instanceof Error ? error.message.slice(0, 500) : "unknown",
            },
          });
        }
      }
    } finally {
      this.running = false;
    }
  }
}