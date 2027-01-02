import { AuthModule } from "../auth/auth.module";
import { IncidentModule } from "../incidents/incident.module";
import { forwardRef, Module } from "@nestjs/common";
import { FinanceModule } from "../finance/finance.module";
import { CustomersModule } from "../customers/customers.module";
import { SellersModule } from "../sellers/sellers.module";
import { CourierClient } from "./courier-client";
import { AdminDeliveryController, BuyerDeliveryController, DeliveryController, RiderController, SellerDeliveryController } from "./delivery.controller";
import { DeliveryService } from "./delivery.service";
import { DeliverySystemService } from "./delivery-system.service";
import { AutoBookingWorker } from "./auto-booking.worker";
import { SellerCouriersService } from "./seller-couriers.service";
import { CourierPermissionsService } from "./courier-permissions.service";
import { MetaAdsModule } from "../meta-ads/meta.module";
import { PathaoHttp } from "./pathao/pathao-http";
import { PathaoTokenService } from "./pathao/pathao-token.service";
import { PathaoAccountsService } from "./pathao/pathao-accounts.service";
import { AdminPathaoController } from "./pathao/pathao.controller";
import { RedxAccountsService } from "./redx/redx-accounts.service";
import { RedxHttp } from "./redx/redx-http";
import { RedxStoresService } from "./redx/redx-stores.service";
import { AdminRedxController } from "./redx/redx.controller";
import { PaperflyAccountsService } from "./paperfly/paperfly-accounts.service";
import { AdminPaperflyController } from "./paperfly/paperfly.controller";
import { PaperflyTrackingWorker } from "./paperfly/paperfly-tracking.worker";
import { SteadfastHttp } from "./steadfast/steadfast-http";
import { PathaoTrackingWorker } from "./pathao/pathao-tracking.worker";
import { CustomerSmsDispatcher } from "./customer-sms-dispatcher.service";
import { SteadfastAccountsService } from "./steadfast/steadfast-accounts.service";
import { AdminSteadfastController } from "./steadfast/steadfast.controller";
import { LocationMappingService } from "./location-mapping.service";
import { AdminLocationMappingController } from "./location-mapping.controller";
import { AdminPickupService } from "./admin-pickup.service";
import { AdminPickupController } from "./admin-pickup.controller";
import { SundarbanService } from "./sundarban/sundarban.service";
import { DeliveryConfirmationService } from "./delivery-confirmation.service";
import { AdminDeliveryConfirmationController, DeliveryConfirmationController } from "./delivery-confirmation.controller";
import { SellerSundarbanController, AdminSundarbanController } from "./sundarban/sundarban.controller";

@Module({
  imports: [AuthModule, FinanceModule, CustomersModule, MetaAdsModule, forwardRef(() => SellersModule), IncidentModule],
  controllers: [
    AdminDeliveryController,
    AdminPathaoController,
    AdminRedxController,
    AdminPaperflyController,
    AdminSteadfastController,
    AdminLocationMappingController,
    AdminPickupController,
    SellerSundarbanController,
    AdminSundarbanController,
    DeliveryConfirmationController,
    AdminDeliveryConfirmationController,
    DeliveryController,
    SellerDeliveryController,
    BuyerDeliveryController,
    RiderController,
  ],
  providers: [
    DeliveryService,
    DeliverySystemService,
    AutoBookingWorker,
    CourierClient,
    SellerCouriersService,
    CourierPermissionsService,
    PathaoHttp,
    PathaoTokenService,
    PathaoAccountsService,
    RedxAccountsService,
    RedxHttp,
    RedxStoresService,
    PaperflyAccountsService,
    PaperflyTrackingWorker,
    SteadfastHttp,
    PathaoTrackingWorker,
    CustomerSmsDispatcher,
    SteadfastAccountsService,
    LocationMappingService,
    AdminPickupService,
    SundarbanService,
    DeliveryConfirmationService,
  ],
  exports: [DeliveryService, DeliverySystemService, SellerCouriersService, CourierPermissionsService, DeliveryConfirmationService],
})
export class DeliveryModule {}
