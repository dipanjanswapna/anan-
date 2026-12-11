import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from "@nestjs/common";
import { SellerFinanceService, AdminFinanceService } from "./seller-finance.service";

@Controller("sellers/me/finance")
export class SellerFinanceController {
  constructor(private readonly finance: SellerFinanceService) {}

  @Get()
  summary(@Headers("authorization") authorization?: string) {
    return this.finance.summary(authorization);
  }

  @Get("splits")
  splits(@Headers("authorization") authorization?: string) {
    return this.finance.splits(authorization);
  }

  @Post("notifications/read")
  markNotificationsRead(@Headers("authorization") authorization?: string) {
    return this.finance.markNotificationsRead(authorization);
  }

  @Post("payouts")
  requestPayout(
    @Headers("authorization") authorization: string | undefined,
    @Body() input: { method: string; accountReference: string; note?: string },
  ) {
    return this.finance.requestPayout(authorization, input);
  }
}

@Controller("admin/settlements")
export class AdminFinanceController {
  constructor(private readonly finance: AdminFinanceService) {}

  @Get()
  list(
    @Headers("authorization") authorization: string | undefined,
    @Query("status") status?: string,
    @Query("search") search?: string,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
  ) {
    return this.finance.list(authorization, {
      status,
      search,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get("revenue")
  revenue(@Headers("authorization") authorization?: string) {
    return this.finance.revenue(authorization);
  }

  @Get("money-split")
  moneySplit(@Headers("authorization") authorization?: string, @Query("limit") limit?: string) {
    return this.finance.moneySplit(authorization, limit ? Number(limit) : undefined);
  }

  @Patch("money-split/:sellerOrderId/courier-cost")
  setCourierCost(
    @Headers("authorization") authorization: string | undefined,
    @Param("sellerOrderId") sellerOrderId: string,
    @Body() input: { courierCostPaisa: number },
  ) {
    return this.finance.setCourierCost(authorization, sellerOrderId, input);
  }

  @Patch(":id")
  review(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: { action: "APPROVE" | "REJECT" | "PAID"; note?: string; payoutReference?: string; rejectionReason?: string },
  ) {
    return this.finance.review(authorization, id, input);
  }
}
