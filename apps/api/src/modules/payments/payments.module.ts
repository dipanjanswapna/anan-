import { Module } from "@nestjs/common";
import { PromotionsModule } from "../promotions/promotions.module";
import { PaymentsController } from "./payments.controller";
import { PaymentsService } from "./payments.service";
import { SslCommerzClient } from "./sslcommerz.client";
import { MfsAdminController, MfsPaymentsController } from "./mfs/mfs.controller";
import { MfsPaymentsService } from "./mfs/mfs.service";
import { MfsOrderExpiryWorker } from "./mfs-order-expiry.worker";

/**
 * Payment paths: SSLCommerz hosted checkout and personal-number mobile money
 * (bKash, Nagad, Rocket, uPay) with Admin switches and an SMS-forwarder webhook.
 */
@Module({
  imports: [PromotionsModule],
  controllers: [PaymentsController, MfsPaymentsController, MfsAdminController],
  providers: [PaymentsService, SslCommerzClient, MfsPaymentsService, MfsOrderExpiryWorker],
  exports: [PaymentsService, MfsPaymentsService],
})
export class PaymentsModule {}
