import { forwardRef, Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { MediaModule } from "../media/media.module";
import { DeliveryModule } from "../delivery/delivery.module";
import { FinanceModule } from "../finance/finance.module";
import { CustomersModule } from "../customers/customers.module";
import { PaymentsModule } from "../payments/payments.module";
import { StoresModule } from "../stores/stores.module";
import { SellerApplicationsController } from "./seller-applications.controller";
import { SellerApplicationsService } from "./seller-applications.service";
import { SellerOnboardingController } from "./seller-onboarding.controller";
import { AdminSellerOnboardingController } from "./admin-seller-onboarding.controller";
import { SellerOnboardingService } from "./seller-onboarding.service";
import { SellerOrdersController } from "./seller-orders.controller";
import { SellerOrdersService } from "./seller-orders.service";
import { AdminSellerApplicationsController } from "./admin-seller-applications.controller";
import { AdminSellerApplicationsService } from "./admin-seller-applications.service";
import { SellerOrderExpiryWorker } from "./seller-order-expiry.worker";
import { AdminNotificationsController } from "./admin-notifications.controller";
import { AdminNotificationsService } from "./admin-notifications.service";
import { AdminOrdersController } from "./admin-orders.controller";
import { AdminOrdersService } from "./admin-orders.service";
import { AdminReturnsController } from "./admin-returns.controller";
import { ProductImagesController } from "./product-images.controller";
import { ProductImagesService } from "./product-images.service";
import { SellerProductsController } from "./seller-products.controller";
import { SellerProductsService } from "./seller-products.service";
import { AdminProductsController } from "./admin-products.controller";
import { AdminProductsService } from "./admin-products.service";
import { AdminMembershipController } from "./admin-membership.controller";
import { AdminMembershipService } from "./admin-membership.service";
import { SellerPermissionsController } from "../authorization/seller-permissions.controller";
import { SellerPermissionsService } from "../authorization/seller-permissions.service";

@Module({
  imports: [FinanceModule, AuthModule, CustomersModule, PaymentsModule, MediaModule, StoresModule, forwardRef(() => DeliveryModule)],
  controllers: [
    SellerApplicationsController,
    SellerOnboardingController,
    AdminSellerOnboardingController,
    SellerOrdersController,
    AdminSellerApplicationsController,
    AdminNotificationsController,
    AdminOrdersController,
    AdminReturnsController,
    ProductImagesController,
    SellerProductsController,
    AdminProductsController,
    AdminMembershipController,
    SellerPermissionsController,
  ],
  providers: [
    SellerApplicationsService,
    SellerOnboardingService,
    SellerOrdersService,
    AdminSellerApplicationsService,
    AdminNotificationsService,
    AdminOrdersService,
    SellerOrderExpiryWorker,
    ProductImagesService,
    SellerProductsService,
    AdminProductsService,
    AdminMembershipService,
    SellerPermissionsService,
  ],
})
export class SellersModule {}
