import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PromotionsService } from "./promotions.service";

const POLL_INTERVAL_MS = 60_000;

@Injectable()
export class PromotionScheduleWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PromotionScheduleWorker.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(private readonly promotions: PromotionsService) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.sweep(), POLL_INTERVAL_MS);
    this.timer.unref();
    void this.sweep();
    this.logger.log(`Promotion schedule worker started (poll interval: ${POLL_INTERVAL_MS}ms).`);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async sweep() {
    if (this.running) return;
    this.running = true;
    try {
      await this.promotions.runDuePromotions();
    } catch (error) {
      this.logger.error("Promotion schedule sweep failed; due rows retry on the next poll.", error instanceof Error ? error.stack : String(error));
    } finally {
      this.running = false;
    }
  }
}