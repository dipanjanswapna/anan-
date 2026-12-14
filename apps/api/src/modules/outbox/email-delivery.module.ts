import { Module } from "@nestjs/common";
import { EmailDeliveryService } from "./email-delivery.service";

/**
 * Shared transactional email provider. Lives in the outbox folder because that
 * is where `EmailDeliveryService` was introduced (Item 6); AuthModule imports
 * this so email verification can reuse the same fail-closed SMTP service.
 */
@Module({
  providers: [EmailDeliveryService],
  exports: [EmailDeliveryService],
})
export class EmailDeliveryModule {}
