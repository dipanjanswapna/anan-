import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import * as Joi from "joi";
import { PrismaModule } from "./database/prisma.module";
import { HealthModule } from "./modules/health/health.module";
import { CustomersModule } from "./modules/customers/customers.module";
import { SellersModule } from "./modules/sellers/sellers.module";
import { ReviewsModule } from "./modules/reviews/reviews.module";
import { CatalogModule } from "./modules/catalog/catalog.module";
import { CategoriesModule } from "./modules/categories/categories.module";
import { AuthModule } from "./modules/auth/auth.module";
import { SocialStudioModule } from "./modules/social-studio/social-studio.module";
import { OutboxModule } from "./modules/outbox/outbox.module";
import { PlatformModule } from "./modules/platform/platform.module";
import { DigitalModule } from "./modules/digital/digital.module";
import { PromotionsModule } from "./modules/promotions/promotions.module";
import { StoresModule } from "./modules/stores/stores.module";
import { FinanceModule } from "./modules/finance/finance.module";
import { ChatModule } from "./modules/chat/chat.module";
import { CmsModule } from "./modules/cms/cms.module";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema: Joi.object({
        NODE_ENV: Joi.string().valid("development", "test", "production").default("development"),
        PORT: Joi.number().port().default(4000),
        ORDER_EXPIRY_POLL_INTERVAL_MS: Joi.number().integer().min(10000).max(3600000).default(60000),
        SELLER_SETTLEMENT_HOLD_DAYS: Joi.number().integer().min(0).max(90).default(7),
        RETURN_REQUEST_WINDOW_DAYS: Joi.number().integer().min(1).max(30).default(7),
        CORS_ORIGINS: Joi.string().default("http://localhost:3000"),
        DATABASE_URL: Joi.string().uri({ scheme: ["postgres", "postgresql"] }).default(
          "postgresql://anan:anan_local_dev@localhost:5432/anan_dev?schema=public",
        ),
        OTP_HASH_SECRET: Joi.string().min(32).when("NODE_ENV", {
          is: "production",
          then: Joi.required(),
          otherwise: Joi.optional(),
        }),
        OTP_DELIVERY_URL: Joi.string().uri().optional(),
        OTP_DELIVERY_TOKEN: Joi.string().optional(),
        AWS_REGION: Joi.string().allow("").optional(),
        AWS_S3_BUCKET: Joi.string().allow("").optional(),
        AWS_ACCESS_KEY_ID: Joi.string().allow("").optional(),
        AWS_SECRET_ACCESS_KEY: Joi.string().allow("").optional(),
        AWS_SESSION_TOKEN: Joi.string().allow("").optional(),
        MEDIA_PUBLIC_BASE_URL: Joi.string().allow("").uri({ scheme: ["http", "https"] }).optional(),
        SOCIAL_MEDIA_WORKER_URL: Joi.string().allow("").uri({ scheme: ["http", "https"] }).optional(),
        SOCIAL_MEDIA_WORKER_TOKEN: Joi.string().allow("").optional(),
        OUTBOX_DISPATCHER_ENABLED: Joi.boolean().truthy("true").falsy("false").default(true),
        OUTBOX_POLL_INTERVAL_MS: Joi.number().integer().min(1000).max(3600000).default(5000),
        OUTBOX_BATCH_SIZE: Joi.number().integer().min(1).max(500).default(25),
        OUTBOX_LEASE_MS: Joi.number().integer().min(10000).max(3600000).default(120000),
        OUTBOX_MAX_ATTEMPTS: Joi.number().integer().min(1).max(50).default(8),
        DIGITAL_CODE_SECRET: Joi.string().min(32).optional(),
        DIGITAL_PROVIDER_TIMEOUT_MS: Joi.number().integer().min(1000).max(30000).optional(),
        DIGITAL_PROVIDER_MAX_ATTEMPTS: Joi.number().integer().min(1).max(10).optional(),
        DIGITAL_RETRY_INTERVAL_MS: Joi.number().integer().min(5000).max(900000).optional(),
        DIGITAL_RETRY_ENABLED: Joi.string().valid("true", "false").optional(),
      }),
    }),
    PrismaModule,
    HealthModule,
    CustomersModule,
    SellersModule,
    ReviewsModule,
    CatalogModule,
    CategoriesModule,
    AuthModule,
    SocialStudioModule,
    OutboxModule,
    PlatformModule,
    PromotionsModule,
    StoresModule,
    FinanceModule,
    DigitalModule,
    ChatModule,
    CmsModule,
  ],
})
export class AppModule {}
