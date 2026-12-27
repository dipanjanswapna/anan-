import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { RecoveryModule } from "../recovery/recovery.module";
import { IncidentController } from "./incident.controller";
import { IncidentService } from "./incident.service";

@Module({
  imports: [AuthModule, RecoveryModule],
  controllers: [IncidentController],
  providers: [IncidentService],
  exports: [IncidentService],
})
export class IncidentModule {}
