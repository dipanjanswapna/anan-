import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { WorkerRunner } from "../../database/background-worker";
import { PrismaService } from "../../database/prisma.service";
import { AdminFinanceService } from "./seller-finance.service";
/** Daily reconciliation: mismatch queue + admin notification alert. */
@Injectable()
export class ReconciliationWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ReconciliationWorker.name);
  private readonly runner = new WorkerRunner(ReconciliationWorker.name, this.logger);
  constructor(private readonly prisma: PrismaService, private readonly finance: AdminFinanceService) {}
  onModuleInit() { this.runner.start(() => this.sweep(), 86_400_000, { runNow: false }); }
  onModuleDestroy() { return this.runner.stop(); }
  async sweep(): Promise<number> {
    const result = await this.finance.runReconciliation(500).catch((e) => { this.logger.warn(`reconciliation failed: ${String(e)}`); return null; });
    if (!result || !result.mismatches.length) return 0;
    const day = new Date().toISOString().slice(0, 10);
    await this.prisma.adminNotification.createMany({
      data: [{ type: "RECONCILIATION_MISMATCH", title: "টাকার হিসাব মিলছে না / Money reconciliation mismatch",
        message: `${result.mismatches.length} mismatch(es) in daily reconciliation. Open Admin → Settlements → Reconciliation.`,
        targetType: "RECONCILIATION", targetId: day, dedupeKey: `recon:${day}` }],
      skipDuplicates: true,
    }).catch(() => undefined);
    return result.mismatches.length;
  }
}
