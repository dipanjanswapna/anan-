import { Module } from "@nestjs/common";
import { FinanceModule } from "../finance/finance.module";
import { CourierClient } from "./courier-client";
import { AdminDeliveryController, BuyerDeliveryController, DeliveryController, RiderController, SellerDeliveryController } from "./delivery.controller";
import { DeliveryService } from "./delivery.service";

@Module({
  imports: [FinanceModule],
  controllers: [AdminDeliveryController, DeliveryController, SellerDeliveryController, BuyerDeliveryController, RiderController],
  providers: [DeliveryService, CourierClient],
  exports: [DeliveryService],
})
export class DeliveryModule {}
