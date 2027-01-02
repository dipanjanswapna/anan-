import { AuthModule } from "../auth/auth.module";
import { MediaModule } from "../media/media.module";
import { Module } from "@nestjs/common";
import { AdminStoresController } from "./admin-stores.controller";
import { AdminStoresService } from "./admin-stores.service";
import { SellerStoreController } from "./seller-store.controller";
import { SellerStoreService } from "./seller-store.service";
import { StoreAuth } from "./store-auth.service";
import { ShopStaffService } from "./shop-staff.service";
import { ShopStaffController } from "./shop-staff.controller";

@Module({
  imports: [AuthModule, MediaModule],
  controllers: [SellerStoreController, AdminStoresController, ShopStaffController],
  providers: [StoreAuth, SellerStoreService, AdminStoresService, ShopStaffService],
  exports: [StoreAuth],
})
export class StoresModule {}
