import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from "@nestjs/common";
import { AdminStoresService } from "./admin-stores.service";
import {
  AdminStoreCommissionDto,
  AdminStoreFeatureDto,
  AdminStoreQueryDto,
  AdminStoreStatusDto,
  AdminStoreVerificationDto,
} from "./dto/store.dto";

@Controller("admin/stores")
export class AdminStoresController {
  constructor(private readonly stores: AdminStoresService) {}

  @Get()
  list(@Headers("authorization") authorization: string | undefined, @Query() query: AdminStoreQueryDto) {
    return this.stores.list(authorization, query);
  }

  @Get(":id")
  detail(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.stores.detail(authorization, id);
  }

  @Patch(":id/status")
  updateStatus(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: AdminStoreStatusDto,
  ) {
    return this.stores.updateStatus(authorization, id, input);
  }

  @Post(":id/verification")
  decideVerification(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: AdminStoreVerificationDto,
  ) {
    return this.stores.decideVerification(authorization, id, input);
  }

  @Post(":id/feature")
  feature(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: AdminStoreFeatureDto,
  ) {
    return this.stores.setFeatured(authorization, id, input);
  }

  @Patch(":id/commission")
  commission(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: AdminStoreCommissionDto,
  ) {
    return this.stores.setCommission(authorization, id, input);
  }
}
