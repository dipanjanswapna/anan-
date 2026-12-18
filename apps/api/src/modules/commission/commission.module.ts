import { Module } from "@nestjs/common";
import { StoresModule } from "../stores/stores.module";
import { EmailDeliveryModule } from "../outbox/email-delivery.module";
import { CommissionController } from "./commission.controller";
import { CommissionScheduleWorker } from "./commission-schedule.worker";
import { CommissionService } from "./commission.service";
import { RateNoticeEmailService } from "./rate-notice-email.service";

@Module({
  imports: [StoresModule, EmailDeliveryModule],
  controllers: [CommissionController],
  providers: [CommissionService, RateNoticeEmailService, CommissionScheduleWorker],
})
export class CommissionModule {}
