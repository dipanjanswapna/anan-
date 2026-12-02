import { Body, Controller, Delete, Get, Headers, Param, Post } from "@nestjs/common";
import { CollectCouponDto, QuoteDto } from "./dto/promotions.dto";
import { PromotionsService } from "./promotions.service";

@Controller("promotions")
export class PromotionsController {
  constructor(private readonly promotions: PromotionsService) {}

  @Get("offers")
  offers(@Headers("authorization") authorization?: string) {
    return this.promotions.offers(authorization);
  }

  @Get("wallet")
  wallet(@Headers("authorization") authorization?: string) {
    return this.promotions.wallet(authorization);
  }

  @Delete("wallet/:codeId")
  remove(@Headers("authorization") authorization: string | undefined, @Param("codeId") codeId: string) {
    return this.promotions.collectRemove(authorization, codeId);
  }

  @Post("wallet/collect")
  collect(@Headers("authorization") authorization: string | undefined, @Body() input: CollectCouponDto) {
    return this.promotions.collect(authorization, input.code);
  }

  /** Server-side preview. The browser sends a code, never a discount amount. */
  @Post("quote")
  quote(@Headers("authorization") authorization: string | undefined, @Body() input: QuoteDto) {
    return this.promotions.previewQuote(authorization, input);
  }
}
