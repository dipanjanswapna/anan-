import { Global, Module } from "@nestjs/common";
import { DigitalModule } from "../digital/digital.module";
import { PromotionsAdminController } from "./promotions-admin.controller";
import { PromotionsController } from "./promotions.controller";
import { PromotionsReservationWorker } from "./promotions-reservation.worker";
import { PromotionsService } from "./promotions.service";

/**
 * Global on purpose: digital checkout, physical checkout and the customer
 * wallet all price through this one service, so no module can invent its own
 * discount arithmetic.
 */
@Global()
@Module({
  imports: [DigitalModule],
  controllers: [PromotionsController, PromotionsAdminController],
  providers: [PromotionsService, PromotionsReservationWorker],
  exports: [PromotionsService],
})
export class PromotionsModule {}
