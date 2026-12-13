import { Global, Module } from "@nestjs/common";
import { DigitalModule } from "../digital/digital.module";
import { StoresModule } from "../stores/stores.module";
import { PromotionsAdminController } from "./promotions-admin.controller";
import { PromotionsSellerController } from "./promotions-seller.controller";
import { PromotionsController } from "./promotions.controller";
import { PromotionsReservationWorker } from "./promotions-reservation.worker";
import { PromotionScheduleWorker } from "./promotion-schedule.worker";
import { PromotionsService } from "./promotions.service";

/**
 * Global on purpose: digital checkout, physical checkout and the customer
 * wallet all price through this one service, so no module can invent its own
 * discount arithmetic.
 */
@Global()
@Module({
  imports: [DigitalModule, StoresModule],
  controllers: [PromotionsController, PromotionsAdminController, PromotionsSellerController],
  providers: [PromotionsService, PromotionsReservationWorker, PromotionScheduleWorker],
  exports: [PromotionsService],
})
export class PromotionsModule {}
