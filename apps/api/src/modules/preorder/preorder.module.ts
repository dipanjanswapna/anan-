import { Module } from "@nestjs/common";
import { AdminPreOrderController, CustomerPreOrderController, SellerPreOrderController } from "./preorder.controller";
import { PreOrderService } from "./preorder.service";

@Module({
  controllers: [SellerPreOrderController, CustomerPreOrderController, AdminPreOrderController],
  providers: [PreOrderService],
  exports: [PreOrderService],
})
export class PreOrderModule {}
