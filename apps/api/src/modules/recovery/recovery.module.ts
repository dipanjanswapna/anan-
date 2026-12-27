import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { RecoveryController } from "./recovery.controller";
import { RecoveryHandlerRegistry } from "./recovery-handler.registry";
import { RecoveryProcessor } from "./recovery.processor";
import { RecoveryService } from "./recovery.service";

@Module({
  imports: [AuthModule],
  controllers: [RecoveryController],
  providers: [RecoveryService, RecoveryHandlerRegistry, RecoveryProcessor],
  exports: [RecoveryService, RecoveryHandlerRegistry],
})
export class RecoveryModule {}