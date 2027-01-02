import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { AdminPanelController, SellerPanelController } from "./panel.controller";
import { AdminPanelService } from "./admin-panel.service";
import { SellerPanelService } from "./seller-panel.service";

@Module({
  imports: [AuthModule],
  controllers: [AdminPanelController, SellerPanelController],
  providers: [AdminPanelService, SellerPanelService],
})
export class PanelModule {}
