import { Module } from "@nestjs/common";
import { CustomersController } from "./customers.controller";
import { CustomersService } from "./customers.service";
import { CustomerCommerceController, PublicDeliveryController } from "./customer-commerce.controller";
import { CustomerCommerceService } from "./customer-commerce.service";

@Module({
  controllers: [CustomersController, CustomerCommerceController, PublicDeliveryController],
  providers: [CustomersService, CustomerCommerceService],
})
export class CustomersModule {}
