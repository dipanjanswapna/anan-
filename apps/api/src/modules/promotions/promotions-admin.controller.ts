import { Body, Controller, Delete, Get, Headers, Param, Patch, Post, Query } from "@nestjs/common";
import {
  CreateCampaignDto,
  GeneratePromoCodesDto,
  RedemptionQueryDto,
  SetCampaignStatusDto,
  UpdateCampaignDto,
} from "./dto/promotions.dto";
import { PromotionsService } from "./promotions.service";

@Controller("admin/promotions")
export class PromotionsAdminController {
  constructor(private readonly promotions: PromotionsService) {}

  @Get("summary")
  summary(@Headers("authorization") authorization?: string) {
    return this.promotions.adminSummary(authorization);
  }

  @Get("picker")
  picker(@Headers("authorization") authorization?: string) {
    return this.promotions.adminCouponPicker(authorization);
  }

  @Get("campaigns")
  campaigns(@Headers("authorization") authorization?: string) {
    return this.promotions.listCampaigns(authorization);
  }

  @Post("campaigns")
  create(@Headers("authorization") authorization: string | undefined, @Body() input: CreateCampaignDto) {
    return this.promotions.createCampaign(authorization, input as unknown as Record<string, unknown>);
  }

  @Patch("campaigns/:id")
  update(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: UpdateCampaignDto,
  ) {
    return this.promotions.updateCampaign(authorization, id, input as unknown as Record<string, unknown>);
  }

  @Delete("campaigns/:id")
  remove(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.promotions.deleteCampaign(authorization, id);
  }

  @Post("campaigns/:id/status")
  status(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: SetCampaignStatusDto,
  ) {
    return this.promotions.setStatus(authorization, id, input.status);
  }

  @Get("campaigns/:id/codes")
  codes(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.promotions.listCodes(authorization, id);
  }

  @Post("campaigns/:id/codes")
  generate(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: GeneratePromoCodesDto,
  ) {
    return this.promotions.generateCodes(authorization, id, input as unknown as Record<string, unknown>);
  }

  @Post("codes/:id/revoke")
  revoke(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.promotions.revokeCode(authorization, id);
  }

  @Get("redemptions")
  redemptions(@Headers("authorization") authorization: string | undefined, @Query() query: RedemptionQueryDto) {
    return this.promotions.listRedemptions(authorization, query);
  }

  @Get("audit")
  audit(@Headers("authorization") authorization?: string) {
    return this.promotions.listAudit(authorization);
  }
}
