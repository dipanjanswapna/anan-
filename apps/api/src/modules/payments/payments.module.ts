import { AuthModule } from "../auth/auth.module";
import { IncidentModule } from "../incidents/incident.module";
import { RecoveryModule } from "../recovery/recovery.module";
import { Module } from "@nestjs/common";
import { PromotionsModule } from "../promotions/promotions.module";
import { CustomersModule } from "../customers/customers.module";
import { BkashClient } from "./bkash.client";
import { AdminPaymentsReviewController, BkashPaymentsController, PaymentsController } from "./payments.controller";
import { PaymentsService } from "./payments.service";
import { GatewayRefundService } from "./gateway-refund.service";
import { SslCommerzClient } from "./sslcommerz.client";
import { MfsAdminController, MfsPaymentsController } from "./mfs/mfs.controller";
import { MfsPaymentsService } from "./mfs/mfs.service";
import { MfsOrderExpiryWorker } from "./mfs-order-expiry.worker";
import { OnlineOrderExpiryWorker } from "./online-order-expiry.worker";
import { RefundVerifyRecoveryHandler } from "./refund-verify-recovery.handler";

/**
 * Payment paths: SSLCommerz hosted checkout and personal-number mobile money
 * (bKash, Nagad, Rocket, uPay) with Admin switches and an SMS-forwarder webhook.
 */
@Module({
  imports: [AuthModule, PromotionsModule, CustomersModule, IncidentModule, RecoveryModule],
  controllers: [PaymentsController, BkashPaymentsController, MfsPaymentsController, MfsAdminController, AdminPaymentsReviewController],
  providers: [PaymentsService, GatewayRefundService, SslCommerzClient, BkashClient, MfsPaymentsService, MfsOrderExpiryWorker, OnlineOrderExpiryWorker, RefundVerifyRecoveryHandler],
  exports: [PaymentsService, MfsPaymentsService, GatewayRefundService],
})
export class PaymentsModule {}
