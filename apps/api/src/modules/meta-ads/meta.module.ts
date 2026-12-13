import { AuthModule } from "../auth/auth.module";
import { Module } from "@nestjs/common";
import { AdminMetaAdsController, MetaOAuthController, SellerMetaAdsController } from "./meta.controller";
import { MetaAdsService } from "./meta-ads.service";
import { MetaConversionsService } from "./meta-conversions.service";
import { MetaConversionsWorker } from "./workers/meta-conversions.worker";
import { MetaInsightsWorker } from "./workers/meta-insights.worker";

/**
 * Anan Meta Ads Center: seller-owned ad accounts, the ANAN company account,
 * admin campaign review and monitoring, Insights sync, Catalog sync and
 * server-side Conversions API events. PrismaModule is global, so no import
 * is needed here.
 */
@Module({
  imports: [AuthModule],
  controllers: [SellerMetaAdsController, AdminMetaAdsController, MetaOAuthController],
  providers: [MetaAdsService, MetaConversionsService, MetaConversionsWorker, MetaInsightsWorker],
  exports: [MetaAdsService, MetaConversionsService],
})
export class MetaAdsModule {}
