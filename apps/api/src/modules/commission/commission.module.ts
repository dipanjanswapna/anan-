import { Module } from "@nestjs/common";
import { StoresModule } from "../stores/stores.module";
import { CommissionController } from "./commission.controller";
import { CommissionService } from "./commission.service";

@Module({
  imports: [StoresModule],
  controllers: [CommissionController],
  providers: [CommissionService],
})
export class CommissionModule {}
