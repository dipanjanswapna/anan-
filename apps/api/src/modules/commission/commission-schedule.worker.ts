import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { WorkerRunner } from "../../database/background-worker";
import { CommissionService } from "./commission.service";

const POLL_INTERVAL_MS = 60_000;

@Injectable()
export class CommissionScheduleWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CommissionScheduleWorker.name);
  private readonly runner = new WorkerRunner(CommissionScheduleWorker.name, this.logger);
  private running = false;

  constructor(private readonly commission: CommissionService) {}

  onModuleInit() {
    this.runner.start(() => this.sweep(), POLL_INTERVAL_MS, { runNow: true });
    this.logger.log(`Commission schedule worker started (poll interval: ${POLL_INTERVAL_MS}ms).`);
  }

  /** Waits for a running sweep so a shutdown cannot cut a rate change in half. */
  onModuleDestroy() {
    return this.runner.stop();
  }

  async sweep() {
    if (this.running) return;
    this.running = true;
    try {
      await this.commission.runDueSchedules();
    } catch (error) {
      this.logger.error("Commission schedule sweep failed; due rows retry on the next poll.", error instanceof Error ? error.stack : String(error));
    } finally {
      this.running = false;
    }
  }
}
