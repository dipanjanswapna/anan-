# Documentation index

This index is the map for developers and AI coding agents. Read the root AI context files first; then open only the feature documents relevant to the task.

## AI agent entry points

1. [AI coding rules and repository map](../agents.md)
2. [Canonical product and technical specification](../project_spec.md)
3. [Feature status ledger](../feature_status.md)
4. [Known issues and launch risks](../known_issues.md)
5. [Current session handoff](ai-agent-project-context/handoff.md)
6. [AI feature snapshot](ai-agent-project-context/feature_status.md)

## Architecture and platform

- [Repository structure and ownership map](architecture/repository-map.md)
- [Architecture overview](architecture/overview.md)
- [Scaling and runtime](architecture/scaling-and-runtime.md)
- [Cloudflare integration audit and implementation plan](cloudflare/implementation-plan.md) — Cloudflare DNS/TLS/CDN/WAF/rate limits/Turnstile + R2 storage plan, current R2/upload gaps and phased rollout.
- [Uptime monitoring — Better Stack](observability/uptime-monitoring.md) — live external monitors for the storefront homepage and API readiness, env-driven sync script and alert limits.
- [Error tracking — Sentry](observability/sentry.md) — env-driven API and web error reporting with scrubbing.
- [Transactional email — Resend](platform/email-delivery.md) — one env-driven email provider for verification links, order notices and seller notices.
- [Performance and analytics](analytics/performance-analytics.md) — in-house anonymous storefront traffic, Core Web Vitals and API timings, Admin dashboard at `/admin/analytics`, consent and retention rules.
- [Transactional outbox](architecture/transactional-outbox.md) — enqueue contract, dispatcher with leases/retries/dead letters, registered handlers and Admin operations API.
- [PostgreSQL reliability and performance](database/postgresql-reliability-performance.md)
- [Backup, media-inventory and load drills — owner runbook](operations/drills.md) — guarded restore drill, read-only bucket inventory, bounded load smoke, production local-media preflight (KI-001/KI-002/KI-091).
- [Migration baseline remediation](database/migration-baseline-remediation.md)
- [Prisma migration workflow](database/migration-workflow.md) — create, test, CI drift gate, failed-migration handling, safe deploy and backup verification
- [Docker Compose development](development/docker-compose.md)
- [Production deployment (future)](development/production-deployment.md) — empty production PostgreSQL, server-only secrets, one-time reviewed migrations, environment isolation; not deployed yet
- [Version control workflow](development/version-control.md) — branches, pull requests, CI checks, secret hygiene, undo recipes, owner-only GitHub settings
- [Branching strategy](development/branching-strategy.md) — long-lived and short-lived branches, merge directions, hotfix and release flow
- [Release process](development/release-process.md) — semantic versioning, tagging, GitHub Releases, rollback and what a tag does not back up
- [Shannon AI pentest workflow](security/shannon-pentest.md) — manual GitHub Actions workflow that runs a source-aware pentest against a disposable staging URL; never production

## Feature documentation

