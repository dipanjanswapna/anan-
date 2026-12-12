import { Body, Controller, Delete, Get, Headers, Param, Patch, Post, Query, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { ConnectMetaAccountDto, CreateMetaCampaignDto, ReviewMetaCampaignDto, UpdateMetaAccountDto, UpdateMetaCampaignDto } from "./dto/meta-ads.dto";
import { MetaAdsService } from "./meta-ads.service";

/**
 * Meta Ads Center routes.
 *
 * Seller routes live under `sellers/me/meta-ads` and always act as the
 * signed-in seller. Admin routes live under `admin/meta-ads` and cover the
 * company account, seller campaign review, monitoring and Insights. The
 * public status route on the platform controller only says whether Meta is
 * configured; it never exposes tokens or account ids.
 */

@Controller("sellers/me/meta-ads")
export class SellerMetaAdsController {
  constructor(private readonly meta: MetaAdsService) {}

  @Get("accounts")
  accounts(@Headers("authorization") authorization?: string) {
    return this.meta.listSellerAccounts(authorization);
  }

  @Post("accounts")
  connect(@Headers("authorization") authorization: string | undefined, @Body() input: ConnectMetaAccountDto) {
    return this.meta.connectSellerAccount(authorization, input);
  }

  @Post("accounts/discover")
  discover(@Headers("authorization") authorization: string | undefined, @Body() input: { accessToken?: string }) {
    return this.meta.discoverSeller(authorization, { accessToken: input?.accessToken ?? "" });
  }

  @Post("oauth/start")
  oauthStart(@Headers("authorization") authorization: string | undefined, @Body() _input: { ownerType?: string }) {
    return this.meta.startOAuth(authorization, "SELLER");
  }

  @Post("accounts/:id/test")
  test(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.meta.testSellerAccount(authorization, id);
  }

  @Patch("accounts/:id")
  update(@Headers("authorization") authorization: string | undefined, @Param("id") id: string, @Body() input: UpdateMetaAccountDto) {
    return this.meta.updateSellerAccount(authorization, id, input);
  }

  @Delete("accounts/:id")
  disconnect(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.meta.disconnectSellerAccount(authorization, id);
  }

  @Get("products")
  products(@Headers("authorization") authorization?: string) {
    return this.meta.sellerProducts(authorization);
  }

  @Get("campaigns")
  campaigns(
    @Headers("authorization") authorization?: string,
    @Query("status") status?: string,
    @Query("approvalStatus") approvalStatus?: string,
  ) {
    return this.meta.listSellerCampaigns(authorization, { status, approvalStatus });
  }

  @Post("campaigns")
  create(@Headers("authorization") authorization: string | undefined, @Body() input: CreateMetaCampaignDto) {
    return this.meta.createCampaign(authorization, input, "SELLER");
  }

  @Patch("campaigns/:id")
  updateCampaign(@Headers("authorization") authorization: string | undefined, @Param("id") id: string, @Body() input: UpdateMetaCampaignDto) {
    return this.meta.updateSellerCampaign(authorization, id, input);
  }

  @Post("campaigns/:id/activate")
  activate(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.meta.activateSellerCampaign(authorization, id);
  }

  @Post("campaigns/:id/pause")
  pause(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.meta.pauseSellerCampaign(authorization, id);
  }

  @Post("campaigns/:id/sync")
  sync(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.meta.syncSellerCampaign(authorization, id);
  }

  @Delete("campaigns/:id")
  remove(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.meta.deleteSellerCampaign(authorization, id);
  }

  @Post("catalog/sync")
  catalog(@Headers("authorization") authorization: string | undefined, @Body() input: { accountId?: string }) {
    return this.meta.syncCatalog(authorization, "SELLER", input?.accountId);
  }
}

@Controller("admin/meta-ads")
export class AdminMetaAdsController {
  constructor(private readonly meta: MetaAdsService) {}

  @Get("overview")
  overview(@Headers("authorization") authorization?: string) {
    return this.meta.adminOverview(authorization);
  }

  @Get("company-account")
  companyAccount(@Headers("authorization") authorization?: string) {
    return this.meta.companyAccount(authorization);
  }

  @Post("company-account")
  connectCompany(@Headers("authorization") authorization: string | undefined, @Body() input: ConnectMetaAccountDto) {
    return this.meta.connectCompanyAccount(authorization, input);
  }

  @Post("company-account/test")
  testCompany(@Headers("authorization") authorization?: string) {
    return this.meta.testCompanyAccount(authorization);
  }

  @Post("oauth/start")
  oauthStart(@Headers("authorization") authorization: string | undefined, @Body() _input: { ownerType?: string }) {
    return this.meta.startOAuth(authorization, "COMPANY");
  }

  @Get("campaigns")
  campaigns(
    @Headers("authorization") authorization?: string,
    @Query("approvalStatus") approvalStatus?: string,
    @Query("ownerType") ownerType?: string,
    @Query("status") status?: string,
  ) {
    return this.meta.adminCampaigns(authorization, { approvalStatus, ownerType, status });
  }

  @Post("campaigns")
  create(@Headers("authorization") authorization: string | undefined, @Body() input: CreateMetaCampaignDto) {
    return this.meta.createCampaign(authorization, input, "COMPANY");
  }

  @Post("campaigns/:id/review")
  review(@Headers("authorization") authorization: string | undefined, @Param("id") id: string, @Body() input: ReviewMetaCampaignDto) {
    return this.meta.adminReview(authorization, id, input);
  }

  @Post("campaigns/:id/activate")
  activate(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.meta.adminSetStatus(authorization, id, "ACTIVE");
  }

  @Post("campaigns/:id/pause")
  pause(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.meta.adminSetStatus(authorization, id, "PAUSED");
  }

  @Post("campaigns/:id/sync")
  sync(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.meta.adminSync(authorization, id);
  }

  @Get("insights")
  insights(@Headers("authorization") authorization?: string, @Query("campaignId") campaignId?: string) {
    return this.meta.adminInsights(authorization, campaignId);
  }

  @Get("roas")
  roas(@Headers("authorization") authorization?: string) {
    return this.meta.adminRoas(authorization);
  }

  @Post("catalog/sync")
  catalog(@Headers("authorization") authorization: string | undefined, @Body() input: { accountId?: string }) {
    return this.meta.syncCatalog(authorization, "COMPANY", input?.accountId);
  }
}

/**
 * Facebook Login callback. Meta redirects the browser here with ?code and
 * ?state. The state row proves which seller or admin started the flow, then
 * the code is exchanged server-side. The browser is sent back to the Ads
 * Center with a short status flag only — never a token.
 */
@Controller("meta-ads/oauth")
export class MetaOAuthController {
  constructor(private readonly meta: MetaAdsService) {}

  @Get("callback")
  async callback(
    @Query("code") code?: string,
    @Query("state") state?: string,
    @Req() _request?: Request,
    @Res() res?: Response,
  ) {
    const webBase = (process.env.ANAN_PUBLIC_WEB_URL || process.env.NEXT_PUBLIC_SITE_URL || "https://anan.com").replace(/\/$/, "");
    try {
      if (!code || !state) throw new Error("Missing Meta login response.");
      const result = await this.meta.handleOAuthCallback({ code, state });
      const target = result.ownerType === "SELLER" ? "/seller/meta-ads" : "/admin/meta-ads";
      res?.redirect(`${webBase}${target}?meta=connected`);
    } catch {
      res?.redirect(`${webBase}/seller/meta-ads?meta=error`);
    }
    return undefined;
  }
}
