import { AuthModule } from "../auth/auth.module";
import { forwardRef, Module } from "@nestjs/common";
import { FinanceModule } from "../finance/finance.module";
import { CustomersModule } from "../customers/customers.module";
import { SellersModule } from "../sellers/sellers.module";
import { CourierClient } from "./courier-client";
import { AdminDeliveryController, BuyerDeliveryController, DeliveryController, RiderController, SellerDeliveryController } from "./delivery.controller";
import { DeliveryService } from "./delivery.service";
import { SellerCouriersService } from "./seller-couriers.service";
import { CourierPermissionsService } from "./courier-permissions.service";
import { MetaAdsModule } from "../meta-ads/meta.module";
import { PathaoHttp } from "./pathao/pathao-http";
import { PathaoTokenService } from "./pathao/pathao-token.service";
import { PathaoAccountsService } from "./pathao/pathao-accounts.service";
import { AdminPathaoController } from "./pathao/pathao.controller";

@Module({
  imports: [AuthModule, FinanceModule, CustomersModule, MetaAdsModule, forwardRef(() => SellersModule)],
  controllers: [
    AdminDeliveryController,
    AdminPathaoController,
    DeliveryController,
    SellerDeliveryController,
    BuyerDeliveryController,
    RiderController,
  ],
  providers: [
    DeliveryService,
    CourierClient,
    SellerCouriersService,
    CourierPermissionsService,
    PathaoHttp,
    PathaoTokenService,
    PathaoAccountsService,
  ],
  exports: [DeliveryService, SellerCouriersService, CourierPermissionsService],
})
export class DeliveryModule {}
