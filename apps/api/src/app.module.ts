import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import * as Joi from "joi";
import { PrismaModule } from "./database/prisma.module";
import { HealthModule } from "./modules/health/health.module";
import { IncidentModule } from "./modules/incidents/incident.module";
import { RecoveryModule } from "./modules/recovery/recovery.module";
import { CustomersModule } from "./modules/customers/customers.module";
import { SellersModule } from "./modules/sellers/sellers.module";
import { AdminToolsModule } from "./modules/admin-tools/admin-tools.module";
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
import { PaymentsModule } from "./modules/payments/payments.module";
import { PreOrderModule } from "./modules/preorder/preorder.module";
import { DeliveryModule } from "./modules/delivery/delivery.module";
import { CommissionModule } from "./modules/commission/commission.module";
import { MetaAdsModule } from "./modules/meta-ads/meta.module";
import { MediaModule } from "./modules/media/media.module";
import { AnalyticsModule } from "./modules/analytics/analytics.module";
import { PanelModule } from "./modules/panel/panel.module";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema: Joi.object({
        NODE_ENV: Joi.string().valid("development", "test", "production").default("development"),
        PORT: Joi.number().port().default(4000),
        ORDER_EXPIRY_POLL_INTERVAL_MS: Joi.number().integer().min(1000).max(3600000).default(60000),
        // Loyalty points expire 24 months after they are earned; the sweep
        // runs every six hours and is safe across API replicas.
        LOYALTY_EXPIRY_MONTHS: Joi.number().integer().min(1).max(120).default(24),
        LOYALTY_EXPIRY_INTERVAL_MS: Joi.number().integer().min(60000).max(86400000).default(21600000),
        SELLER_SETTLEMENT_HOLD_DAYS: Joi.number().integer().min(0).max(90).default(7),
        RETURN_REQUEST_WINDOW_DAYS: Joi.number().integer().min(1).max(30).default(7),
        CORS_ORIGINS: Joi.string().default("http://localhost:3000"),
        DATABASE_URL: Joi.string().uri({ scheme: ["postgres", "postgresql"] }).when("NODE_ENV", {
          is: "production",
          // Production must never silently fall back to a local development
          // database: the API would either connect to nothing or to the
          // wrong data. Require the real value and refuse to start without it.
          then: Joi.required(),
          otherwise: Joi.string().uri({ scheme: ["postgres", "postgresql"] }).default(
            "postgresql://anan:anan_local_dev@localhost:5432/anan_dev?schema=public",
          ),
        }),
        OTP_HASH_SECRET: Joi.string().min(32).when("NODE_ENV", {
          is: "production",
          then: Joi.required(),
          otherwise: Joi.optional(),
        }),
        // Authentication rate limiting (PostgreSQL-backed, safe across replicas).
        AUTH_RATE_LIMIT_ENABLED: Joi.boolean().truthy("true").falsy("false").default(true),
        AUTH_RATE_LIMIT_WINDOW_MS: Joi.number().integer().min(60000).max(3600000).default(900000),
        AUTH_OTP_REQUEST_IP_LIMIT: Joi.number().integer().min(1).max(10000).default(10),
        AUTH_OTP_REQUEST_PHONE_LIMIT: Joi.number().integer().min(1).max(1000).default(6),
        AUTH_OTP_REQUEST_PURPOSE_LIMIT: Joi.number().integer().min(1).max(1000).default(3),
        AUTH_OTP_VERIFY_IP_LIMIT: Joi.number().integer().min(1).max(10000).default(20),
        AUTH_OTP_MAX_ATTEMPTS: Joi.number().integer().min(1).max(100).default(5),
        AUTH_PASSWORD_LOGIN_IP_LIMIT: Joi.number().integer().min(1).max(10000).default(60),
        AUTH_PASSWORD_SIGNUP_IP_LIMIT: Joi.number().integer().min(1).max(10000).default(20),
        AUTH_PASSWORD_RESET_IP_LIMIT: Joi.number().integer().min(1).max(10000).default(20),
        AUTH_ADMIN_LOGIN_IP_LIMIT: Joi.number().integer().min(1).max(10000).default(10),
        // Global API rate limits (per IP, per 15-min window) used by the
        // in-memory middleware in main.ts (one budget per API process, no
        // database query per request). Raised via env in CI/E2E only.
        API_GENERAL_IP_LIMIT: Joi.number().integer().min(1).max(100000).default(200),
        API_AUTH_IP_LIMIT: Joi.number().integer().min(1).max(100000).default(20),
        // Ordinary JSON/urlencoded request body cap. Upload routes have their
        // own larger limits in upload-limits.ts (KI-076).
        API_BODY_LIMIT: Joi.string().pattern(/^\d+(?:kb|mb)$/i).default("1mb"),
        // Maximum upload bodies in flight per API process (1-64). Extra
        // uploads answer 503 before the body is read.
        API_UPLOAD_MAX_CONCURRENCY: Joi.number().integer().min(1).max(64).default(4),
        // One-time founder bootstrap. Both values are read only by the seed;
        // they are never printed. A super admin may then be added via CLI.
        INITIAL_ADMIN_EMAIL: Joi.string().allow("").max(254).optional(),
        INITIAL_ADMIN_PASSWORD: Joi.string().allow("").max(200).optional(),
        ALLOW_INITIAL_ADMIN_SEED: Joi.string().valid("true", "false").optional(),
        // Client-IP trust policy: both must be set before X-Forwarded-For is read.
        AUTH_TRUSTED_PROXY_CIDRS: Joi.string().allow("").optional(),
        AUTH_TRUSTED_PROXY_HOPS: Joi.number().integer().min(0).max(10).default(0),
        OTP_DELIVERY_URL: Joi.string().uri().optional(),
        OTP_DELIVERY_TOKEN: Joi.string().optional(),
        // OTP delivery switch. `mock` is free and stays in process; it is
        // refused outright when NODE_ENV=production. `auto` uses real
        // credentials when present and the mock otherwise (outside production).
        OTP_PROVIDER: Joi.string().when("NODE_ENV", {
          is: "production",
          then: Joi.string().valid("bulksmsbd", "generic", "none", "auto").default("auto"),
          otherwise: Joi.string().valid("mock", "bulksmsbd", "generic", "none", "auto").default("auto"),
        }),
        OTP_EXPIRY_SECONDS: Joi.number().integer().min(60).max(1800).default(300),
        OTP_RESEND_COOLDOWN_SECONDS: Joi.number().integer().min(30).max(600).default(60),
        OTP_MAX_ATTEMPTS: Joi.number().integer().min(1).max(100).optional(),
        OTP_MOCK_FIXED_CODE: Joi.string().allow("").pattern(/^\d{6}$/).optional(),
        OTP_MOCK_ALLOWED_PHONES: Joi.string().allow("").optional(),
        // BulkSMSBD (bulksmsbd.net) OTP delivery. Both values must be present;
        // BulkSMSBD wins over the generic adapter when both are configured.
        // Transactional email delivery. `auto` picks Resend when RESEND_API_KEY
        // and EMAIL_FROM are set, then SMTP, else stays unconfigured.
        EMAIL_PROVIDER: Joi.string().valid("auto", "resend", "smtp", "mock", "none").default("auto"),
        RESEND_API_KEY: Joi.string().allow("").optional(),
        RESEND_API_URL: Joi.string().allow("").uri({ scheme: ["https"] }).optional(),
        EMAIL_FROM: Joi.string().allow("").max(200).optional(),
        SMTP_HOST: Joi.string().allow("").optional(),
        SMTP_PORT: Joi.number().port().optional(),
        SMTP_SECURE: Joi.string().valid("true", "false").optional(),
        SMTP_USER: Joi.string().allow("").optional(),
        SMTP_PASS: Joi.string().allow("").optional(),
        SMTP_FROM: Joi.string().allow("").max(200).optional(),
        BULKSMSBD_API_KEY: Joi.string().allow("").optional(),
        BULKSMSBD_SENDER_ID: Joi.string().allow("").max(60).optional(),
        BULKSMSBD_API_URL: Joi.string().allow("").uri({ scheme: ["http", "https"] }).optional(),
        AWS_REGION: Joi.string().allow("").optional(),
        AWS_S3_BUCKET: Joi.string().allow("").optional(),
        S3_ENDPOINT_URL: Joi.string().allow("").uri({ scheme: ["http", "https"] }).optional(),
        // Private-bucket split (KI-091): chat/CMS/social-quarantine objects.
        // Unset = shared AWS_S3_BUCKET exactly as before; credentials/region shared.
        PRIVATE_S3_BUCKET: Joi.string().allow("").optional(),
        PRIVATE_S3_ENDPOINT_URL: Joi.string().allow("").uri({ scheme: ["http", "https"] }).optional(),
        AWS_ACCESS_KEY_ID: Joi.string().allow("").optional(),
        AWS_SECRET_ACCESS_KEY: Joi.string().allow("").optional(),
        AWS_SESSION_TOKEN: Joi.string().allow("").optional(),
        MEDIA_PUBLIC_BASE_URL: Joi.string().allow("").uri({ scheme: ["http", "https"] }).optional(),
        SUPABASE_URL: Joi.string().allow("").uri({ scheme: ["http", "https"] }).optional(),
        SUPABASE_SERVICE_ROLE_KEY: Joi.string().allow("").optional(),
        SUPABASE_SECRET_KEY: Joi.string().allow("").optional(),
        SUPABASE_MEDIA_BUCKET: Joi.string().allow("").optional(),
        SUPABASE_PRIVATE_MEDIA_BUCKET: Joi.string().allow("").optional(),
        SOCIAL_MEDIA_WORKER_URL: Joi.string().allow("").uri({ scheme: ["http", "https"] }).optional(),
        SOCIAL_MEDIA_WORKER_TOKEN: Joi.string().allow("").optional(),
        ANAN_ADMIN_TOOLS_URL: Joi.string().allow("").uri({ scheme: ["http", "https"] }).optional(),
        ANAN_ADMIN_TOOLS_TOKEN: Joi.string().allow("").optional(),
        OUTBOX_DISPATCHER_ENABLED: Joi.boolean().truthy("true").falsy("false").default(true),
        OUTBOX_POLL_INTERVAL_MS: Joi.number().integer().min(1000).max(3600000).default(5000),
        OUTBOX_BATCH_SIZE: Joi.number().integer().min(1).max(500).default(25),
        OUTBOX_LEASE_MS: Joi.number().integer().min(10000).max(3600000).default(120000),
        OUTBOX_MAX_ATTEMPTS: Joi.number().integer().min(1).max(50).default(8),
        DIGITAL_CODE_SECRET: Joi.string().min(32).optional(),
        DIGITAL_PROVIDER_TIMEOUT_MS: Joi.number().integer().min(1000).max(30000).optional(),
        DIGITAL_PROVIDER_MAX_ATTEMPTS: Joi.number().integer().min(1).max(10).optional(),
        DIGITAL_CLAIM_LEASE_MS: Joi.number().integer().min(10000).max(900000).optional(),
        DIGITAL_RETRY_INTERVAL_MS: Joi.number().integer().min(5000).max(900000).optional(),
        DIGITAL_RETRY_ENABLED: Joi.string().valid("true", "false").optional(),
        PROMOTION_RESERVATION_TTL_HOURS: Joi.number().integer().min(1).max(8760).optional(),
        PROMOTION_RESERVATION_INTERVAL_MS: Joi.number().integer().min(60000).max(3600000).optional(),
        PROMOTION_RESERVATION_WORKER: Joi.string().valid("true", "false").optional(),
        OTP_VERIFICATION_POLICY: Joi.string().valid("ON_SIGNUP", "BEFORE_FIRST_PURCHASE").optional(),
        MEDIA_LOCAL_DIR: Joi.string().allow("").optional(),
        // SSLCommerz hosted checkout. Sandbox is the default and live mode is
        // refused outside production inside the payment client.
        SSLCOMMERZ_STORE_ID: Joi.string().allow("").max(60).optional(),
        SSLCOMMERZ_STORE_PASSWORD: Joi.string().allow("").max(60).optional(),
        SSLCOMMERZ_IS_LIVE: Joi.string().valid("true", "false").default("false"),
        SSLCOMMERZ_API_TIMEOUT_MS: Joi.number().integer().min(2000).max(30000).default(12000),
        // Shared secret for the Android SMS forwarder (PayTrace SxR / bKash
        // Sync). When empty, the mobile money webhook stays closed.
        MFS_WEBHOOK_SECRET: Joi.string().allow("").max(200).optional(),
        // An unpaid mobile money order is cancelled after this window and its
        // reserved stock goes back on sale. Cash on delivery is never expired.
        MFS_PAYMENT_WINDOW_MINUTES: Joi.number().integer().min(5).max(1440).default(60),
        // Public origins used for success/fail/cancel redirects and the IPN URL.
        ANAN_PUBLIC_WEB_URL: Joi.string().allow("").uri({ scheme: ["http", "https"] }).optional(),
        ANAN_PUBLIC_API_URL: Joi.string().allow("").uri({ scheme: ["http", "https"] }).optional(),
        // RouteXpress courier credentials. Empty means that courier stays off.
        STEADFAST_API_KEY: Joi.string().allow("").optional(),
        STEADFAST_API_SECRET: Joi.string().allow("").optional(),
        STEADFAST_WEBHOOK_SECRET: Joi.string().allow("").max(200).optional(),
        PATHAO_API_KEY: Joi.string().allow("").optional(),
        PATHAO_API_SECRET: Joi.string().allow("").optional(),
        PATHAO_USERNAME: Joi.string().allow("").optional(),
        PATHAO_PASSWORD: Joi.string().allow("").optional(),
        PATHAO_WEBHOOK_INTEGRATION_SECRET: Joi.string().allow("").max(200).optional(),
        REDX_API_KEY: Joi.string().allow("").optional(),
        REDX_ENVIRONMENT: Joi.string().valid("production", "development").default("production"),
        REDX_WEBHOOK_ACCESS_TOKEN: Joi.string().allow("").max(200).optional(),
        CARRYBEE_CLIENT_ID: Joi.string().allow("").optional(),
        CARRYBEE_CLIENT_SECRET: Joi.string().allow("").optional(),
        CARRYBEE_CLIENT_CONTEXT: Joi.string().allow("").optional(),
        CARRYBEE_ENVIRONMENT: Joi.string().valid("production", "sandbox").default("sandbox"),
        CARRYBEE_WEBHOOK_SECRET: Joi.string().allow("").max(200).optional(),
        PAPERFLY_USERNAME: Joi.string().allow("").optional(),
        PAPERFLY_PASSWORD: Joi.string().allow("").optional(),
        PAPERFLY_API_KEY: Joi.string().allow("").optional(),
        PAPERFLY_WEBHOOK_SECRET: Joi.string().allow("").max(200).optional(),
        ECOURIER_API_KEY: Joi.string().allow("").optional(),
        ECOURIER_API_SECRET: Joi.string().allow("").optional(),
        ECOURIER_USER_ID: Joi.string().allow("").optional(),
        ECOURIER_ENVIRONMENT: Joi.string().valid("production", "sandbox").default("sandbox"),
        // Meta Ads Center (facebook-nodejs-business-sdk). Empty values keep
        // Meta off: sellers can still paste a token, and no campaign pushes.
        META_APP_ID: Joi.string().allow("").max(60).optional(),
        META_APP_SECRET: Joi.string().allow("").max(200).optional(),
        META_GRAPH_VERSION: Joi.string().allow("").max(20).optional(),
        META_PIXEL_ID: Joi.string().allow("").max(60).optional(),
        META_TEST_EVENT_CODE: Joi.string().allow("").max(200).optional(),
        META_COMPANY_ACCESS_TOKEN: Joi.string().allow("").max(2000).optional(),
        META_COMPANY_AD_ACCOUNT_ID: Joi.string().allow("").max(60).optional(),
        META_COMPANY_PAGE_ID: Joi.string().allow("").max(60).optional(),
        META_COMPANY_PAGE_ACCESS_TOKEN: Joi.string().allow("").max(2000).optional(),
        META_COMPANY_CATALOG_ID: Joi.string().allow("").max(60).optional(),
        META_OAUTH_REDIRECT_URI: Joi.string().allow("").uri({ scheme: ["http", "https"] }).optional(),
        META_CREDENTIAL_SECRET: Joi.string().min(32).optional(),
        META_CONVERSIONS_WORKER: Joi.string().valid("true", "false", "0").optional(),
        META_CONVERSIONS_POLL_INTERVAL_MS: Joi.number().integer().min(1000).max(3600000).optional(),
        // In-house performance and analytics system. Flush buffered counters
        // on an interval, keep daily rows for the retention window.
        ANALYTICS_ENABLED: Joi.boolean().truthy("true").falsy("false").default(true),
        // KI-042 creator commission: OFF by default; the owner has not
        // decided a rate or payout route. Enabling only records a
        // not-payable amount on the attribution row.
        SOCIAL_CREATOR_COMMISSION_ENABLED: Joi.boolean().truthy("true").falsy("false").default(false),
        SOCIAL_CREATOR_COMMISSION_RATE_BPS: Joi.number().integer().min(0).max(5000).default(0),
        SOCIAL_ATTRIBUTION_TOKEN_TTL_DAYS: Joi.number().integer().min(1).max(90).default(7),
        ANALYTICS_FLUSH_INTERVAL_MS: Joi.number().integer().min(5000).max(300000).default(30000),
        ANALYTICS_RETENTION_DAYS: Joi.number().integer().min(7).max(365).default(90),
        // Google One Tap sign-in. Empty keeps the Google button hidden and the
        // endpoint answers 503 instead of accepting unverifiable tokens.
        GOOGLE_CLIENT_ID: Joi.string().allow("").max(200).optional(),
        // Sentry error tracking. Empty keeps reporting off; no other setup key
        // is needed because source maps are not uploaded from this process.
        SENTRY_DSN: Joi.string().allow("").max(500).optional(),
        SENTRY_ENVIRONMENT: Joi.string().allow("").max(60).optional(),
        SENTRY_RELEASE: Joi.string().allow("").max(120).optional(),
        SENTRY_TRACES_SAMPLE_RATE: Joi.string().allow("").max(10).optional(),
      }),
    }),
    PrismaModule,
    HealthModule,
    IncidentModule,
    RecoveryModule,
    CustomersModule,
    SellersModule,
    AdminToolsModule,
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
    PaymentsModule,
    DeliveryModule,
    PreOrderModule,
    CommissionModule,
    MetaAdsModule,
    MediaModule,
    AnalyticsModule,
    PanelModule,
  ],
})
export class AppModule {}
