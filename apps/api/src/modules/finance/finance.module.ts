import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { StoresModule } from "../stores/stores.module";
import { AdminFinanceController, SellerFinanceController } from "./seller-finance.controller";
import { AdminFinanceService, SellerFinanceService } from "./seller-finance.service";
import { ReconciliationWorker } from "./reconciliation.worker";

@Module({
  imports: [AuthModule, StoresModule],
  controllers: [SellerFinanceController, AdminFinanceController],
  providers: [SellerFinanceService, AdminFinanceService, ReconciliationWorker],
  exports: [SellerFinanceService],
})
export class FinanceModule {}
