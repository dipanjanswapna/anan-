import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { CustomersController } from "./customers.controller";
import { CustomersService } from "./customers.service";
import { CustomerCommerceController, PublicDeliveryController } from "./customer-commerce.controller";
import { CustomerCommerceService } from "./customer-commerce.service";
import { LoyaltyService } from "./loyalty.service";
import { LoyaltyExpiryWorker } from "./loyalty-expiry.worker";
import { SocialStudioModule } from "../social-studio/social-studio.module";

@Module({
  imports: [AuthModule, SocialStudioModule],
  controllers: [CustomersController, CustomerCommerceController, PublicDeliveryController],
  providers: [CustomersService, CustomerCommerceService, LoyaltyService, LoyaltyExpiryWorker],
  exports: [LoyaltyService],
})
export class CustomersModule {}
