import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { CmsService } from "./cms.service";

const DEFAULT_INTERVAL_MS = 60_000;

@Injectable()
export class CmsScheduleWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CmsScheduleWorker.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(private readonly cms: CmsService) {}

  onModuleInit() {
    if (process.env.CMS_SCHEDULE_WORKER === "false") {
      this.logger.log("CMS schedule worker is disabled by configuration.");
      return;
    }
    const configured = Number(process.env.CMS_SCHEDULE_INTERVAL_MS ?? DEFAULT_INTERVAL_MS) || DEFAULT_INTERVAL_MS;
    const interval = Math.min(Math.max(configured, 10_000), 15 * 60 * 1000);
    this.timer = setInterval(() => void this.sweep(), interval);
    this.timer.unref();
    void this.sweep();
    this.logger.log(`CMS schedule worker started (poll interval: ${interval}ms).`);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async sweep() {
    if (this.running) return;
    this.running = true;
    try {
      const result = await this.cms.flushSchedules();
      if (result.published || result.archived) {
        this.logger.log(`CMS schedule sweep: ${result.published} published, ${result.archived} archived.`);
      }
      if (result.failed.length) {
        this.logger.error(`CMS schedule sweep could not update: ${result.failed.join(", ")}. The next poll retries them.`);
      }
    } catch (error) {
      this.logger.error("CMS schedule sweep failed; scheduled rows retry on the next poll.", error instanceof Error ? error.stack : String(error));
    } finally {
      this.running = false;
    }
  }
}
