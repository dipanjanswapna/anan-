import { AuthModule } from "../auth/auth.module";
import { Module } from "@nestjs/common";
import { DigitalAdminController } from "./digital-admin.controller";
import { DigitalAdminService } from "./digital-admin.service";
import { DigitalAuth } from "./digital-auth";
import { DigitalCatalogService } from "./digital-catalog.service";
import { DigitalController } from "./digital.controller";
import { DigitalFulfillmentService } from "./digital-fulfillment.service";
import { DigitalRetryWorker } from "./digital-retry.worker";

@Module({
  imports: [AuthModule],
  controllers: [DigitalController, DigitalAdminController],
  providers: [DigitalAuth, DigitalCatalogService, DigitalAdminService, DigitalFulfillmentService, DigitalRetryWorker],
  exports: [DigitalAuth],
})
export class DigitalModule {}
