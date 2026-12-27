import { AuthModule } from "../auth/auth.module";
import { IncidentModule } from "../incidents/incident.module";
import { Module } from "@nestjs/common";
import { OutboxAdminController } from "./outbox-admin.controller";
import { OutboxAdminService } from "./outbox-admin.service";
import { OutboxDispatcherService } from "./outbox-dispatcher.service";
import { OutboxHandlerRegistry } from "./outbox-handler.registry";
import { OrderPlacedOutboxHandler } from "./order-placed.handler";
import { CustomerNotificationHandler } from "./customer-notification.handler";
import { EmailDeliveryService } from "./email-delivery.service";
import { PaymentConfirmedOutboxHandler } from "./payment-confirmed.handler";

@Module({
  imports: [AuthModule, IncidentModule],
  controllers: [OutboxAdminController],
  providers: [
    OutboxHandlerRegistry,
    OutboxDispatcherService,
    OutboxAdminService,
    OrderPlacedOutboxHandler,
    PaymentConfirmedOutboxHandler,
    CustomerNotificationHandler,
    EmailDeliveryService,
  ],
  exports: [OutboxHandlerRegistry, OutboxDispatcherService],
})
export class OutboxModule {}
