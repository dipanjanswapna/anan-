import { AuthModule } from "../auth/auth.module";
import { forwardRef, Module } from "@nestjs/common";
import { FinanceModule } from "../finance/finance.module";
import { CustomersModule } from "../customers/customers.module";
import { SellersModule } from "../sellers/sellers.module";
import { CourierClient } from "./courier-client";
import { AdminDeliveryController, BuyerDeliveryController, DeliveryController, RiderController, SellerDeliveryController } from "./delivery.controller";
import { DeliveryService } from "./delivery.service";
import { SellerCouriersService } from "./seller-couriers.service";
import { MetaAdsModule } from "../meta-ads/meta.module";

@Module({
  imports: [AuthModule, FinanceModule, CustomersModule, MetaAdsModule, forwardRef(() => SellersModule)],
  controllers: [AdminDeliveryController, DeliveryController, SellerDeliveryController, BuyerDeliveryController, RiderController],
  providers: [DeliveryService, CourierClient, SellerCouriersService],
  exports: [DeliveryService, SellerCouriersService],
})
export class DeliveryModule {}
