import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { CmsService } from "./cms.service";

const POLL_INTERVAL_MS = 60_000;

@Injectable()
export class CmsScheduleWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CmsScheduleWorker.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(private readonly cms: CmsService) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.sweep(), POLL_INTERVAL_MS);
    this.timer.unref();
    void this.sweep();
    this.logger.log(`CMS schedule worker started (poll interval: ${POLL_INTERVAL_MS}ms).`);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async sweep() {
    if (this.running) return;
    this.running = true;
    try {
      await this.cms.flushSchedules();
    } catch (error) {
      this.logger.error("CMS schedule sweep failed; scheduled rows retry on the next poll.", error instanceof Error ? error.stack : String(error));
    } finally {
      this.running = false;
    }
  }
}