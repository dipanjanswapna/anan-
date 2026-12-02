import { Module } from "@nestjs/common";
import { PromotionsModule } from "../promotions/promotions.module";
import { PaymentsController } from "./payments.controller";
import { PaymentsService } from "./payments.service";
import { SslCommerzClient } from "./sslcommerz.client";

/** SSLCommerz hosted checkout. One provider for now, behind a narrow client. */
@Module({
  imports: [PromotionsModule],
  controllers: [PaymentsController],
  providers: [PaymentsService, SslCommerzClient],
  exports: [PaymentsService],
})
export class PaymentsModule {}
