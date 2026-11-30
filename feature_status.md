# ANAN — Feature status ledger

> Updated 2026-11-30. “Merged” means code is on main; it does not mean production deployment, provider setup, production migration execution or UAT is complete. Verify live GitHub state before using this snapshot for a later session.

## Repository snapshot

- Repository: `dipanjanswapna/anan-`
- Main HEAD when this document was prepared: `da5fed117c001950eb6ea14d03d8bb8d80fa5533`
- Stack: pnpm 10, Node 22+, Next.js 15/React 19, NestJS 10, PostgreSQL 16, Prisma 6, Python/FastAPI media worker.
- Active work: outbox dispatcher increment on top of the transactional outbox foundation (dispatch loop, handler registry, `ORDER_PLACED` producer/handler, Admin operations API). CI evidence for this increment is not recorded here; run the repository CI and record the exact head SHA before merge. Re-check live GitHub state before relying on this snapshot.

## Status vocabulary

- **Merged foundation:** code is on main; integration/deployment may remain incomplete.
- **Partial:** only a subset or first-stage workflow exists.
- **Planned:** product decision exists; implementation not verified.
- **Not verified:** no reliable evidence of execution in target environment.
- **Blocked:** named dependency prevents safe progress.

## Current feature map

| Domain | Current state | Notes / evidence |
|---|---|---|
| Public storefront/catalog | Merged foundation + brand v2 restyle (uncommitted) | Next App Router home, product/category/deal/store/help pages; API catalog filters and approved-only visibility. Local restyle: pink/white brand system across storefront and Social Studio shell, square category tiles, image-only 16:5 hero, square compact product cards, 3:4 PDP gallery with delivery postcode check, 250px filter sidebar + mobile SORT/FILTER sheets, mega menu and mobile drawer. Visual behaviour not click-through tested. |
| Product colour/size variants | Local increment (uncommitted) | `ProductVariant` (colour × size, unique SKU and barcode, stock) and `ProductImage.colorName`, migration `20261129213000_product_variants`. PDP shows colour swatches, colour-filtered gallery, size pills and a dedicated identity card with SKU plus a server-rendered QR code per variant that deep-links to `?colour=&size=` (the `qrcode` SVG replaces the earlier decorative barcode drawing; `barcode` stays a seller/ops field). Cart still keys on product, not variant; no seller/Admin variant editor. |
| Catalogue hierarchy | Merged foundation + local increment (uncommitted) | Three-level Category tree (`parentId`, `sortOrder`, migration `20261129200000_category_hierarchy`), depth-first tree API with aggregated counts, descendant-aware product filtering, seeded 47-node tree (Fashion → Men → Punjabi). No Admin category CRUD. |
| Customer auth | Partial + local demo increment (uncommitted) | OTP request/verify issues a 30-day `anan_session` cookie through the web proxy; role-aware login for customer/Admin/seller. Local `POST /auth/demo` (+ `/api/auth/demo`) signs in the seeded demo accounts for development and is refused in production unless `DEMO_LOGIN_ENABLED=true`. Real SMS provider configuration and full production security operations not verified. |
| Seller onboarding | Merged foundation | Public application + Admin review; approval required before seller privileges. Uncommitted increment: Seller Centre now runs in its own workspace shell (`/seller/(console)` route group) with a white 252px grouped sidebar, mobile drawer, dashboard quick actions, dedicated `/seller/returns` page and a dedicated seller sign-in layout. |
| Platform capability registry | Local increment (uncommitted) | `PlatformCapability`, `SupportSlaTarget` and `LaunchPhase` models, migration `20261129230000_platform_capabilities`, `GET /platform`, `GET /admin/platform` with live queue counts and audited `PATCH /admin/platform/capabilities/:key`. 25 seeded capabilities cover approval, verification, account-only checkout, COD vs planned bKash/Nagad/SSLCommerz, parent/child orders, 24h acceptance, seller fulfilment and manual tracking, returns/refund limits, earnings release, commission model, catalogue approval, loyalty earn ৳100 rule, coupons/redemption, Social Studio limits, staff 2FA, legal/privacy, support targets and launch path. The product page, checkout, seller dashboard and Admin readiness read it. Migration replayed and seed run against local PostgreSQL; public/admin read and audited capability update verified by HTTP smoke tests. Coverage is partial: 11 of the 25 seeded capabilities have a consumer. The product page reads 5 keys, checkout reads the 4 payment rows, and the Seller Centre reads 5 keys (2 shared with the product page). The coverage map and the pages that still hardcode platform rules are recorded in `docs/platform/capability-registry.md` and `known_issues.md`. Browser click-through is not recorded. |
| Admin console shell | Local increment (uncommitted) | `/admin/(console)` route group renders inside a charcoal 252px sidebar workspace with its own topbar, mobile drawer, grouped navigation, redesigned operations overview and admin-only sign-in layout. Console pages no longer duplicate page-level navigation. Typecheck and `next build` pass; browser click-through is not recorded. |
| Seller products | Merged foundation + local Product Studio increment (uncommitted) | Full Product Studio on the seller create/edit pages and a new `/admin/products/new` authoring screen share one builder: basic info, pricing, inventory, media link, colour × size variants, size chart, specifications, shipping and SEO. Server automation adds an 8-digit product code, `ANAN-…` variant SKUs, 13-digit barcodes and per-variant QR. Editing a live listing's shopper-facing content returns it to `PENDING_APPROVAL` and pauses the public page; stock-only edits stay live and are logged in `ProductChangeLog`. Admin review adds `SUSPENDED` and Admin-authored listings (image auto-approved on upload). API typecheck, `nest build`, web typecheck and `next build` pass; an HTTP end-to-end run of seller → image → submit → Admin approve → public PDP → edit/re-approve → suspend/restore → Admin-created product passed. Browser click-through of the new screens is not recorded. See `docs/sellers/seller-product-management.md`. |
| Product reviews | Local increment (uncommitted) | `ProductReview` model with verified-purchase-only creation (requires a `DELIVERED` seller order), one review per customer per product, rating summary + distribution on the PDP, and Admin hide/publish moderation with audit log. Seeded or invented ratings are never created. Public list/eligibility/create and Admin moderation endpoints verified by HTTP; a signed-in non-buyer is refused with 403. |
| Digital commerce | Local advanced increment (uncommitted) | `digital` Nest module with six seeded categories, configurable product types and JSON input schemas, plans with selling price/supplier cost/term, encrypted code stock, supplier routes, digital orders/fulfilment/events, provider adapter and retry worker. Four delivery modes (`CODE_POOL` atomic claim with `SKIP LOCKED`, `INSTANT_DOWNLOAD`, `MANUAL`, `PROVIDER_API`), server-side mark-paid, retry, manual delivery and refund with audit events. Recurring subscriptions store consent, expiry, verified renewals and cancellation; finance records immutable `SALE`/`REFUND` ledger entries with cost snapshots. Admin control center at `/admin/digital` now has Fulfilment, Catalogue & codes, Product types, Suppliers, Subscriptions and Finance & ledger plus per-plan cost/margin editing; customer `/digital/subscriptions` shows terms and renewal history. Three migrations applied locally; both E2E scripts pass (26/26 and 22/22 with a mock supplier), API typecheck/`nest build`, web typecheck and `next build` pass. No payment gateway, provider callback signature endpoint, automatic charging or seller authoring. Browser click-through not recorded. See `docs/digital/digital-commerce-engine.md`. |
| Product media | Partial + local driver increment (uncommitted) | S3 presigned upload and Admin review foundation; without S3 credentials the local driver stores browser-downscaled base64 images under `apps/api/.media`, serves them at `/media/*` and the storefront proxies `/api/media/*`. Malware scanning, EXIF stripping and production CDN remain. |
| Cart/wishlist/checkout | Partial | Customer commerce flows and COD checkout exist; online payments and shipping price engine are absent. |
| Customer account portal | Local increment (uncommitted) | `/account` rebuilt as a 1080px two-column portal (240px grouped sidebar ≥1024px, stacked tiles with back arrow below) with Overview, Orders & Returns (search, status/time filters, thumbnails, stepper, browser-generated invoice), Coupons, App Wallet, Loyalty Points, Profile, Saved Cards/Payment Methods, Addresses (480px modal) and Delete Account. New `Coupon` and `WalletTransaction` models, migration `20261129220000_customer_coupons_wallet`, `GET /customers/me/coupons`, `GET /customers/me/wallet` (balance derived from the ledger) and soft `DELETE /customers/me`. Checkout redemption, wallet top-ups and saved cards are not implemented and the UI says so. |
| Orders | Merged foundation | Parent/child orders, seller acceptance and expiry/cancellation foundation, audit/notifications. |
| Returns/refunds | Partial | Customer request, seller review and Admin review; no automated payment refund or finance ledger. |
| Shipping | Partial | Shipment/tracking records; live courier integration/webhooks not verified. |
| Membership/loyalty | Merged foundation (PR #49) | Points accrue for delivered eligible merchandise subtotal; tier dashboard. Redemption, expiry and refund/return clawbacks not implemented. |
| Admin membership segments | Merged foundation (PR #50) | ALL/AT_RISK/DORMANT reporting and API authorization. Inactivity uses loyalty account update timestamps, not proven last-login/order timestamps. |
| Admin membership dashboard | Merged foundation (PR #51) | Tier metrics, inactivity filters, customer table and pagination. |
| Social Studio | Merged foundation + local reels/explore increment (uncommitted) | Creator profiles, single-media posts, feed, follow/like/comment/save, reports/blocks, notifications and Admin moderation; local increment adds Reels feed, Explore ranking, post detail, per-play view/share counters, creator analytics views/shares and an Instagram-style responsive web UI. Local bug-fix pass: single-avatar post header with verified line, comment sheet scroll lock/auto-focus/correct counts, per-reel pause state with correct Play/Pause icon, signed-out like/save notices, brand token and 4px radius sweep across social surfaces. Safety/operations and production media delivery remain incomplete. |
| Social media worker | Merged foundation | Quarantine-only scanning/normalization/transcoding service; production AWS setup and human moderation remain. |
| Horizontal runtime | Merged foundation (PR #53) | PostgreSQL advisory lock around bounded seller-order expiry sweep; liveness endpoint; scaling runbook. No production orchestration/load test. |
| Durable event outbox | Merged foundation + dispatcher increment | PostgreSQL event schema/migration, transactional enqueue, `FOR UPDATE SKIP LOCKED` dispatcher with leases/backoff/dead letters, handler registry, `ORDER_PLACED` handler writing an Admin notification, and Admin inspect/replay API. At-least-once delivery only; no external provider handler yet. |
| Online payments | Planned | bKash/Nagad/SSLCommerz and webhook reconciliation absent. |
| Finance/payouts | Planned | No automated seller payout/settlement. |
| Coupons/promotions | Planned | Not implemented as an end-to-end system. |
| Production deployment | Not verified | No verified production ECS/RDS/CloudFront, secret manager, backups or restore exercise. |

## Main architecture

- `apps/web`: Next.js storefront, customer/seller/Admin pages and server-side same-origin proxies.
- `apps/api`: NestJS modular monolith with auth, catalog, customers, health, sellers and social-studio modules.
- `apps/api/prisma`: canonical schema and append-only migration chain.
- `services/social-media-worker`: isolated FastAPI media processing worker.
- `docs`: architecture, feature contracts, operations and AI context.

Read [docs/architecture/repository-map.md](docs/architecture/repository-map.md) for physical file ownership and shared-file hotspots.

## Important implementation semantics

- Loyalty: 1 point per full ৳100 of eligible delivered merchandise value; shipping excluded. Tier thresholds: Bronze ৳0, Silver ৳5,000, Gold ৳15,000, Platinum ৳30,000. Redemption and return/refund clawbacks are not connected.
- Admin retention segments: inactivity windows are based on `LoyaltyAccount.updatedAt`; do not describe as last login or last purchase without changing the query semantics.
- Expiry scheduler: PR #53 adds PostgreSQL transaction-scoped advisory locking and processes bounded batches to avoid every API replica running the same sweep.
- Social media: worker only processes quarantine objects. Successful processing does not constitute human moderation approval. 18+ is disabled pending real age assurance.
- Docker Compose is local development only and uses `prisma db push`; production must use reviewed migrations.

## Current PRs and CI evidence

- PR #53, `feat(platform): harden runtime for horizontal scaling`, merged. Merge commit: `bf824351cfa64232303cf607d614e022d92848cf`. CI run `46252291265` completed successfully (Prisma migration replay/schema checks, API tests/build, storefront, Compose and container/worker checks).
- PR #49 membership, #50 Admin membership segments, #51 Admin membership dashboard, #53 runtime foundation and the outbox foundation are merged. Re-check live PR/main before relying on this historical snapshot.
- Outbox dispatcher increment (this branch): API typecheck and the full Jest suite pass locally. PostgreSQL integration tests for claim SQL, lease reclaim and retry recovery are not written yet, and no exact-head CI run is recorded here.
- Social reels/explore increment (this branch, uncommitted): migrations replayed from an empty local PostgreSQL 19 database with zero schema drift, `prisma db seed` succeeded, API typecheck and Jest (8 suites / 38 tests) pass, web typecheck passes, and 45 API end-to-end checks against the local API pass (catalog, feed, reels, explore, detail, view/share, likes/saves/comments, checkout → outbox → Admin notification, seller fulfilment, memberships). Browser interaction, visual review and exact-head CI are not recorded.

## Recommended next sequence

1. Add PostgreSQL integration tests for the outbox: atomic domain write + enqueue rollback, concurrent claim isolation, expired-lease reclaim, retry backoff and dead-letter replay.
2. Migrate one low-risk external side effect at a time (SMS/email delivery, courier events) to outbox handlers with provider idempotency keys.
3. Add authorization/ownership/concurrency integration tests for order, return, loyalty and Admin operations.
4. Complete media quarantine retention, private origin controls, cleanup and operational moderation workflow.
5. Choose production provider/infrastructure and implement release/migration/backup/observability procedures before launch.

## Update protocol

Every feature PR updates this ledger, `known_issues.md` and the relevant feature docs. Record PR, commit, exact-head CI evidence, migration state and provider/deployment actions separately. Never mark production-ready from CI alone.
