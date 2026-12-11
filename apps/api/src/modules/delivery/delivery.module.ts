import { forwardRef, Module } from "@nestjs/common";
import { FinanceModule } from "../finance/finance.module";
import { CustomersModule } from "../customers/customers.module";
import { SellersModule } from "../sellers/sellers.module";
import { CourierClient } from "./courier-client";
import { AdminDeliveryController, BuyerDeliveryController, DeliveryController, RiderController, SellerDeliveryController } from "./delivery.controller";
import { DeliveryService } from "./delivery.service";
import { SellerCouriersService } from "./seller-couriers.service";

@Module({
  imports: [FinanceModule, CustomersModule, forwardRef(() => SellersModule)],
  controllers: [AdminDeliveryController, DeliveryController, SellerDeliveryController, BuyerDeliveryController, RiderController],
  providers: [DeliveryService, CourierClient, SellerCouriersService],
  exports: [DeliveryService, SellerCouriersService],
})
export class DeliveryModule {}