- [Customer authentication: email, recovery, devices and 2FA](authentication/customer-auth-email-2fa.md) — signup, email verification, forgot/reset password, 2-device sessions, TOTP 2FA, recovery codes and security alerts
- [Customer auth QA and security gate report](qa/customer-auth-qa-report.md) — automated checks, covered scenarios, gaps and release gate
- [Google One Tap sign-in](authentication/google-one-tap.md) — `/login` and `/signup` Google prompt/button, server-side ID-token verification, session cookie bridge, setup and security rules
- [Roles and admin provisioning](authentication/admin-provisioning.md) — how to tell ADMIN, SELLER and CUSTOMER apart in the database, the secure founder seed, the authorized `admin:create` CLI, admin password sign-in and recovery
- [Dual login and phone verification](authentication/dual-login.md) — one account with email or mobile number plus a password, `ON_SIGNUP` vs `BEFORE_FIRST_PURCHASE`, the server-side checkout gate, identity changes and the password-reset flow
- [OTP verification system](authentication/otp-system.md) — free mock provider for development, BulkSMSBD for production, endpoints, database fields, security rules and troubleshooting
- [Auth hardening and data integrity](authentication/auth-integrity.md) — Argon2id with legacy scrypt verify, fail-closed STAFF/ADMIN second factor, signed single-use email verification, canonical-phone backfill + duplicate report, legacy unverified policy, portal role display and E2E
- [Customer OTP screens](auth/customer-otp.md)
- [Customer sessions](auth/customer-sessions.md)
- [Cart and wishlist](customers/cart-and-wishlist.md)
- [Customer profile and address book](customers/profile-and-address-book.md)
- [Customer account portal](customers/user-portal.md) — `/account` shell, orders, coupons, wallet, loyalty, profile, payments, addresses, account closure
- [COD checkout and orders](commerce/cod-checkout-orders.md)
- [SSLCommerz hosted checkout](payments/sslcommerz-hosted-checkout.md) — sandbox-first online payment, IPN validation and what is still unverified
- [Customer order history](orders/order-history.md) — server-side filter, search, sort, paging and tab counts on `GET /customers/me/orders` plus a customer-safe `history` timeline (allow-listed `OrderEvent` types, internal events hidden) on order detail
- [Automatic order expiry and Admin notifications](orders/automatic-expiry-and-admin-notifications.md)
- [Order cancellation and audit](orders/cancellation-and-audit.md)
- [Customer returns](orders/customer-return-requests.md)
- [Seller return review](orders/seller-return-review.md)
- [Admin returns and disputes](orders/admin-return-dispute-review.md)
- [Seller onboarding](sellers/seller-application.md), [seller products](sellers/seller-product-management.md), [seller orders](sellers/seller-order-management.md)
- [Seller store profiles](sellers/store-profile-system.md) — branded `/stores/<slug>` storefronts, profile/branding, physical and digital catalogues, policies, verification, collections, announcements, review replies, followers and Admin store management
- [Admin seller review](sellers/admin-application-review.md)
- [Product media](media/product-image-management.md)
- [Pricing and promotion engine](commerce/pricing-promotion-engine.md) — one server-side discount engine for physical and digital orders: campaigns, eligibility, promo codes, reservation/redeem/release, coupon wallet, Admin campaign center, audit and abuse signals
- [Time and dates](platform/time-and-dates.md) — the API runs in UTC, users live in Dhaka: one parser for typed dates, one day key for reports
- [Catalogue search and paging](commerce/catalog-search-paging.md) — token search, relevance windows, keyset `cursor` paging so a page never repeats or skips a product, offset `page` kept for old links
- [Delivery charge governance](delivery/delivery-charge-governance.md) — who decides the delivery charge: admin zones/policy/bounds, seller per-store mode, customer per-seller breakdown, defaults and snapshot
- [Cart, checkout and delivery pricing](commerce/cart-checkout-and-delivery.md) — variant-aware cart lines, server-authoritative quotes, per-division per-seller delivery fees with free-delivery thresholds, SSLCommerz entry, idempotent checkout — one server-side discount engine for physical and digital orders: campaigns, eligibility, promo codes, reservation/redeem/release, coupon wallet, Admin campaign center, audit and abuse signals
- [Digital commerce engine](digital/digital-commerce-engine.md) — configurable types/schemas, encrypted code stock, provider adapters and retries, subscriptions, finance ledger, Admin control center and customer delivery
- [Courier tracking](shipping/courier-tracking-and-admin-monitoring.md)
- [Seller address, warehouse, pickup and courier logistics audit (Phase 0), 2026-12-26](seller-address-pickup-logistics-audit.md) — existing `SellerPickupAddress` and booking pickup flow, verified problems (ignored default pickup, no per-order pickup, hard delete, no snapshot, no warehouse/verification/Admin view) and the Phase 0–14 plan
- [Customer address and courier recipient pipeline audit (Phase 1), 2026-12-26](customer-address-courier-audit.md) — existing address model, checkout snapshot, pickup and six-provider mapping, risky fallbacks and wrong-provider IDs, security gaps and the Phase 1–10 plan
- [Paperfly integration audit (P1) + P2/P3 result, 2026-12-26](shipping/paperfly-integration-audit-2026-12-26.md) — existing Paperfly adapter coverage, documented API gaps, exposed key warning, the P1–P12 plan and the P2/P3 adapter fixes + central account
- [RedX Courier integration audit (R1) + R2 result, 2026-12-26](shipping/redx-integration-audit-2026-12-26.md) — what the existing RedX adapter covers, endpoint and database gaps, security findings, the R1–R10 plan and the R2 central account + query-token webhook fix
- [Pathao Courier integration](shipping/pathao-integration.md) — Phase 4 central account, token lifecycle and lock, store sync with separate provider approval, health log; what is not built yet
- [Courier permissions and account resolution](shipping/courier-permissions.md) — global, provider and seller policy switches, seller account approval states, the resolver and its typed refusal codes
- [Delivery system audit and roadmap, 2026-12-25](shipping/delivery-system-audit-2026-12-25.md) — what the courier system does today, the permission/approval/central-account gaps against the delivery brief, and the ten-phase plan
- [Membership and loyalty](../feature_status.md#membership-and-retention)
- [Social Studio](social-studio.md)
- [Social UI/UX guideline](social/ui-ux-guideline.md) — device layouts, shell, composer, mandatory product tagging, dark mode and component map
- [Admin order management](admin/order-management-dashboard.md)
- [Seller finance and settlements](sellers/seller-finance-settlements.md) — delivered-order ledger, commission snapshots, refund adjustments, hold period and Admin payout review
- [Admin console and Seller Centre shells](admin/workspace-shell.md) — separate app identities, route groups, navigation groups and responsive rules
- [Admin UI assistant (OpenUI Gateway)](admin/openui-assistant.md) — Admin-only generative UI chat at `/admin/assistant` with a model picker, persisted OpenUI Cloud threads, mid-stream error display; Gateway runs Autofix in the stream and Automatic Reliability Monitoring
- [Prioritised development roadmap](platform/next-development-roadmap.md) — launch blockers, improvements, growth features and what deliberately waits, derived from the 2026-12-01 feature audit
- [Platform capability registry](platform/capability-registry.md) — DB-driven ledger of live/partial/planned/target capabilities, read by the product page, checkout, Seller Centre and Admin readiness; coverage map and remaining hardcoded rules included
- [Brand guidelines](brand/brand-guidelines.md) — current pink/white retail system (v2, supersedes the purple v1 palette), [UI/UX foundation](web/ui-ux-foundation.md)
- [Catalogue category hierarchy](catalog/category-hierarchy.md) — mother category → category → subcategory model, API contract and consumers
- [Product colour, size, SKU and QR code](catalog/product-variants.md) — variant model, API contract, scannable per-variant QR deep links and limitations
- [Technical SEO](seo/technical-seo.md), [structured data](seo/structured-data.md)

## Which file should I read?

| Task | Start here |
|---|---|
| Understand folders/modules and ownership | [repository map](architecture/repository-map.md) |
| Add an API feature | [agents.md](../agents.md), [API README](../apps/api/README.md), then the owning feature doc |
| Add a page/component | [Web README](../apps/web/README.md), [UI/UX foundation](web/ui-ux-foundation.md) |
| Change Prisma schema | [agents.md](../agents.md), [database reliability](database/postgresql-reliability-performance.md), then feature doc |
| Change Docker/local runtime | [Docker guide](development/docker-compose.md) |
| Run an AI pentest on staging | [Shannon pentest workflow](security/shannon-pentest.md) |
| Open a pull request, commit or release | [Contributing](../CONTRIBUTING.md), [version control](development/version-control.md), [release process](development/release-process.md) |
| Change social media processing | [worker README](../services/social-media-worker/README.md), [Social Studio](social-studio.md) |
| Plan scaling/deployment | [scaling architecture](architecture/scaling-and-runtime.md), [known issues](../known_issues.md) |

If code and docs disagree, inspect current `main` source, migrations and CI. Correct the docs in the same PR; do not copy stale chat handoffs as facts.
