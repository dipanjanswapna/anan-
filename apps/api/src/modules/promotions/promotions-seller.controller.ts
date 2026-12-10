import { Body, Controller, Delete, Get, Headers, Param, Patch, Post } from "@nestjs/common";
import { SellerCouponDto, UpdateSellerCouponDto } from "./dto/promotions.dto";
import { PromotionsService } from "./promotions.service";

@Controller("sellers/me/promotions")
export class PromotionsSellerController {
  constructor(private readonly promotions: PromotionsService) {}

  @Get()
  list(@Headers("authorization") authorization?: string) {
    return this.promotions.sellerListCoupons(authorization);
  }

  @Get("products")
  products(@Headers("authorization") authorization?: string) {
    return this.promotions.sellerProductsForCoupon(authorization);
  }

  @Get("analytics")
  analytics(@Headers("authorization") authorization?: string) {
    return this.promotions.sellerCouponAnalytics(authorization);
  }

  @Post()
  create(@Headers("authorization") authorization: string | undefined, @Body() input: SellerCouponDto) {
    return this.promotions.sellerCreateCoupon(authorization, input as unknown as Record<string, unknown>);
  }

  @Patch(":id")
  update(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: UpdateSellerCouponDto,
  ) {
    return this.promotions.sellerUpdateCoupon(authorization, id, input as unknown as Record<string, unknown>);
  }

  @Delete(":id")
  remove(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.promotions.sellerDeleteCoupon(authorization, id);
  }

  @Post(":id/status")
  status(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: { isActive?: boolean },
  ) {
    return this.promotions.sellerSetCouponStatus(authorization, id, input?.isActive !== false);
  }
}
