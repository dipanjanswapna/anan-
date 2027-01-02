import { Body, Controller, Get, Header, Headers, Param, Patch, Post, Query, Res, UseGuards } from "@nestjs/common";
import type { Response } from "express";
import { SellerFinanceService, AdminFinanceService } from "./seller-finance.service";
import { AdminStepUpGuard } from "../auth/admin-step-up.guard";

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

  @Get("money-split/export")
  @Header("Content-Type", "text/csv; charset=utf-8")
  async moneySplitExport(
    @Headers("authorization") authorization: string | undefined,
    @Query("limit") limit: string | undefined,
    @Res() response: Response,
  ) {
    const result = await this.finance.moneySplitCsv(authorization, limit ? Number(limit) : undefined);
    response.setHeader("Content-Disposition", `attachment; filename="${result.filename}"`);
    response.setHeader("Cache-Control", "no-store");
    response.send(result.csv);
  }

  @Get("business-analytics")
  businessAnalytics(
    @Headers("authorization") authorization?: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
  ) {
    return this.finance.businessAnalytics(authorization, { from, to });
  }

  @Get("courier-payable")
  courierPayable(@Headers("authorization") authorization?: string, @Query("limit") limit?: string) {
    return this.finance.courierPayable(authorization, limit ? Number(limit) : undefined);
  }

  @Get("reconciliation")
  reconciliation(@Headers("authorization") authorization?: string, @Query("limit") limit?: string) {
    return this.finance.reconciliation(authorization, limit ? Number(limit) : undefined);
  }

  @Post("adjustment")
  @UseGuards(AdminStepUpGuard)
  adjustment(
    @Headers("authorization") authorization: string | undefined,
    @Body() input: { sellerId: string; sellerOrderId?: string; amountPaisa: string; reason: string; confirm: string; reference?: string },
  ) {
    return this.finance.postAdjustment(authorization, input);
  }

  @Post("ledger-repair")
  repairLedger(
    @Headers("authorization") authorization: string | undefined,
    @Body() input: { apply?: boolean; sellerOrderId?: string; limit?: number },
  ) {
    return this.finance.repairLedger(authorization, input ?? {});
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
  @UseGuards(AdminStepUpGuard)
  review(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: { action: "APPROVE" | "REJECT" | "PAID"; note?: string; payoutReference?: string; rejectionReason?: string },
  ) {
    return this.finance.review(authorization, id, input);
  }
}
