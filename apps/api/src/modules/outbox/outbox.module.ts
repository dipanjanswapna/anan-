import { Module } from "@nestjs/common";
import { OutboxAdminController } from "./outbox-admin.controller";
import { OutboxAdminService } from "./outbox-admin.service";
import { OutboxDispatcherService } from "./outbox-dispatcher.service";
import { OutboxHandlerRegistry } from "./outbox-handler.registry";
import { OrderPlacedOutboxHandler } from "./order-placed.handler";
import { PaymentConfirmedOutboxHandler } from "./payment-confirmed.handler";

@Module({
  controllers: [OutboxAdminController],
  providers: [
    OutboxHandlerRegistry,
    OutboxDispatcherService,
    OutboxAdminService,
    OrderPlacedOutboxHandler,
    PaymentConfirmedOutboxHandler,
  ],
  exports: [OutboxHandlerRegistry, OutboxDispatcherService],
})
export class OutboxModule {}
