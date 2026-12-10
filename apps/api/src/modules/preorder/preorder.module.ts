import { Module } from "@nestjs/common";
import { PaymentsModule } from "../payments/payments.module";
import { AdminPreOrderController, CustomerPreOrderController, SellerPreOrderController } from "./preorder.controller";
import { PreOrderService } from "./preorder.service";

@Module({
  imports: [PaymentsModule],
  controllers: [SellerPreOrderController, CustomerPreOrderController, AdminPreOrderController],
  providers: [PreOrderService],
  exports: [PreOrderService],
})
export class PreOrderModule {}
