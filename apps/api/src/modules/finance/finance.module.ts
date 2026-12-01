import { Module } from "@nestjs/common";
import { StoresModule } from "../stores/stores.module";
import { AdminFinanceController, SellerFinanceController } from "./seller-finance.controller";
import { AdminFinanceService, SellerFinanceService } from "./seller-finance.service";

@Module({
  imports: [StoresModule],
  controllers: [SellerFinanceController, AdminFinanceController],
  providers: [SellerFinanceService, AdminFinanceService],
  exports: [SellerFinanceService],
})
export class FinanceModule {}
