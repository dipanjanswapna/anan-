import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { WorkerRunner } from "../../database/background-worker";
import { PromotionsService } from "./promotions.service";

const POLL_INTERVAL_MS = 60_000;

@Injectable()
export class PromotionScheduleWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PromotionScheduleWorker.name);
  private readonly runner = new WorkerRunner(PromotionScheduleWorker.name, this.logger);
  private running = false;

  constructor(private readonly promotions: PromotionsService) {}

  onModuleInit() {
    this.runner.start(() => this.sweep(), POLL_INTERVAL_MS, { runNow: true });
    this.logger.log(`Promotion schedule worker started (poll interval: ${POLL_INTERVAL_MS}ms).`);
  }

  /** Waits for a running sweep so a shutdown cannot cut a scheduled publish. */
  onModuleDestroy() {
    return this.runner.stop();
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