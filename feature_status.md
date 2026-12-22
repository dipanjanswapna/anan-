# ANAN — Feature status ledger

- Multiple return requests per seller order (2026-12-22, this branch): migration `20261230000000_multiple_return_requests` drops the one-to-one unique index on `ReturnRequest.sellerOrderId` and adds an index; Prisma relation is now `SellerOrder.returnRequests ReturnRequest[]`. `requestReturn` tracks claimed units across non-rejected requests, refuses over-return, replays an identical open request, and frees units after rejection. Customer order detail returns `returnRequests` plus the legacy newest `returnRequest`; order history returned filter, admin refund cap/coupon release and delivery shipment views use the list. Proof: `multiple-return-requests.spec.ts` 6 tests; API `tsc --noEmit` 0. Migration not applied to a real database yet.

- Order dead-code cleanup and parent aggregation fix (2026-12-22, this branch): `SellerOrderExpiryWorker` now calls `syncParentOrderStatus` instead of writing the old "PROCESSING whenever a sibling is accepted" rule, so an expiry on a mixed order yields `PARTIALLY_COMPLETED` / `PARTIALLY_SHIPPED` / `CANCELLED` from the central aggregator (proof: `seller-order-expiry.worker.spec.ts` 5 tests). Admin orders web proxy now accepts `PARTIALLY_SHIPPED` and `PARTIALLY_COMPLETED` (previously returned 400 for those filters) and the Admin orders list has a `PENDING_ADMIN_CONFIRMATION` filter. Removed dead code: unauthenticated hardcoded `seller/permissions` controller + service + spec and the unreferenced `SellerProductImages` component (seller media uses `MediaStudio`). Checks: API `tsc --noEmit` 0, web `tsc --noEmit` 0.

- Order management lifecycle engine (2026-12-21, this branch): central parent status aggregator `apps/api/src/database/order-lifecycle.ts` (`syncParentOrderStatus`) derives the parent Order from all SellerOrders; new `OrderStatus` values `PARTIALLY_SHIPPED` and `PARTIALLY_COMPLETED` (migration `20261228000000_order_lifecycle_returns`). Seller cancel/accept/reject and delivery status changes no longer write the parent directly. Shipment transition engine `apps/api/src/modules/delivery/shipment-lifecycle.ts` enforces allowed moves (LABEL_CREATED → PICKED_UP → IN_TRANSIT → OUT_FOR_DELIVERY → DELIVERED / DELIVERY_FAILED → reattempt / RETURNED; terminal DELIVERED/RETURNED) and blocks a seller from marking a parcel DELIVERED by hand, so Finance ledger and loyalty points are credited only from courier webhook, authenticated rider confirmation or Admin override paths. SellerOrder stores `deliveryVerifiedAt`/`deliveryProofSource`. Courier webhook delivery no longer marks COD as PAID (only verified cash collection does); rider COD mismatch keeps the order unpaid. Customer can partially cancel selected pending seller sub-orders (`POST /customers/me/orders/:id/cancel` with `sellerOrderIds`) or individual item quantities (`items: [{ orderItemId, quantity }]`, migration `20261229000000_item_quantity_cancel`, `OrderItem.cancelledQuantity`); only the cancelled units restore stock, seller order and order totals are re-priced from the snapshotted lines, and a seller order closes when its active quantity reaches zero. Item-quantity cancel has a customer UI control on each waiting line in `/orders` (quantity input + Cancel qty / Cancel item). Customer returns are now item-wise: `ReturnItem` rows (orderItemId, quantity, server-computed refundAmountPaisa) and `ReturnRequest.estimatedRefundPaisa`; a rejected request can be reopened once, an open request is replayed. UI: partial order statuses shown in customer order list/detail, admin order filters, seller dashboard has separate Processing / Ready to ship / Shipped / Delivered / Cancelled / Return requests / delayed counts; customer list has a per-store cancel button for multi-seller orders. Order history filters include the partial statuses. Admin override delivery API exists (`POST /admin/delivery/shipments/override`) with an Admin UI form in Delivery → Finance report → Multi-vendor shipment detail (`admin-delivery-ops.tsx`, web proxy `/api/admin/delivery/shipments/override`); refused-path tests in `admin-override-security.spec.ts`. Multiple return requests per seller order are now supported (migration `20261230000000_multiple_return_requests`). Not built yet: automated gateway refund confirmation/reconciliation, courier booking webhooks, Admin order workspace refactor (KI-099).

- Admin tools live deployment (2026-12-21): Python service deployed on Render `anan-admin-tools` (`srv-dckp6cd6e07s73cvvo4g`, Singapore, free, health `/health/live`); live checks: `/health/live` 200 (`queueBackend: memory`), token-protected `/health/ready` 200, background image job queued→done (300px image inspected), `/jobs/stats` worker alive, `/analyze/quality` 200 with version/evidence, `/moderate/image` 200 via Cloudflare Workers AI `@cf/qwen/qwen3.8-27b` (safe verdict parsed). `anan-api` deploy `dep-dckp6iec6qcc73dfima0` live with migration `20261227000000_admin_tool_runs`, `ANAN_ADMIN_TOOLS_URL` and shared token set; `/api/v1/admin/tools/system-health` returns 401 without a session (route exists). Redis shared queue code is ready but `REDIS_URL` is not set yet, so jobs still use the single-process memory queue (KI-098).

- Admin tools full web integration (2026-12-21, this branch): new Prisma model `AdminToolRun` + append-only migration `20261227000000_admin_tool_runs` saves every tool run (tool, product, admin user, service/model version, analysis time, latency, status, result/error). NestJS `/admin/tools/*` now accepts `productId` (loads the product from the DB), fills duplicate/recommendation candidates from live listings, fills review intelligence from live products, fills bulk-import categories from the DB, saves success and failure runs, records background image jobs and copies their finished result/failure onto the row, adds `GET /admin/tools/history`, and adds a 24-hour performance summary (runs, failures, average latency, image processing failures) to `/admin/tools/system-health`. New Admin page `/admin/tools` (sidebar Marketplace → "AI tools") has tabs for System health, Product analysis (quality, duplicate, price, SEO, inventory, seller listing, recommendations), Bulk import (CSV paste), Image tools (background inspect/moderate jobs with polling), Review intelligence and History. Review workspace AI tools tab now uses `productId`, calls the duplicate detector and links to the full console. Web proxy `/api/admin/tools/history`. API `tsc --noEmit` 0, `nest build` 0; web `tsc --noEmit` 0, `next build` 0; Python pytest 11/11. Not verified: migration on a real database, deployed Python service, signed-in browser check (KI-098).

- Admin tools background worker + queue monitoring (2026-12-21, this branch): Python `ImageJobQueue` worker thread with `POST /jobs/image`, `GET /jobs/{jobId}` and `GET /jobs/stats`; NestJS proxies `POST /admin/tools/jobs/image`, `GET /admin/tools/jobs/stats`, `GET /admin/tools/jobs/:jobId`; web proxies under `/api/admin/tools/jobs`; `/admin/tools/system-health` now sends the service token to the Python health check (it previously got 401) and adds `backgroundQueue` (depth, failed count, worker state, recent failures). Python pytest 11/11 pass; API `tsc --noEmit` 0, `nest build` 0; web `tsc --noEmit` 0, `next build` 0. Not verified: deployed Python service (not hosted on Render yet), vision provider key, multi-worker/Redis durable queue (KI-098).

- Default reviewer auto-assignment (2026-12-21, this branch): product submission now reads `product.review.settings` and auto-assigns the configured default reviewer (assignedReviewerId/assignedAt) when set. API tsc 0, nest build 0, product-version.spec.ts 11/11.
- Suspended product archive action (2026-12-21, this branch): added `ARCHIVE` review action for suspended products (sets status ARCHIVED) with reason-required dialog and button in the Review Workspace; added `ARCHIVE` to `REVIEW_ACTIONS`. API tsc 0, nest build 0, web tsc 0, next build 0.
- Field-level highlighting extended (2026-12-21, this branch): ProductBuilder now highlights inputs across all sections (name BN, short/descriptions, tags, keywords, pricing, stock, shipping, SEO, type, visibility) when a matching review item field is flagged, in addition to the previously covered name/brand/description/price. Web tsc 0, next build 0.
- Seller suspension response (2026-12-21, this branch): added `POST /sellers/me/products/:productId/suspension-response` (ownership-checked, updates the latest open suspension's sellerResponse) with web proxy and a response textarea in the seller suspended-product banner. API tsc 0, nest build 0, web tsc 0, next build 0.
- Admin reviewer notification automation (2026-12-21, this branch): seller product submission now creates an `AdminNotification` (type `PRODUCT_SUBMITTED`) so reviewers see pending listings in the admin notifications bell. API tsc 0, nest build 0.
- Review analytics & suspension management (2026-12-21, this branch): enhanced `GET /admin/products/analytics/review` with average review time, approval rate, resubmission rate, per-reviewer performance (reviewed count + avg time) and per-reviewer pending workload; updated `/admin/products/analytics` page to display them. Added suspension record editing in the Review Workspace "Suspension" tab (reason, seller response, corrective action, evidence, internal notes) via the existing `PATCH /admin/products/:id/suspensions/:sid` endpoint. API tsc 0, nest build 0, web tsc 0, next build 0.

- Crop support for media (2026-12-21, this branch): added a "Crop" button in Media Studio with aspect-ratio options (1:1, 4:3, 16:9, 3:4, 9:16) that center-crops and re-uploads the picture. Web tsc 0, next build 0.
- Field-level highlighting on resubmit (2026-12-21, this branch): seller product editor fetches open review items and passes flagged field names to ProductBuilder, which highlights matching inputs (name, brand, description, price) with an amber ring. Web tsc 0, next build 0.

- Notification automation (2026-12-21, this branch): product review actions now create a `SellerNotification` for the owning seller (approved, changes requested, rejected, suspended, restored) with the review message. API tsc 0, nest build 0.

- Review settings & analytics (2026-12-21, this branch): added `GET/PATCH /admin/products/settings/review` (PlatformPolicy-backed review policy: review required, auto-publish, bulk approval, default reviewer; self-approval prevention always on) with web proxy + `/admin/products/settings` page; added `GET /admin/products/analytics/review` (counts by status, open review items, assigned products) with web proxy + `/admin/products/analytics` page. API tsc 0, nest build 0, web tsc 0, next build 0.

- Suspended product management (2026-12-21, this branch): added `ProductSuspension` model + migration `20261225000000_product_suspension` (reason, previous status, suspended by/at, seller response, corrective action, evidence, internal notes, reinstatement). Suspend/restore now create/update suspension records; new admin endpoints `GET/PATCH /admin/products/:id/suspensions`; web proxy; Review Workspace gains a "Suspension" tab showing suspension details. API tsc 0, nest build 0, web tsc 0, next build 0, product-version.spec.ts 11/11.

- Product review tooling integration (2026-12-21, this branch): added NestJS `AdminToolsModule` with authenticated `/admin/tools/*` proxy endpoints (quality, duplicate, price, seo, bulk-validate, inspect-image) to the Python service, web proxies, an "AI tools" tab in the Review Workspace, and a seller-side review feedback panel showing open review items on the product editor. API tsc 0, nest build 0, web tsc 0, next build 0.

- Python internal admin tools service (2026-12-21, this branch): new `services/anan-admin-tools/` FastAPI service (token-authenticated, no direct DB access) providing `/analyze/quality`, `/analyze/duplicate`, `/analyze/price`, `/analyze/seo`, `/validate/bulk-import`, `/inspect/image` + `/inspect/image/upload`. Includes deterministic quality scoring, risk flags, similarity/SKU/barcode duplicate checks, price/discount anomaly checks, SEO checks, bulk import validation with duplicate detection, and image inspection (dimensions, blur, aspect ratio, dominant colors, perceptual hash). 7 tests pass. Docs in README.

- Product review moderation workspace (2026-12-21, this branch): added Review Workspace page `/admin/products/[productId]/review` with 3-panel layout (section navigation: Overview, Basic, Category, Variants, Media, Pricing, Inventory, Shipping, SEO, Seller, Quality & risk, Change history), reviewer actions (Approve/Request changes/Reject/Suspend/Restore), open review items panel, quality score panel, risk flags, reviewer assignment (assignedReviewerId/assignedAt/priority/dueAt on Product + migration 20261224000000, assign-reviewer endpoint, quality endpoint with deterministic score + risk detection), advanced admin list filters (seller, category, price range, sort, SKU search) and Review workspace link. API tsc 0, nest build 0, web tsc 0, next build 0, product-version.spec.ts 11/11.

- Product review moderation foundation (2026-12-20, this branch): added self-approval prevention (Product.createdByUserId tracks the creator; Admin review blocks APPROVE when the reviewer is the creator), field-level review feedback (new ProductReviewItem model + migration 20261223000000_product_review_moderation; REQUEST_CHANGES creates items, APPROVE resolves them, seller resubmit resolves open items), review items API (GET/POST resolve for Admin, GET for seller) with web proxies, and admin-products UI now shows open review items and supports REQUEST_CHANGES vs REJECT. API tsc 0, nest build 0, web tsc 0, next build 0, product-version.spec.ts 11/11.

- Product Studio Media Studio + section order (2026-12-20, this branch): section order is now Basic info → Category → Variants → Media Studio → Pricing → Inventory → Shipping → SEO & publishing; numbered step buttons are clickable and horizontally scrollable on every screen, and the live public card preview sits beside the editor from `lg` up. New shared `apps/web/src/components/media-studio.tsx` (Seller create/edit, Admin create/edit) has Main & Gallery, Colour Images and Video tabs, drag-and-drop multi-upload, first valid picture = default, Set as Default, alt-text edit, move earlier/later, assign colour gallery, Replace, Rotate 90°, Delete, and uploads before any draft save. New Prisma model `ProductMediaUpload` + append-only migration `20261222000000_product_media_staging` stages pre-draft uploads under an owner user + workspace token (owner-scoped seller/Admin routes `…/product-media`); `SellerProductsService.createOnBehalfOf` moves staged rows onto the new draft in the create transaction (`mediaToken` on the create body) and canonicalises colour names against the saved variants. Existing image PATCH now supports `primary`, `alt`, `colour`, `move`; image cap raised to 20; default-picture requirement added to seller submit and Admin approve/restore; colour-tagged pictures can be optional. Customer gallery: colour switch shows that colour's gallery or falls back to the default picture; desktop shows default-first main image + thumbnail strip + fullscreen lightbox, mobile keeps swipe. Duplicate-name detection: seller/Admin `GET …/products/duplicates` (case-insensitive, same seller, non-archived) with a warning in Basic info. Empty-category pages now tell "no categories exist yet, Admin → Categories" instead of blaming a stopped API and use `cache: no-store`. Proof: API `prisma validate` + `tsc --noEmit` 0, `nest build` 0; web `tsc --noEmit` 0, ESLint 0 errors (6 pre-existing `<img>` warnings), `next build` 0; `product-version.spec.ts` 11/11 (adds duplicate detection, staged-media attach and default-picture validation tests), `product-studio.test.ts` 10/10. Stale staging rows/files are swept by `MediaSweepService` (staged keys count as referenced; rows older than 7 days are dropped on apply). Step buttons are one horizontally scrollable row on every screen; preview/readiness sit beside the editor from `lg`. Not verified: signed-in browser click-through, real upload/staging round-trip, crop (only Rotate 90° built), customer mobile device check. Crop remains (KI-097).

- Product version history + restore (2026-12-20, this branch): new Prisma model `ProductVersion` (productId, version, action, actorRole, actorUserId, snapshot JSONB, changed JSONB, createdAt; unique `(productId, version)`, cascade delete with the product) and append-only migration `20261221000000_product_version_history` (unapplied here). `SellerProductsService` records a version on create, update/resubmit, submit, archive, restore, publish, version restore and Admin review (`recordVersion`, product row locked `FOR UPDATE` before allocating the next version), and adds `GET/POST /sellers/me/products/:productId/versions[/:version/restore]` and Admin `GET/POST /admin/products/:productId/versions[/:version/restore]` (Admin requires `CATALOG_MANAGE`). `product-versions.ts` holds the JSON-safe snapshot reader, diff and a snapshot sanitiser that re-validates types, lengths, prices and the variant table before a restore; restore re-checks the active subcategory chain, pricing, required category attributes, variant SKU/barcode uniqueness and ordered-variant removal. A seller restore on an `APPROVED` listing moves it to `PENDING_APPROVAL`; an Admin restore keeps the status. Stock is not rolled back: an existing colour/size keeps current stock. Web: new `ProductVersions` panel in the Seller Centre editor and Admin product editor (version, action, actor, time, changed fields, Restore with confirm); seller proxy now also routes `changelog`, `versions` and version restore, plus new Admin version proxies. Tests: `apps/api/src/modules/sellers/product-version.spec.ts` 8/8 (create/update versions and changed fields, history listing with actor, cross-seller refusal, lifecycle versions, seller restore pauses a live listing, stock preservation and ordered-variant refusal, invalid/unknown/corrupted refusals, inactive category refusal, Admin permission refusal + Admin review version + Admin restore keeps status). Later proof is recorded in KI-096. Remaining from the wider brief: AI assistant, background removal/image quality AI, duplicate-product detection, bulk import, scheduling (KI-095).

- Product Studio brand UI pass (2026-12-20): `apps/web/src/components/product-builder.tsx` (shared by seller create/edit, Admin create and Admin edit) now follows the brand v2 guidelines and uses an eight-step workspace instead of one long form: Basic info, Category & attributes, Media Studio, Variants, Pricing, Inventory, Shipping & policies, SEO & publishing. It adds a step rail/tabs, completion header, live product-card preview, listing-readiness checklist, deterministic smart checks, search-snippet preview, private margin estimate, and moves the seller picture uploader into the Media step (Admin edit keeps its Product pictures panel below the studio). Catalog tree filtering/attributes, server validation, payload fields, product code/SKU automation and the approval workflow are unchanged. `apps/web/src/lib/product-studio.ts` holds pure readiness/slug/variant helpers with `product-studio.test.ts` 10/10 passing. Proof: web `tsc --noEmit` 0, ESLint 0 errors on changed files (3 pre-existing `<img>` warnings), `next build` 0; dev server rendered `/seller/products/new` HTTP 200 before its client auth redirect. Not verified: signed-in visual/browser click-through (seller login required), real API save round-trip, mobile device check. Not built from the wider brief: AI assistant, background removal/image quality AI, duplicate-product detection, bulk import, scheduling, review/version history for products (KI-095).

- Category Management: products are now assigned only to subcategories (level 3). `SellerProductsService.requireActiveCategory` rejects mother categories and mid-level categories and verifies the full active ancestor chain. Product builder UI removed the "use category itself" option and now requires a subcategory selection. Docs updated in `docs/catalog/category-hierarchy.md` and `apps/web/src/lib/category-tree.ts`.
- Category Impact Preview (P0): added `GET /admin/categories/:id/impact` endpoint in `CategoriesService.impact()` that computes, from the current database state, the number of directly attached and descendant products, child categories, attributes, and whether the category can be safely deleted. Admin UI adds an "Impact" button on each category row that opens a modal showing the summary and a grid of counts, plus a safe-to-delete indicator.
- Bulk Category Management (P0): added `POST /admin/categories/bulk` endpoint with `BulkCategoryActionDto` (activate/deactivate/archive) that applies to selected categories and their descendants in a single transaction with one audit entry. Admin UI adds row checkboxes, a selection toolbar with Activate/Deactivate/Archive/Clear actions. Typechecks and builds pass.
- Admin Category List controls (search/filter/sort/pagination) + bulk reorder: `PATCH /admin/categories/reorder` takes `ReorderCategoryDto` (`ids: string[]`) in the desired order and `CategoriesService.reorder()` rewrites `sortOrder` within each parent group (selected ids follow the given order, the rest keep their relative order) with one audit entry. Admin UI (`admin-categories.tsx`) adds search by English/Bangla name or slug, filters by parent, level and status (active/inactive/archived), sorting by name, product count or sort order with direction, 20-row pagination, and a Reorder button in the bulk toolbar. API `tsc --noEmit` 0 errors, `nest build` 0, web `tsc --noEmit` 0, `next build` 0.
- Category Version History + Undo/Restore (P0): new Prisma model `CategoryVersion` (categoryId, version, action, actorUserId, snapshot JSONB, changed JSONB, createdAt; unique `(categoryId, version)`) with migration `20261220180000_category_version_history` (unapplied here). `CategoriesService` records a snapshot version on create, update, activate/deactivate, archive, restore, bulk actions, reorder/move and version restore; it adds `GET /admin/categories/:id/versions` and `POST /admin/categories/:id/versions/:version/restore` (re-validates parent, depth, cycle, slug/name uniqueness and rewrites slug redirect, then writes an audit entry). Admin UI adds a History button per row and a modal listing versions with actor, time, changed fields, and a Restore button. Safety: `addVersion` locks the category row (`SELECT … FOR UPDATE`) so concurrent mutations cannot collide on the version number; restore sanitizes snapshot field types and lengths, rejects a bad archive date, forces archived snapshots inactive, and cascades hide/archive to descendants (recording their versions). Tests: `categories-version.spec.ts` 12 passing (create/update/deactivate versioning, history listing and permission refusal, restore validation, slug conflict, cycle, depth 4, archived/inactive cascade, corrupted snapshot). API `tsc` 0, `nest build` 0, web `tsc` 0, `next build` 0. Not verified: migration replay on a real database, browser click-through, concurrency against real PostgreSQL.

- Admin step-up authentication (2026-12-20): added `AdminStepUpService` (HMAC-signed 10-minute step-up token after re-authentication), `POST /auth/admin/step-up`, `AdminStepUpGuard` (`X-Admin-Step-Up` header) and 5 passing unit tests. Enforcement wired into refund review and payout review; web clients accept password or two-factor/recovery code (Google-only). Guard enforcement tests (3) added. Recovery codes are spent on use. New-device alerts use a composite IP + user agent fingerprint and send an email. Suspicious-login guard adds account lockout, distributed-attack and credential-stuffing detection. AuthIdentityLog gained a `userAgent` column (migration 20261220130000). Remaining: browser/production verification and live email delivery proof (KI-093). Suspicious-login detection covered by 4 new unit tests. Docs: `docs/authentication/admin-step-up.md`.

> Updated 2026-12-18 (Supabase PostgreSQL live connection and Prisma directUrl verified, KI-010). Earlier 2026-12-15: banner/privacy pass; streaming direct image upload wired and base64 direct upload path removed; load-test script fixed; browser upload checked against a stub API; Admin product editor added; web route/link audit run; product picture default/remove controls added; manual Shannon AI pentest workflow added; Admin OpenUI Gateway assistant added; security review and production hardening completed with remaining risks registered; open audit items registered). `known_issues.md` (KI-001…KI-086) is the source of truth; this ledger must agree with it. “Merged” means code is on main; it does not mean production deployment, provider setup, production migration execution or UAT is complete. Verify live GitHub state before using this snapshot for a later session.

## Repository snapshot (2026-12-19 update)

- Google One Tap identity hardening: added `User.googleSub` (unique) column with migration `20261219220000_customer_google_identity`; Google One Tap service now records the Google `sub` on account creation and first link, preventing one Google account from linking to two ANAN accounts. Safe linking email sent when Google is first linked to an existing password account.
- Set ANAN Password: `POST /auth/password/set` lets Google-only accounts create their first password (no current password needed); web proxy and security center UI added. Security email sent on password creation.
- Identity management: `GET /auth/identities` lists linked sign-in methods; `POST /auth/identities/google/unlink` removes Google identity with policy (refused when it is the only sign-in method). Web proxy and security center UI added.
- Security emails: added `sendPasswordCreated`, `sendGoogleLinked`, `sendGoogleUnlinked` to AuthEmailsService.
- All typechecks (API + web) and builds pass; auth specs 18/18 pass.

## Repository snapshot

- Customer authentication email-first pass (2026-12-19, branch `fix/cls-optimization`): customer signup now requires email and sends welcome + signed verification email; no SMS OTP on customer signup/login/recovery. Forgot password sends a hash-only single-use 30-minute email link with generic anti-enumeration answer, 60-second cooldown and IP rate limit; reset revokes all sessions and keeps 2FA. Customer TOTP 2FA (Google Authenticator) can be enabled after email verification + password re-auth, with QR/manual key, one-time recovery codes, disable, regenerate, five-attempt login challenge and `POST /auth/login/mfa`; Google sign-in uses the same 2FA and session policy. Customer sessions cap at 2 active devices with oldest-session revocation behind a per-user advisory lock; `/account/security` adds change password, 2FA setup, active devices, login activity and email verification; `/forgot-password`, `/reset-password`, `/verify-email` pages added; `/login` and `/signup` show email/mobile, remember-device, show/hide password, strength meter, confirm password and forgot-password link. New migration `20261219210000_customer_auth_email_security` adds `PasswordResetToken` and `AdminMfaChallenge.rememberDevice`; schema adds the relation; AuthModule registers `AuthEmailsService`, `CustomerTotpService`, `CustomerTotpController`; CustomersModule imports AuthModule. Proof: new spec `customer-auth-system.spec.ts` 7/7, full API Jest 22 suites / 97 tests, API + web `tsc --noEmit` 0, web ESLint changed files 0, web `next build` 0. Live proof (2026-12-19, Render deploy `dep-dcjfa4dbedkc73fdq790` on commit `5fe98bb`): migration applied; live signup 500 traced to an unbound `prisma.$transaction` call in `session-issue.ts`, fixed in `5fe98bb`; after redeploy live checks passed for signup/duplicate/weak/wrong password, device A/B/C limit with oldest token 401, 6 concurrent logins leaving exactly 2 active sessions, unlinked mobile 401, generic forgot-password, reset/old-password/reuse/session-revocation, TOTP begin/confirm/regenerate, 2FA challenge and expired code, recovery login and replay refusal, disable 2FA, logout current and revoke-others, brute-force 429, login history, and Vercel pages `/login`, `/signup`, `/forgot-password`, `/reset-password`, `/verify-email`, `/account/security` all 200. Temporary QA rows were cleaned (0 QA users/sessions/reset/verification/MFA rows). **Still blocked:** Render logs report `email provider is not configured`, so `verificationEmailSent` is false and real inbox delivery/valid signed verification link cannot be tested; live Google sign-in also not tested. Docs: `docs/authentication/customer-auth-email-2fa.md`, `docs/qa/customer-auth-qa-report.md`. Register: KI-094.

- In-form media upload fix (2026-12-19, branch `fix/cls-optimization`): the 503 "Media service unavailable" error came from the Next.js media proxy routes forwarding a stream body without `duplex: "half"`, so fetch threw before reaching the API. Both `/api/media/assets` proxies now stream with `duplex: "half"` and forward `content-length`; the upload routes are added to `UPLOAD_ROUTES`; a seller-only `POST /api/v1/sellers/me/store/upload` endpoint plus web proxy `/api/seller/store/upload` was added for seller logo/banner uploads (the admin media endpoint stays admin-only). Proof: API `tsc --noEmit` 0, web `tsc --noEmit` 0, API Jest 18 suites / 75 tests pass. Render deploy `dep-dcjcrlmq1p3s7380jsbg` live on commit `8725192` (both API upload routes now answer 401 without auth instead of 404); Vercel deploy `dpl_4ZSVH6ZoTUgCFSk9MBjpK9fEKo8e` READY/PROMOTED (both web proxies answer 401 without a session instead of 503). Live end-to-end test (2026-12-19, temporary test users removed afterwards): admin PNG upload via `/api/media/assets/upload` returned 201, stored 362781 bytes, and the downloaded file matched the original SHA-256 byte for byte with `content-type: image/png` and immutable cache; seller upload via `/api/seller/store/upload` returned 201 with owner `SELLER_STORE`, downloaded bytes matched SHA-256, and the admin media endpoint refused the seller with 403; unauthenticated uploads returned 401; bad type and missing alt text returned 409; archive/restore worked; delete with a usage row returned 409, and delete after removing usage returned 200, removed the DB row and the URL answered 404. Known gap: Render has no R2/S3 environment variables and Cloudflare R2 is not enabled in the Cloudflare account (`10042`), so uploads fall back to the ephemeral local `.media` folder and are lost on redeploy/restart until `AWS_REGION`, `AWS_S3_BUCKET`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `S3_ENDPOINT_URL` and `MEDIA_PUBLIC_BASE_URL` are set. Verified via the live web proxy with temporary DB sessions; not a browser UI click-through. Durable storage follow-up (2026-12-19): Cloudflare R2 is still disabled in the Cloudflare account (`10042`), so a Supabase Storage driver was added (driver order S3/R2 → Supabase Storage → local) and the public bucket `anan-public-media` was created in the Supabase project; `SUPABASE_URL` and `SUPABASE_MEDIA_BUCKET` are set on Render, and the API is deployed live (`dep-dcjd4ass728c73d6osv0`). Product-image stream uploads also move bytes to remote storage through the shared sweep service. Remaining: Render needs the secret `SUPABASE_SERVICE_ROLE_KEY` (or `SUPABASE_SECRET_KEY`) before uploads leave the ephemeral disk; Supabase Storage upload/delete is not yet verified live. Register: KI-091.

- CLS layout pass (2026-12-19, branch `fix/cls-optimization`): the site-wide announcement bar now keeps a fixed minimum height (`min-h-[52px]` mobile, `min-h-[36px]` from `sm`) before the announcement loads, so the page below does not shift when the bar arrives; the hero carousel slide wrapper keeps the 16:5 ratio (`aspect-[16/5]`) on every slide, so slide changes do not change the banner height; the hero indicator dots now scale with transform instead of changing width; the products loading skeleton card image now uses `aspect-square`, matching the real product card image container; CMS banner, hero, category, social-highlight and blog images now carry intrinsic `width`/`height` and `decoding="async"`. Proof: web `tsc --noEmit` 0, web ESLint on changed files 0 errors (1 pre-existing `no-img-element` warning in `hero-carousel.tsx`), web `next build` compiled and generated 114 pages (build lint step printed `ESLint: Cannot convert undefined or null to object`, non-fatal in this environment). Not verified: browser-measured CLS on real pages (no browser in this workspace), Playwright e2e rerun.
- Vercel Speed Insights component (2026-12-19, branch `fix/cls-optimization`): added `@vercel/speed-insights` `^2.1.1` to `apps/web` dependencies; `RootLayout` imports `SpeedInsights` from `@vercel/speed-insights/next` and renders `<SpeedInsights />` in the root layout body, so Vercel collects Real Experience Score / CLS data after deployment.
- Flexible admin authentication and 2FA policy (2026-12-18): admin sign-in now supports email/password and approved Google accounts (`POST /auth/admin/google`, browser bridge `/api/auth/admin/google`). 2FA is off by default for every admin account. Super Admin, full-access ADMIN, and STAFF with finance/payment/staff/session/platform permissions may not turn 2FA off after it is enabled; other STAFF may turn it on or off from `/admin/security`. A challenge is issued only when an account has actually enrolled TOTP or has a verified phone with SMS enabled; otherwise password/Google sign-in succeeds directly. `AdminTotpService` exposes policy status, blocks disable for mandatory accounts, supports password or Google-only re-authentication, and sends admin security notifications. No schema migration was added; existing User, AdminMfaChallenge, CustomerSession, AdminAuditLog and AuthIdentityLog tables are reused. `AdminTotpService` exposes policy status, blocks disable for mandatory accounts, supports password or Google-only re-authentication, and sends admin security notifications. No schema migration was added; existing User, AdminMfaChallenge, CustomerSession, AdminAuditLog and AuthIdentityLog tables are reused. Proof: API Jest 18 suites / 78 tests pass, API `tsc --noEmit` 0, web `tsc --noEmit` 0, web `next build` 0. Not verified: real Google admin sign-in, step-up authentication for refunds/payouts/role changes, new-device alerts and suspicious-login extra verification. Docs: `docs/authentication/admin-auth-2fa.md`. Register: KI-093.

- Admin SMS OTP switch (2026-12-18): `PlatformPolicy` key `auth.sms_otp` (default OFF) is editable at Admin console → Platform → "SMS OTP sign-in and verification" with `AUTH_SMS_OTP_UPDATED` audit logging and `PLATFORM_MANAGE` permission; ON is refused until an SMS provider is configured. When OFF, SMS sign-in/sign-up links and SMS password reset are hidden, phone sign-up signs in immediately, SMS verification endpoints return 503, the checkout phone gate requires a saved number but skips SMS verification, and account security hides the SMS panel. Password sign-in and Google One Tap still work. Proof: `sms-otp-policy.spec.ts`, `phone-change-passwordless.spec.ts`, full API Jest 18 suites / 78 tests, API + web `tsc --noEmit` 0, web `next build` 0. Not verified: live SMS delivery and ON toggle in production (`OTP_PROVIDER=none` until BulkSMSBD credentials are added). Register: `known_issues.md` "Resolved in the 2026-12-18 SMS switch pass"; docs: `docs/authentication/dual-login.md`.

- Customer login phone + shared-IP rate limit pass (2026-12-18): Google-only (passwordless) customers can add a mobile number from Account → Account security; `changePhone` requires the password only when the account has one, and the new number stays unverified until SMS confirmation. `/api/account/me` returns `hasPassword`. Production Render raises `API_AUTH_IP_LIMIT` to 2000 and the shared per-IP OTP/password counters so the Vercel proxy egress address no longer locks every visitor out with `429 Too many requests. Please try again later.` Proof: `phone-change-passwordless.spec.ts` 2 tests, API + web `tsc --noEmit` 0, web `next build` 0. Not verified: live SMS delivery — Render `OTP_PROVIDER=none`; live OTP request returns `503 Phone verification is not configured yet.` until BulkSMSBD credentials are set and `OTP_PROVIDER=bulksmsbd` is deployed. Register: `known_issues.md` "Resolved in the 2026-12-18 customer login pass"; docs: `docs/authentication/dual-login.md`, `docs/auth/rate-limiting.md`.

- Cloudflare integration audit and plan (2026-12-18): audited DNS/TLS/CDN/WAF/rate-limit/Turnstile/R2 gap against the current repository. Key findings: Cloudflare R2 is not enabled in the connected account; zone API token is invalid; 0 Turnstile widgets; product-image signed uploads hardcode the AWS host; admin product uploads, seller store media, CMS media and chat attachments are local-disk-only; worker/API preview are AWS-host-only; CSP lacks Turnstile origins. No runtime code changed. Plan: `docs/cloudflare/implementation-plan.md`; registers KI-091 (R2/upload gaps) and KI-092 (edge security/DNS/Turnstile).
- Restored security regression tests (2026-12-18): the demo cleanup commit (`8ba7798`) had deleted every API spec, including tests for real money/stock/session/MFA fixes. Restored 11 specs: 9 race/idempotency specs (order cancel vs payment, duplicate checkout replay, stock restore, coupon release, payout vs refund, COD payout reconciliation, courier webhook replay, OTP resend, session revocation checkout) and 2 admin MFA/bootstrap specs. Proof: Jest 11 suites / 45 tests pass locally on 2026-12-18; CI is green on main `261f97a` and now runs these specs in the normal API Jest step. Also verified live Supabase `_prisma_migrations` has both duplicate-stamp migrations and accepts `pg_advisory_xact_lock(int, hashtext(text))`. Updated `known_issues.md` KI-017, KI-022, KI-027, KI-049, KI-050, KI-063–KI-071, KI-074 and KI-080; stale seed/demo docs fixed.
- Supabase PostgreSQL live connection (2026-12-18): Supabase project `anan` (`ap-southeast-1`, PG 17.12, `ACTIVE_HEALTHY`) is connected to Render API `anan-api` (Singapore) via Supavisor transaction pooler port 6543 (`sslmode=require`, `connection_limit=5`, `pgbouncer=true`), with session/direct URL on port 5432 for migrations. Live proof: 98/98 Prisma migrations finished with none unfinished, 178 application tables plus `_prisma_migrations`, RLS enabled on every application table, 0 users/products/orders/categories, and `GET /api/v1/health/ready` returned `database: ok`. Prisma `schema.prisma` now declares `directUrl = env("DIRECT_URL")`; `.env.example`, CI/E2E workflows, `scripts/migration-drill.sh` and deployment docs set both URLs. Health probes (`/api/v1/health*`) now bypass the global IP rate limiter so Render and uptime monitors cannot get 429. Proof: `api-rate-limit.spec.ts`, API Jest, Prisma validate, API typecheck + build, workflow YAML parse. Not verified: backup/restore drill against Supabase, PITR/offsite backups, failover and load test; Supabase free plan pauses after 7 days idle. Register: KI-010; docs: `docs/development/production-deployment.md`.
- Resend transactional email (2026-12-18): `EmailDeliveryService` is now a shared, env-driven provider: `EMAIL_PROVIDER=auto|resend|smtp|mock|none`; `auto` picks Resend when `RESEND_API_KEY` and `EMAIL_FROM` are set, then SMTP, else stays unconfigured and fails closed. The Resend path posts to `https://api.resend.com/emails` (10 s timeout, error logs carry only status and a short provider message, never the key). Email verification links, order-placed customer emails through the outbox, and seller commission rate notices all use this one service; `RateNoticeEmailService` no longer calls Resend directly. Phone OTP stays SMS (`OTP_PROVIDER`). Proof: `apps/api/src/modules/outbox/email-delivery.service.spec.ts` 5 tests, API typecheck + build; Resend account accepted a test email from `onboarding@resend.dev` to the account owner (id `01a289f2-41a4-7ccb-8f2b-6a3c0d598362`). Deployed live in PR #68 (`bcd2ecb`, Render live) with `EMAIL_PROVIDER=resend` and `EMAIL_FROM=ANAN <onboarding@resend.dev>`; not verified: live API send (`RESEND_API_KEY` not set on Render), customer delivery (no verified Resend domain yet). Docs: `docs/platform/email-delivery.md`. Register: KI-090.

- Uptime monitoring with Better Stack (2026-12-18): live external monitors check the deployed services. `ANAN Web — Homepage` (Better Stack id `5442378`, `https://anan-web.vercel.app/`, HTTP status, every 180 s) and `ANAN API — Readiness` (id `5443495`, `https://anan-api.onrender.com/api/v1/health/ready`, keyword `"database":"ok"`, every 300 s) are active in the Better Stack team, check from several regions, and confirm a failure for 120 s before alerting by email. New env-driven script `scripts/better-stack-uptime.mjs` builds both monitors from `ANAN_PUBLIC_WEB_URL` and `ANAN_PUBLIC_API_URL`, matches existing monitors by URL or name, and creates or patches only what differs (`UPTIME_DRY_RUN=true` previews); token comes from `BETTER_STACK_API_TOKEN`, never from the repo. Proof: `node --test scripts/better-stack-uptime.test.mjs` 6/6; live monitors listed from Better Stack with status `up` and recent checks. Not verified: a real incident/alert email, SMS/call escalation, public status page. Docs: `docs/observability/uptime-monitoring.md`. Register: KI-089.

- Sentry error tracking (2026-12-18): dynamic Sentry setup with no hardcoded DSN. API uses `@sentry/node` initialised in `bootstrap()` only when `SENTRY_DSN` is set; `ServerErrorFilter` reports 5xx errors, and fatal startup/uncaught/unhandled errors flush up to 2 s before exit. Web uses `@sentry/nextjs`: lazy browser init via `SentryInit` in the root layout (`NEXT_PUBLIC_SENTRY_DSN`), Node server init plus `onRequestError` in `src/instrumentation.ts` (`SENTRY_DSN`), and the React error boundary reports. Both scrub headers/body keys like authorization, cookie, password, token and otp, and turn off user info, cookies and body collection. Sentry org `anan-49` has projects `anan-web` and `anan-api`; DSN env vars added to Vercel and Render. Proof: API `sentry.spec.ts` 4/4, API typecheck + build, web typecheck + build; a smoke test exception was accepted by the `anan-api` DSN (`flushed true`). Deployed live in PR #68 (`bcd2ecb`): Render deploy `dep-dcim0td9fdbs73cbco1g` live, Vercel `dpl_8vBx2LtweqMKkmqjXrT9svqU4Qrn` READY on `https://anan-web.vercel.app`. Not verified: a post-deploy production error event. Docs: `docs/observability/sentry.md`. Register: KI-088.

- Auth reliability and first admin TOTP setup (2026-12-18): web auth bridges (`/api/auth/google/one-tap`, `/api/auth/password/*`, `/api/auth/admin/login`, `/api/auth/otp/*`, `/api/admin/totp/*`) now wait 75 s for the Render API (was 30 s) so a free-tier cold start or deploy restart no longer returns "The authentication service is temporarily unavailable". An ADMIN/STAFF account whose password is correct but has no second factor now gets a guided first-time authenticator (TOTP) setup: password → setup token (no session) → secret/otpauth URI → first 6-digit code → session + recovery codes. Verified phone is used only when an SMS provider is configured; otherwise the same TOTP setup is offered. Proof: `apps/api/src/modules/auth/admin-totp-setup.spec.ts` 4 tests, `item7-hardening.spec.ts` 14 tests, `admin-bootstrap.spec.ts` 6 tests, `google-one-tap.service.spec.ts` 11 tests pass; API `tsc --noEmit` 0; web `tsc --noEmit` 0. Docs: `docs/authentication/admin-provisioning.md`. Register: KI-087.
- Google One Tap sign-in (2026-12-18): `/login` and `/signup` show the Google One Tap prompt/button when `NEXT_PUBLIC_GOOGLE_CLIENT_ID` is set. The browser posts Google's ID token to same-origin `/api/auth/google/one-tap` → Nest `POST /api/v1/auth/google/one-tap`; the API verifies the RS256 signature against Google's certs (issuer, audience, expiry, verified email), finds or creates the single CUSTOMER `User` keyed by normalised email, and issues the normal 30-day `anan_session`. Existing ADMIN/STAFF accounts are refused so admin MFA cannot be bypassed; concurrent first sign-ins reuse the unique-email winner. Google client id env is now set on Render and Vercel; Render deploy `dep-dcinpqflot8c73ah0eu0` is live. Live checks: Vercel `/login` HTML contains the client id; API answers 401 for an invalid token. Proof: API spec `google-one-tap.service.spec.ts` (11 tests), API `tsc --noEmit`, CI/E2E green on PR #74. Not verified: real Google prompt/session (OAuth app test users must be added first). Docs: `docs/authentication/google-one-tap.md`. Register: KI-087.

- Performance and analytics system (2026-12-17): in-house, anonymous observability across the whole web app. New Nest module `modules/analytics`: `AnalyticsTracker` in the web root layout sends storefront page views (path, host-only referrer) and Core Web Vitals (LCP/INP/CLS/TTFB/FCP via PerformanceObserver) only after Analytics cookie consent and never with Do Not Track or on private paths; the global `ApiMetricsInterceptor` records every API response's method, route pattern, status class and duration. Events roll up in memory (bounded maps) and flush through `WorkerRunner` every 30 s and on shutdown into four new daily aggregate tables (`PageViewDaily`, `AnalyticsVisitorDaily`, `WebVitalDaily`, `ApiMetricDaily`, migration `20261217120000_performance_analytics`), with 90-day retention pruning. New endpoints `POST /analytics/pageview`, `POST /analytics/vitals` and Admin `GET /admin/analytics?days=7|30|90`; web relays plus new Admin page `/admin/analytics` (traffic, top pages/referrers, vitals with server-side ratings and p75 rating, API 5xx/slow/avg table) and nav entry. Proof: API `analytics.spec.ts` 15/15, full API Jest 84 suites / 667 tests, API typecheck + `nest build`, web `analytics-client.test.ts` 4/4, web Vitest 55/55, web typecheck + ESLint + `next build`. PostgreSQL 16.2 runtime proof (2026-12-17): 97 migrations applied from empty, `migrate status` up to date, `migrate diff` from database and from migration history with shadow DB both exit 0; API started on the migrated database, accepted page views/vitals, wrote all four tables and served the Admin dashboard (401 without token, 403 for customer). Real browser check (2026-12-17, Playwright Chromium headless shell 159, web dev server :3000, API :4000, PostgreSQL 16.2): no consent and rejected consent sent 0 analytics calls; `Accept all` sent pageview 202 for `/`; `/categories` sent a second pageview 202; `pagehide` sent 3 vitals 202; Do Not Track sent 0 calls; real LCP/FCP/TTFB/INP values were stored with server ratings; `/admin/analytics` showed Page views 7, Unique visitors 3, API requests 76 and no pageview was sent for `/admin/analytics`. Docs: `docs/analytics/performance-analytics.md`. Not verified: multi-replica flush, full Playwright suite, Staging, Production. Register: KI-082.
- Commerce flow UI refresh (2026-12-17): cart, checkout and the product delivery check were restyled with shared `.commerce-*` primitives in `globals.css` (white panels with soft shadow, tinted total card, `.commerce-btn-primary`/`.commerce-btn-quiet`, `.commerce-icon-tile`, `.commerce-chip`, live-estimate dot, shimmer skeletons, reduced-motion-safe rise/fade). Cart header is now a hero panel with eyebrow, item cards show discount badge and savings, the summary has a live-estimate pill, styled address card with native select, grouped delivery breakdown, free-delivery savings note, delivery days and tinted total; empty/loading states were updated. Checkout has a hero header, numbered progress stepper with animated fill (labels visible on mobile too), selected-address/payment cards, skeleton loading, tinted total block, "Updating live total…" state, race-guarded quote refresh (stale responses ignored) and a collapsed mobile summary header that shows the payable total. Product delivery check is a card with a Live rates badge, pill input, fee/delivery-time highlight cards, collapsible post-office details and an estimate note. No money or API logic changed. Figma: the connected account (DIPANJAN SWAPNA PRANGON) was verified, but no Figma file link was present in the session, so the pass follows `docs/brand/brand-guidelines.md`; a Figma link is needed for frame-level matching. Proof: web `tsc`, ESLint (0 errors), `next build`; Playwright Chromium on dev server + API + PostgreSQL 16.2: desktop 1440x1000 `/cart` Dhaka ৳70 / ৳2,560 → Sylhet ৳120 / ৳2,610, `/checkout?address=…` preselect and steps to `Place COD order · ৳2,610`, product postcode 1207 (৳70, 1–3 days); overflow 0 at desktop 1440 (cart/checkout/product), tablet 820 (cart/checkout) and mobile 390 (cart/checkout/product); mobile product details toggle opens; 0 page errors. Docs: `docs/web/ui-ux-foundation.md`, `docs/brand/brand-guidelines.md`. Not verified: mobile/tablet checkout steps 2–3 and mobile summary expand (headless browser crash on missing fonts), full Playwright suite, Staging, Production. Register: KI-085.
- Auth UI refresh (2026-12-17): sign-in/sign-up shell (`AuthLayout`) and both auth forms (`CustomerAuthForm`, `PasswordAuthForm`) restyled with `.auth-*` primitives in `globals.css` (ken-burns background, floating accent orbs, staggered entrance, smooth step-indicator transitions, gentle card hover lift, reduced-motion-safe). No auth, session, OTP or password logic changed. Figma: no design file link supplied; pass follows `docs/brand/brand-guidelines.md`. Proof: web `tsc` exit 0, `next build` exit 0, browser render of `/login` and `/signup` at mobile width (500px) with 0 page errors (console shows only expected 401 session + 403 manifest). Not verified: desktop left-panel render, mobile/tablet interaction, full Playwright suite, Staging, Production. Register: KI-086.
- Dynamic delivery charge (2026-12-17): one pricing engine now answers every delivery estimate. New `public-delivery-quote.ts` (`quotePublicDelivery`) prices a single destination + subtotal + optional weight/product through `priceShipmentDelivery`: active zone rate, per-500 g weight steps, legacy free-above threshold, active `MIN_ORDER`/`PRODUCT` rules with `maxSubsidyPaisa` caps, and seller-scoped rule ownership; `GET /delivery/quote`, `GET /delivery/postcode` and `GET /customers/delivery-check` all use it (they previously ignored weight steps and/or free rules or missed caps). Checkout quote now also returns `grossFeePaisa` per delivery and per seller so the summary adds up: delivery charge before offers, free-delivery discount, payable delivery fee. Web `/cart` loads saved addresses, picks the default, calls `/customers/me/checkout/quote` and shows the live per-address fee, discount, per-seller rows, delivery days and running total; switching address re-prices at once and `/checkout?address=<id>` starts with the same address. Checkout summary shows the corrected rows; the product postcode check sends product id + one-item weight and labels its result as an estimate. Cart FREE DELIVERY badges now require an ACTIVE approved rule owned by the product's seller (or platform). Proof: API `public-delivery-quote.spec.ts` 7/7, `free-delivery-engine.spec.ts` + `delivery-pricing.spec.ts` pass (29 tests across 3 suites), API typecheck + `nest build`; web `delivery-summary.test.ts` 5/5, web `tsc`; PostgreSQL 16.2 + API check: DHAKA rate ৳70 + ৳5 weight fee − ৳30 capped min-order rule = ৳45 (before-offer ৳75) on `/delivery/quote`, `/delivery/postcode` and `/customers/delivery-check`; real Playwright Chromium on `/cart`: Dhaka default showed ৳70 fee / ৳2,560 total, switching to the Sylhet address re-quoted to ৳120 fee / ৳2,610 total (3–5 days), checkout opened with that address selected and ৳2,610 total, product postcode 1207 showed ৳70 and 1–3 days; 0 page errors. Docs: `docs/commerce/cart-checkout-and-delivery.md`, `docs/shipping/hybrid-delivery-system.md`. Not verified: full Playwright suite, Staging, Production. Register: KI-084.
- Customer order history (2026-12-17): `GET /customers/me/orders` now takes validated server-side `page`, `limit`, `status`, `search`, `from`, `to` and `sort`, always scoped to the session customer, and returns `orders`, `pagination` and tab `counts`; invalid values return `400`. `GET /customers/me/orders/:id` now returns a customer-safe `history` timeline built from an allow-list of `OrderEvent` types (internal events such as `COD_SETTLED` and unknown types dropped, internal notes replaced, notes cleaned and capped at 300 chars, synthetic `Order placed` from `order.createdAt` when no placement event exists) and no raw `events`. No schema migration: uses the existing `Order(userId, createdAt)` index and `OrderEvent`. Web `/orders` was rewritten for server-side tabs/counts, debounced search, time range, sort, paging (20/page), cancel, retry, empty states and thumbnails; `/account` Orders & Returns uses the same server-side filters/paging and shows the history timeline; `/orders/[id]` shows the timeline. Proof: API `order-history.spec.ts` 30/30, API typecheck + `nest build`, web `order-history.test.ts` 7/7, web typecheck/ESLint; real PostgreSQL 16.2 + API + Playwright Chromium check on `/orders`, `/orders/[id]` and `/account?section=orders` with 24 seeded orders (tabs/counts, search=panjabi → 2, from last 30 days → 23, sort=oldest, page=2 → 21–24 of 24, timeline showed placement/courier/acceptance and hid `COD_SETTLED`; 0 page errors). Docs: `docs/orders/order-history.md`, `docs/customers/user-portal.md`. Not verified: full Playwright suite, Staging, Production. Register: KI-083.
- Full-app review (2026-12-17): clean re-run of the repository checks on HEAD `283e365`. API typecheck 0, API Jest 83 suites / 652 tests pass, API build 0; web typecheck 0, ESLint 0, Vitest 51/51, `next build` 0 (two non-fatal warnings registered as KI-081); `node scripts/security-scan.mjs` 0; ops script tests 36/36; Python worker 17, Social AI 11, auto-promotion 12 tests pass. Static audit: 97 page routes with 0 broken internal links, 89 web API route handlers with no unmatched fetch paths, no committed secret patterns. New repeatable runner `scripts/auto-review.mjs` writes `docs/reviews/auto-review-last.json`. Review record: `docs/reviews/code-review-2026-12-17.md`. Not verified here: PostgreSQL migrations/integration suites, Playwright browser suite, Docker/nginx stack, Staging, Production. Auto bug-fix skill `auto-bug-fix` saved as a Freebuff account skill.
- Security review and production hardening (2026-12-15): production nginx routing fixed (`/api/v1/` to API; `/api/` and `/` to web; 12 MB image-stream cap; 1 MB other `/api/` body cap; server tokens off). Next.js sends CSP, HSTS, `nosniff`, frame, referrer and permissions headers. New central middleware same-origin and Content-Length guard covers all `/api/*` mutations, with 10 Vitest cases. Dependency overrides pin patched `body-parser`, `lodash`, `form-data` 2.x, `postcss`, `qs`, `deepmerge-ts` and `effect`, reducing `pnpm audit --prod` from 20 to 5 advisories (1 low, 3 moderate, 1 high). Verified: frozen install, Prisma validate, API typecheck/build, API Jest 83 suites / 652 tests, auth 17/17, web typecheck/lint, Vitest 51/51, `next build`; local `next start` sent all headers, returned 403 for a cross-origin POST and 413 for a 1.1 MB JSON POST. Remaining: high `zod@3.25.76` via OpenUI/`@ag-ui/core`, moderate `file-type`/`@nestjs/core`, low `katex`; Compose/nginx runtime and browser CSP not verified here. Docs: `docs/security/SECURITY_AUDIT.md`, `docs/security/DEPENDENCY_AUDIT.md`. Register: KI-079.
- Admin UI assistant on OpenUI Gateway (2026-12-15, updated): Admin-only page `/admin/assistant` (`AdminOpenUIAssistant` with `AgentInterface`, `ModelSwitcher`, `fetchLLM`, `openAIErrorAdapter`/`openAIAdapter`, `openAIMessageFormat`, `openuiChatLibrary`, `useOpenuiCloudStorage`) backed by `POST /api/admin/assistant/chat` and `POST /api/admin/assistant/frontend-token`. Both routes check the `anan_session` cookie against Nest `GET /auth/session` and allow only `ADMIN`, with separate 20/minute per-Admin in-process limiters. Chat validates JSON (256 KiB cap, user/assistant text only, last message user, 1–8,000 chars), requires a valid `threadId`, checks `conversation.userId` and `conversation.appId` before reading OpenUI Cloud history, sends only the browser's newest user message plus server-loaded history trimmed to 60,000 chars and 38 turns, and sends one cloud system prompt (`generateSystemPrompt({ cloud: true, library: spec, promptOptions, instructions })`) to `https://api.thesys.dev/v1` (OpenAI SDK; default `deepseek/deepseek-v4.1-flash-1214`, `OPENUI_MODEL` override, `OPENUI_GATEWAY_URL` override). Completed turns are saved as `[user, assistant]` via `openui.chat.conversations.items.create`; cancelled, failed and mid-stream-error turns are not saved. Mid-stream Gateway error chunks are forwarded and turned into `RUN_ERROR` by `apps/web/src/lib/openui-stream-adapter.ts`, so the chat shows the provider message as-is. Model picker choices are allowlisted server-side (`openui-models.ts`); unknown ids return 400. Threads persist in OpenUI Cloud (`OPENUI_APP_ID` fixed default `anan-admin-assistant`); frontend tokens are minted server-side per Admin. Gateway runs Autofix in the stream and Reliability Monitoring automatically. Library spec generated with `npx @openuidev/cli@latest generate src/lib/openui.tsx --spec --out src/lib/openui.spec.json`. Docs: `docs/admin/openui-assistant.md`. Proof: web `tsc` 0; vitest 41/41 across 5 files (gateway, models, stream adapter); ESLint 0; `next build` 0 (`/admin/assistant`, `/api/admin/assistant/chat`, `/api/admin/assistant/frontend-token`); stub checks: token 401 no cookie / 403 seller / 200 Admin; thread 400 missing / 404 unknown or other Admin; invalid model 400; turn 1 sent `[system,user]` and saved `[user,assistant]`, turn 2 loaded 2 items and sent `[system,user,assistant,user]` with spoofed browser history ignored and chosen model used; mid-stream error forwarded as-is in browser and not saved; early stream error 429; browser model picker switched to `openai/gpt-6.2-sol` and streamed `Card` rendered with thread in sidebar. Not verified: live `THESYS_API_KEY` + real Gateway/Autofix/Reliability dashboard, real OpenUI Cloud reload in browser, hosted env, multi-replica rate limit, mobile viewport. Register: KI-078.
- Shannon AI pentest workflow (2026-12-15): manual `workflow_dispatch` workflow `.github/workflows/shannon-pentest.yml` runs `KeygraphHQ/shannon-action@v1` against a supplied staging/development URL with repository-wide source analysis and `.shannon/ci.yaml` (rules of engagement, avoided sign-out endpoints, SARIF). It refuses to start without the `SHANNON_AI_API_KEY` secret or when the URL host contains a `prod`/`production` label. Config and usage docs: `docs/security/shannon-pentest.md`. Not run yet: the worktree has no Docker, no provider key and no staging URL; the action also needs a private GitHub repository and a target reachable from GitHub-hosted runners. Register: KI-077. Proof: both YAML files parse with PyYAML and the expected workflow/config keys present; workflow never executed on GitHub.
- Product picture controls (2026-12-15): sellers (`SellerProductImages`) and Admin (`AdminProductEditor`) can set any picture as the default picture and can remove a picture from a product. New API routes: `PATCH/DELETE /api/v1/sellers/me/products/:productId/images/:imageId` and `PATCH/DELETE /api/v1/admin/products/:productId/images/:imageId` (seller ownership / Admin `CATALOG_MANAGE` check). A live or submitted listing keeps at least one picture; removing the default promotes the next picture. Catalogue queries now order pictures by `isPrimary` first, then `sortOrder`, so the default picture is used on listing cards, galleries and share previews. Stored bytes of a removed picture are cleaned later by the media sweep. Proof: new `product-image-manage.spec.ts` 4 tests; full API Jest 83 suites / 652 tests; API `tsc` + `nest build`; web `tsc` + ESLint + vitest 28/28 + `next build` pass. Browser check (Playwright Chromium, `next start`, stub API): in the Admin editor, `Set default` sent `PATCH /api/admin/products/p1/images/img-2` (200), and removing the default picture sent `DELETE /api/admin/products/p1/images/img-1` (200), left one figure, promoted the remaining picture to default, and showed "Picture removed.". The same check passed in the Seller Centre editor at `/seller/products/p1`: `Set default` sent `PATCH /api/seller/products/p1/images/img-2` (200) and moved the DEFAULT badge; removing the default sent `DELETE /api/seller/products/p1/images/img-2` (200), left one picture with the DEFAULT badge, and showed the success message. Not verified: real API + PostgreSQL, S3 mode, orphan sweep cleanup after a delete.
- Admin product editor (KI-015 follow-up, 2026-12-15): Admin can now edit any existing listing at `/admin/products/[productId]` (`AdminProductEditor`) with the shared ProductBuilder (colours, sizes, SKU, stock, prices, description, SEO) and a picture uploader that streams to `/api/admin/products/:id/images/direct/stream`. New API routes `GET /api/admin/products/:id` and `PATCH /api/admin/products/:id` reuse the seller validation rules; an Admin edit leaves the listing status unchanged (`review` changes status) and writes `ProductChangeLog` (actorRole ADMIN) plus `AdminAuditLog` `PRODUCT_UPDATED`. Proof: `admin-product-update.spec.ts` 2 tests; full API Jest 82 suites / 648 tests; `tsc` + `nest build` + web `tsc` + vitest 28/28 + `next build` pass; browser check against a stub API rendered the editor, uploaded a picture and saved a name change through the real ProductBuilder. Not verified: real API + PostgreSQL, UAT, a separate variant-only screen.
- Web route/link audit (2026-12-15): every `/api/...` fetch and internal page link in `apps/web/src` was scanned; the only broken page link was `/account/addresses` in the pre-order form. It now points to `/account?section=addresses`, and the account portal opens the section named in `?section=`. Proof: `next build` exit 0; browser check opened the Admin editor; the broken link path is covered by the build and the portal section reader.
- Privacy Policy page (web): new `/privacy` route (`apps/web/src/app/privacy/page.tsx`) with sections for data collected, use, cookies, media, payments and choices; linked from the cookie banner ("Privacy Policy") and the footer. `/privacy` added to the sitemap.
- Streaming product image upload wired (KI-076): the base64 direct routes (`.../images/direct`) were removed; the only product image upload path is the stream route (`POST /sellers/me/products/:id/images/direct/stream`, admin twin). The content type comes from the `Content-Type` header, alt text / colour from query. `streamImageToFile` streams the body to the storage key (10 MB cap, magic-byte check) and the image record is registered through the shared `createImageRecord`/`registerDirectImage` helpers; the 8-image cap is checked before the file is written and a stored file is removed if the record is refused. Direct-upload validation (alt text, colour match) runs before the file is written. The web client builds raw bytes with `prepareImageBlob` (JPEG up to 4 MB as-is, other images downscaled to JPEG; no base64) and streams them through Next proxy routes (`apps/web/src/app/api/seller/products/[productId]/images/direct/stream/route.ts` and the admin twin), which forward `request.body` as a stream. The load-test script `scripts/load/body-memory.mjs` now streams a JPEG-marked body and accepts only expected statuses (`--accept`, default 413,503). The base64 removal was reconsidered and kept: no other caller of the old route remains. Verified in a real browser (Playwright Chromium, `next start`, local stub API): seller JPEG and PNG uploads succeeded (the PNG was resized to JPEG), and a 12 MB request through the proxy arrived streamed. Not verified: live request through the real API with a real request stream and PostgreSQL, S3 mode, admin page browser upload.
- Code review fixes in the new cookie consent and stream image code: a destroyed request stream (client disconnect) is rejected instead of accepting a partial image file, and the direct-upload colour check now runs before the file is stored. The base64 direct upload path (DTO, service method, upload rule and web proxy) is gone; only the stream route is used for product image uploads.
- Cookie consent banner (web): the root layout now mounts `CookieConsentBanner` (`apps/web/src/components/cookie-consent-banner.tsx`) with Accept all / Reject all / Customize, a preferences modal (necessary always on, per-category toggles), localStorage + cookie storage, and a reopen settings button. Storage helpers live in `apps/web/src/lib/cookie-consent.ts` with 6 Vitest cases. Not verified: production deployment. Browser E2E suites now seed the consent decision so the banner does not cover bottom controls.
- Item 9 race-condition audit (this branch): all 15 listed areas traced at source level; 13 already safe (conditional updateMany + count checks, idempotency unique keys, dedupe-key webhook claim, single-use OTP consume, per-request session DB lookup, shutdown hooks awaiting in-flight work, UTC-only comparisons), 2 needed a fix — payout review and COD reconcile now use a conditional status claim (updateMany where status = read status; count 0 → 409 Conflict) instead of an unconditional update. Proof: `race-audit.spec.ts` 12 tests (the concurrent APPROVE+REJECT test failed before the fix, passes after), full Jest 56 suites / 525 tests PASS, `tsc` 0, `nest build` 0. New register entries KI-059 (fix), KI-060 (no media delete path), KI-061 (signed-URL expiry is storage-enforced), KI-062 (offset paging shift). Not verified: real PostgreSQL concurrency soak, Staging, Production.
- Order cancel vs payment callback follow-up: `CustomerCommerceService.cancelOrder()` now claims the order status conditionally (count 0 → 409 Conflict) instead of an unconditional update, and all online payment claim sites go through `claimOrderPaymentPaid` (`apps/api/src/database/order-payment.ts`), which refuses a cancelled order. Proof: `apps/api/src/modules/order-cancel-payment-race.spec.ts` 7 tests (the race tests fail without the fix), `payments.service.spec.ts` + `race-audit.spec.ts` pass. Register: KI-063. Not verified: real PostgreSQL concurrency replay, Staging, Production.
- Duplicate order submission follow-up: a duplicate checkout that reaches the in-transaction idempotency replay is now reported with `replayed: true` (matching the sequential replay and the P2002 catch paths) instead of `replayed: false`. Proof: `apps/api/src/modules/duplicate-order-checkout.spec.ts` 3 tests (the concurrent-duplicate test fails without the fix). Register: KI-064. Not verified: real PostgreSQL concurrency replay, Staging, Production.
- Stock decrement vs concurrent checkout follow-up: the checkout stock reservation loop is extracted into `reserveCartStock` (`apps/api/src/database/cart-stock.ts`) with conditional count checks, so a second buyer that overdraws the same stock is refused. Proof: `apps/api/src/database/cart-stock.spec.ts` 4 tests. Not verified: real PostgreSQL concurrency replay, Staging, Production.
- Stock restoration vs refund race follow-up: the restore paths (seller cancel, seller reject/acceptance timeout, mobile-money payment window expiry, unpaid online order release) now claim their status transitions conditionally (count 0 → 409 Conflict) before the restore is kept. Proof: `apps/api/src/modules/seller-cancel-restore-race.spec.ts` 2 tests (the race test fails without the fix). Register: KI-065. Not verified: real PostgreSQL concurrency replay, Staging, Production.
- Coupon reservation vs payment failure follow-up: `PromotionsService.release()` now claims the redemption status transition before restoring capacity, so a payment-window sweep racing a cancel cannot restore the usage counters twice. Proof: `apps/api/src/modules/promotions/promotions-release-race.spec.ts` 2 tests (the exactly-once test fails without the fix). Register: KI-066. Not verified: real PostgreSQL concurrency replay, Staging, Production.
- Seller payout vs refund follow-up: the payout request, the refund debit, the subsidy reversal debit and the payout settle now take one seller-scoped advisory lock first (`apps/api/src/modules/finance/seller-balance.ts`), and PAID requires the payout to stay covered by the seller's whole un-withdrawn balance, so a refund posted after the request is a 409 instead of an extra payout. Proof: `apps/api/src/modules/finance/seller-payout-refund-race.spec.ts` 4 tests (all fail without the fix), full Jest 62 suites / 547 tests PASS, `tsc` 0, `nest build` 0. Register: KI-067. Not verified: real PostgreSQL concurrency replay, Staging, Production.
- COD collected vs settlement reconciliation follow-up: a seller payout no longer sweeps the SALE/COMMISSION rows of a cash-on-delivery order (the COD settlement pays that cash), the seller pending/available balance leaves them out and reports settled COD earnings as `codSettledPaisa`, and COD SETTLE refuses a parcel whose ledger rows already sit in a payout. Proof: `apps/api/src/modules/finance/cod-payout-recon.spec.ts` 3 tests (all fail without the fix), full Jest 63 suites / 550 tests PASS, `tsc` 0, `nest build` 0. Register: KI-068. Not verified: real PostgreSQL, Staging, Production; the seller finance page does not show `codSettledPaisa` yet.
- Courier webhook replay follow-up: a unique-key conflict now reads the stored claim, so a courier retry whose first apply failed is applied instead of dropped as a duplicate; the delivery step is gated on the event really moving the shipment to DELIVERED, so a late or repeated DELIVERED event cannot mark a returned parcel delivered or post its earnings twice. Proof: `apps/api/src/modules/delivery/courier-webhook-replay.spec.ts` 4 tests (3 fail without the fix), full Jest 64 suites / 554 tests PASS, `tsc` 0, `nest build` 0. Register: KI-069. Not verified: real courier sandbox replay, real PostgreSQL, Staging, Production.
- OTP resend vs verify follow-up: the cooldown, budget and create now run in one transaction behind a number-scoped advisory lock, and a successful resend closes every older unconsumed challenge for that number and purpose, so only one code is live and an old code can never come back after the newer one is exhausted. Proof: `apps/api/src/modules/auth/otp-resend-verify-race.spec.ts` 3 tests (all fail without the fix), full Jest 65 suites / 557 tests PASS, `tsc` 0, `nest build` 0. Register: KI-070. Not verified: real PostgreSQL, real SMS provider, Staging, Production.
- Session revocation vs parallel requests follow-up: the session is re-checked inside the writing transaction behind a per-session advisory lock that logout, revoke-one and the Admin revoke also take, so a checkout that was already in flight cannot commit for a revoked session. Proof: `apps/api/src/modules/customers/session-revocation-write.spec.ts` 4 tests (the checkout test fails without the guard), full Jest 66 suites / 561 tests PASS, `tsc` 0, `nest build` 0. Register: KI-071. Not verified: real PostgreSQL lock ordering under load, Staging, Production; only checkout uses the guarded write so far.
- Media orphan cleanup (KI-060 resolved): `apps/api/src/modules/media/` adds a real storage delete path and a retention sweep. It lists storage (S3 ListObjectsV2 or the local media folder), compares it with `ProductImage`, `SocialMedia`, `ChatAttachment` and `CmsMediaAsset`, and deletes only unreferenced objects older than `MEDIA_SWEEP_GRACE_HOURS` (default 24). `MediaSweepWorker` runs on a schedule only with `MEDIA_SWEEP_ENABLED=true`, behind an advisory lock, dry run unless `MEDIA_SWEEP_APPLY=true`. Proof: `media-sweep.spec.ts` 6 tests (the grace-window and referenced-object guards fail without the fix), full Jest 67 suites / 567 tests PASS, `tsc` 0, `nest build` 0. Not verified: real bucket contents, real S3 list/delete, Staging, Production. The IAM principal now needs `s3:ListBucket` and `s3:DeleteObject` on the media prefix.
- Old media URLs (KI-061 resolved): `apps/api/src/modules/media/media-access.ts` decides who may read a local storage key. The open route `GET /media/*` now serves public keys only (`products/`, `cms/`, `social/approved/`); a private key (`chat/`, `social/quarantine/`, `social/local/`, `attachments/`) gets 404 with `private, no-store`, so an old URL stops working. The authenticated chat route sends `private, no-store` instead of a 120-second browser cache. Proof: `media-access.spec.ts` 5 tests plus `media-route-access.spec.ts` 3 route tests (reverting the route guard fails the chat-attachment test); full Jest 69 suites / 575 tests PASS, `tsc` 0, `nest build` 0. Not verified: real browser caching, CloudFront, Staging, Production.
- Search pagination (KI-062 resolved): `apps/api/src/modules/catalog/catalog-cursor.ts` adds keyset paging. `GET /catalog/products` accepts `?cursor=` (the previous page's `pagination.nextCursor`); the database path then adds a keyset `where` and sends no `skip`, and the ranked paths (relevance, typo fallback, popular) cut the list strictly after the cursor row. `id` is the tie-break, so the order is total. Offset paging still works for `page=` links, sitemaps and old URLs. The storefront Next link sends the cursor. Proof: `catalog-cursor.spec.ts` 10 tests and `catalog-paging.spec.ts` 6 service tests (removing the keyset branch fails 4 of 6); full Jest 71 suites / 591 tests PASS, `tsc` 0, `nest build` 0, `next build` 0. Not verified: real PostgreSQL keyset plans, a live catalogue under writes, Staging, Production.
- Worker shutdown (KI-072 resolved): `apps/api/src/database/background-worker.ts` (`WorkerRunner`) runs one job at a time, uses an `unref` timer, and makes `onModuleDestroy` wait for the run in flight (20 s grace, then a logged warning). All 12 periodic workers use it (seller-order expiry, loyalty expiry, MFS and online order expiry, promotion schedule, promotion reservation, digital retry, CMS schedule, commission schedule, Meta conversions, Meta insights, media sweep). Proof: `background-worker.spec.ts` 5 tests and `worker-shutdown-wiring.spec.ts` 3 tests on real workers (returning `undefined` from a destroy hook fails one); full Jest 73 suites / 599 tests PASS, `tsc` 0, `nest build` 0. Not verified: a real SIGTERM on a container with a long job, `terminationGracePeriodSeconds`, Staging, Production.
- Timezone and date boundary (KI-073 resolved): `apps/api/src/database/platform-time.ts` reads a typed date as Dhaka wall-clock time (`parsePlatformDateTime`), gives the Dhaka day of an instant (`platformDayKey`) and 00:00 Dhaka (`startOfPlatformDay`). Applied to promotion windows, commission schedules, delivery rules, pre-order dates, store announcement expiry and the seller 14-day chart. Proof: `platform-time.spec.ts` 6 tests plus a commission test that stores `2026-12-20T20:00` as `2026-12-20T14:00:00.000Z` (reverting to `new Date(value)` fails it); full Jest 74 suites / 606 tests PASS, `tsc` 0, `nest build` 0. Not verified: a live Admin form without an offset, Staging, Production.
- Rate-limit database load (KI-075 resolved in code): the global API middleware now counts in process memory (`api-rate-limit.ts`: bounded fixed-window map, no database call per request), and PostgreSQL `consume()` for auth actions is one statement with a `CASE` cap instead of a SELECT plus upsert. Proof: `auth-rate-limit.spec.ts` 6 tests and `api-rate-limit.spec.ts` 6 tests (re-adding the pre-check SELECT fails 5 service tests); full Jest 77 suites / 624 tests PASS, `tsc` 0, `nest build` 0. In-process micro-benchmark: 1,000,000 middleware calls in 418 ms (about 2.39 million calls/s); `scripts/load/api-rate-limit-load.mjs` smoke-tested on a local stub. Not verified: PostgreSQL integration suite rerun (no PostgreSQL here), real load test of API + database (KI-002), Staging, Production.
- Repository: `dipanjanswapna/anan-`
- Main HEAD when this document was prepared: `8ba7798` (demo/test-data removal + doc update; verified with `git ls-remote origin main`). Stale snapshots below are kept as history, not current status.
- Local verification run 2026-12-08 (disposable PostgreSQL 16.16, clean `pnpm install --frozen-lockfile`): 49/49 migrations, 89 Jest (14 suites), 17 Vitest, 39 Python, and 144 HTTP E2E checks across seven suites pass. This is local evidence only — nothing below is deployed. `prisma db seed` now seeds the demo storefront **and** Social Studio: 4 approved stores, 30 approved products with images and colour/size variants, artwork for the nine mother categories, 5 creators, 12 published posts (images + videos), 5 active stories, hashtags, comments, likes, saves, follows and notifications. The Playwright suite in `apps/web/e2e` passes 84 checks / 2 intentional skips against `next build` + `next start` (Desktop Chrome + Pixel 7, plus tablet/phone Social describes).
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
| Public storefront/catalog | COMPLETE (local, verified against the production build) | Next App Router home, product/category/deal/store/help pages; every listing is API-driven with approved-only visibility and no static fallback. Data comes from the live database only; all demo/test seed files and the demo login bridge were removed (2026-12-18), so an empty database now shows the “catalogue is being prepared” empty state until approved sellers publish products. Playwright (`apps/web/e2e`) suites and demo sign-in flows were removed with the demo data.
| Product colour/size variants | Merged foundation | `ProductVariant` (colour × size, unique SKU and barcode, stock) and `ProductImage.colorName`, migration `20261129213000_product_variants`. PDP shows colour swatches, colour-filtered gallery, size pills and a dedicated identity card with SKU plus a server-rendered QR code per variant that deep-links to `?colour=&size=` (the `qrcode` SVG replaces the earlier decorative barcode drawing; `barcode` stays a seller/ops field). Cart and order lines carry the variant; the seller product builder edits colour, size, SKU, barcode, price and stock per row and upserts by `(productId, colorName, size)` so order-linked variants are never deleted. |
| Catalogue hierarchy | Merged foundation (KI-033) | Three-level Category tree (`parentId`, `sortOrder`, migration `20261129200000_category_hierarchy`), depth-first tree API with aggregated counts, descendant-aware product filtering, seeded 47-node tree (Fashion → Men → Punjabi). Admin category CRUD + screen exist (`admin/categories` controller, `admin-categories.tsx`); browser click-through still open (KI-033). |
| Customer auth | Partial + merged (Item 7) | OTP request/verify issues a 30-day `anan_session` cookie through the web proxy; role-aware login for customer/Admin/seller. Demo login bridge (`POST /auth/demo`, `/api/auth/demo`) and seeded demo accounts were removed (2026-12-18); sign-in now requires OTP or password. Real SMS provider configuration and full production security operations not verified. |
| Seller onboarding | Merged foundation | Public application + Admin review; approval required before seller privileges. Uncommitted increment: Seller Centre now runs in its own workspace shell (`/seller/(console)` route group) with a white 252px grouped sidebar, mobile drawer, dashboard quick actions, dedicated `/seller/returns` page and a dedicated seller sign-in layout. |
| Seller store profiles | Merged foundation | `SellerProfile` is the store: branding, tagline, logo/banner, contact, social links, theme colour, layout, section enablement, publication, featured, verification and commission; supporting `StoreFollower`, `StorePolicy`, `StoreVerification`, `StoreSlugHistory`, `StoreCollection`, `StoreAnnouncement`, `StoreReviewReply` models. Public `/stores/<slug>` branded storefront with physical and digital catalogues, collections, policies, announcements, verified-purchase reviews with seller replies, follow button and old-slug redirect; `/seller/store` studio and `/admin/stores` management with audited verify/reject/suspend/reactivate/feature/commission. API + web typecheck and `nest build` pass; local HTTP E2E `apps/api/test/store-profile.e2e.mjs` passes 22/22. Not implemented: seller store campaigns, seller-side digital authoring, notification frequency/unsubscribe, view analytics, custom domains and a drag-and-drop builder. Browser click-through not recorded. See `docs/sellers/store-profile-system.md`. |
| Platform capability registry | Merged foundation | `PlatformCapability`, `SupportSlaTarget` and `LaunchPhase` models, migration `20261129230000_platform_capabilities`, `GET /platform`, `GET /admin/platform` with live queue counts and audited `PATCH /admin/platform/capabilities/:key`. 25 seeded capabilities cover approval, verification, account-only checkout, COD vs planned bKash/Nagad/SSLCommerz, parent/child orders, 24h acceptance, seller fulfilment and manual tracking, returns/refund limits, earnings release, commission model, catalogue approval, loyalty earn ৳100 rule, coupons/redemption, Social Studio limits, staff 2FA, legal/privacy, support targets and launch path. The product page, checkout, seller dashboard and Admin readiness read it. Migration replayed and seed run against local PostgreSQL; public/admin read and audited capability update verified by HTTP smoke tests. Coverage is partial: 11 of the 25 seeded capabilities have a consumer. The product page reads 5 keys, checkout reads the 4 payment rows, and the Seller Centre reads 5 keys (2 shared with the product page). The coverage map and the pages that still hardcode platform rules are recorded in `docs/platform/capability-registry.md` and `known_issues.md`. Browser click-through is not recorded. |
| Admin console shell | Merged foundation | `/admin/(console)` route group renders inside a charcoal 252px sidebar workspace with its own topbar, mobile drawer, grouped navigation, redesigned operations overview and admin-only sign-in layout. Console pages no longer duplicate page-level navigation. Typecheck and `next build` pass; browser click-through is not recorded. |
| Seller products | Merged foundation + merged Product Studio | Full Product Studio on the seller create/edit pages and a new `/admin/products/new` authoring screen share one builder: basic info, pricing, inventory, media link, colour × size variants, size chart, specifications, shipping and SEO. Server automation adds an 8-digit product code, `ANAN-…` variant SKUs, 13-digit barcodes and per-variant QR. Editing a live listing's shopper-facing content returns it to `PENDING_APPROVAL` and pauses the public page; stock-only edits stay live and are logged in `ProductChangeLog`. Admin review now includes `CHANGES_REQUESTED` with a mandatory written note, alongside approve, reject-with-reason, suspend and restore; sellers see the note, can edit in place, resubmit, and read revision history in the studio. Admin-authored listings auto-approve their uploaded image. Migration `20261130104919_product_changes_requested`. API typecheck, `nest build`, web typecheck and `next build` pass; HTTP runs cover seller → image → submit → Admin approve → public PDP → edit/re-approve → suspend/restore → Admin-created product, plus request-changes → seller edit → resubmit → approve. Browser click-through is not recorded. See `docs/sellers/seller-product-management.md`. |
| Product reviews | Merged foundation | `ProductReview` model with verified-purchase-only creation (requires a `DELIVERED` seller order), one review per customer per product, rating summary + distribution on the PDP, and Admin hide/publish moderation with audit log. Seeded or invented ratings are never created. Public list/eligibility/create and Admin moderation endpoints verified by HTTP; a signed-in non-buyer is refused with 403. |
| Digital commerce | Local advanced increment (merged) | `digital` Nest module with six seeded categories, configurable product types and JSON input schemas, plans with selling price/supplier cost/term, encrypted code stock, supplier routes, digital orders/fulfilment/events, provider adapter and retry worker. Four delivery modes (`CODE_POOL` atomic claim with `SKIP LOCKED`, `INSTANT_DOWNLOAD`, `MANUAL`, `PROVIDER_API`), server-side mark-paid, retry, manual delivery and refund with audit events. Recurring subscriptions store consent, expiry, verified renewals and cancellation; finance records immutable `SALE`/`REFUND` ledger entries with cost snapshots. Admin control center at `/admin/digital` now has Fulfilment, Catalogue & codes, Product types, Suppliers, Subscriptions and Finance & ledger plus per-plan cost/margin editing; customer `/digital/subscriptions` shows terms and renewal history. Three migrations applied locally; both E2E scripts pass (26/26 and 29/29 with a mock supplier, including timeout, retry exhaustion and deduplicated delivery), API typecheck/`nest build`, web typecheck and `next build` pass. No payment gateway, provider callback signature endpoint, automatic charging or seller authoring. Browser click-through not recorded. See `docs/digital/digital-commerce-engine.md`. |
| Product media | Partial + local driver increment (merged) | S3 presigned upload and Admin review foundation; without S3 credentials the local driver stores browser-downscaled base64 images under `apps/api/.media` (product images stream their bytes instead), serves them at `/media/*` and the storefront proxies `/api/media/*`. Malware scanning, EXIF stripping and production CDN remain. |
| Cart/wishlist/checkout | COMPLETE (local, verified) | Variant-aware cart lines keyed on (user, product, variant); server pricing; COD and SSLCommerz selection; per-division, per-seller delivery fees with weight steps and free-delivery thresholds; live address-based delivery estimate in the cart; public quote/postcode checks using the same delivery engine; `POST /customers/me/checkout/quote` for cart and checkout; variant price overrides; idempotent checkout; refunds/cancellation. See [docs/commerce/cart-checkout-and-delivery.md](docs/commerce/cart-checkout-and-delivery.md). |
| Customer account portal | Merged foundation | `/account` rebuilt as a 1080px two-column portal (240px grouped sidebar ≥1024px, stacked tiles with back arrow below) with Overview, Orders & Returns (search, status/time filters, thumbnails, stepper, browser-generated invoice), Coupons, App Wallet, Loyalty Points, Profile, Saved Cards/Payment Methods, Addresses (480px modal) and Delete Account. New `Coupon` and `WalletTransaction` models, migration `20261129220000_customer_coupons_wallet`, `GET /customers/me/coupons`, `GET /customers/me/wallet` (balance derived from the ledger) and soft `DELETE /customers/me`. Coupons now read the central pricing engine with collect/used/expired and checkout redemption; wallet top-ups and saved cards remain unimplemented. See `docs/commerce/pricing-promotion-engine.md`. |
| Orders | Merged foundation | Parent/child orders, seller acceptance and expiry/cancellation foundation, audit/notifications. Customer order history: server-side filter/search/sort/paging and tab counts on the order list, and a customer-safe `history` timeline on order detail (allow-listed events, internal events hidden). See [docs/orders/order-history.md](docs/orders/order-history.md). |
| Returns/refunds | Partial | Customer request, seller review and Admin review; Admin-recorded external refunds now post an idempotent seller `REFUND` ledger adjustment. No automated payment refund or gateway reconciliation. |
| Shipping | Partial | Shipment/tracking records; live courier integration/webhooks not verified. |
| Membership/loyalty | Implemented | Points accrue for delivered eligible merchandise subtotal; tier dashboard. Redemption at checkout (100 pts = ৳1, server-capped at goods total after promo), cancel-refund of spent points, refund/return clawback (floored at 0), a 24-month expiry sweep (`LoyaltyExpiryWorker`, `POINT_EXPIRY` ledger rows, never below the balance, safe across replicas) and audited Admin point adjustments (`POST /admin/membership/customers/:userId/points`) run through one shared `LoyaltyService` with an exactly-once earn guard. Tiers currently grant status only. |
| Admin membership segments | Merged foundation (PR #50) | ALL/AT_RISK/DORMANT reporting and API authorization. Inactivity uses loyalty account update timestamps, not proven last-login/order timestamps. |
| Admin membership dashboard | Merged foundation (PR #51) | Tier metrics, inactivity filters, customer table and pagination. |
| Social Studio | COMPLETE frontend (local); safety/ops and media delivery partial | Creator profiles, single-media posts, feed, follow/like/comment/save, reports/blocks, notifications, Admin moderation, Reels, Explore ranking, post detail, view/share counters, creator analytics and an Instagram-style responsive UI. This increment: an idempotent demo seed (`prisma/seed-social.ts`, 5 creators, 12 published posts, 5 active stories, hashtags, comments, likes, saves, follows and notifications) so no public surface is an empty state; a rewritten Social theme provider with a three-way Light/Dark/System menu (was a crash: a hook was called inside an onClick), persisted choice, system-theme listener, multi-tab sync and document-level hints that are removed when leaving Social; comprehensive dark-mode token mapping — the previous `#hex` utility overrides were unescaped CSS selectors and had never applied, leaving charcoal text on dark cards; a single responsive shell (sticky translucent header, tablet icon nav at 768px, phone tab bar with safe-area inset, no horizontal overflow at 390px); studio wrapped in the same shell; tablet/desktop grid columns for Explore and Saved; media-aware trending thumbnails and cover-cropped feed video; neutral comment scrim. Playwright `social.spec.ts` covers 36 checks (desktop, tablet and phone viewports) against the production build. **Shoppable update:** `/social/create` composer (Post / Reel / Story) with drag & drop, camera capture, alt text, audience/language and a live catalogue product picker; product tagging is mandatory for posts and reels (API `composePost` and `submitPost` reject an empty tag; the buttons stay disabled), optional for stories; one shell now provides phone top bar + five bottom tabs (Home, Explore, Create, Reels, Profile), a tablet icon rail and a labelled desktop sidebar with Shop/Appearance/Account, with the feed right rail at `lg`. See `docs/social/ui-ux-guideline.md`. Safety/operations, screen-reader audit and production media delivery remain incomplete. |
| Social media worker | Merged foundation | Quarantine-only scanning/normalization/transcoding service; production AWS setup and human moderation remain. |
| Horizontal runtime | Merged foundation (PR #53) | PostgreSQL advisory lock around bounded seller-order expiry sweep; liveness endpoint; scaling runbook. No production orchestration/load test. |
| Durable event outbox | Merged foundation + dispatcher increment | PostgreSQL event schema/migration, transactional enqueue, `FOR UPDATE SKIP LOCKED` dispatcher with leases/backoff/dead letters, handler registry, `ORDER_PLACED` and `PAYMENT_CONFIRMED` handlers writing idempotent Admin notifications, and Admin inspect/replay API. At-least-once delivery only; no external provider handler yet. **2026-12-13 hardening:** a dead-lettered event now raises exactly one `OUTBOX_DEAD_LETTER` Admin notification (`outbox-dead-letter:<eventId>` dedupe key, best-effort so a failed alert never blocks the transition); handler notification writes go through `upsertByDedupeKey` so a concurrent duplicate (Prisma P2002) is treated as already-done instead of burning the retry budget; `test/outbox-postgres.mjs` proves 16 checks against a real PostgreSQL (dedupe, concurrent claims, lease reclaim, stale-owner ack refusal, dead letters never claimed, rollback atomicity, backoff visibility, racing-replay single winner, handler idempotency) and runs in CI's `digital-fulfilment` job. Staging `SIGKILL` crash and multi-replica verification remain open. |
| Online payments | PARTIAL (SSLCommerz sandbox) | Hosted checkout: `PaymentAttempt`, `PaymentNotification` inbox, `POST /payments/sslcommerz/initiate`, public IPN with order-validation, risk review, unpaid-order release and coupon commit. Mock-verified by 29 payment tests; a real sandbox transaction is not verified (no merchant credentials / public callback URL). bKash/Nagad direct, refunds and reconciliation are still absent. See `docs/payments/sslcommerz-hosted-checkout.md`. |
| Seller finance/payouts | Implemented | `SellerLedgerEntry` (SALE/COMMISSION/REFUND/ADJUSTMENT) and `SellerPayout` (REQUESTED/APPROVED/PAID/REJECTED), migrations `20261130103213_seller_finance_settlement` and `20261130104310_seller_finance_commission_backfill`. Delivery posts an idempotent commission-snapshot ledger inside the delivery transaction; Admin-recorded refunds reverse the seller net share. Seven-day configurable hold (`SELLER_SETTLEMENT_HOLD_DAYS`), Seller `/seller/finance` balance/ledger/request UI, Admin `/admin/settlements` approve/reject/mark-paid with audit and external reference. Local COD flow verified: ৳1,798 delivered at 2% → ৳1,762.04 net → payout paid. Commission reversals on refund derive from the delivery ledger snapshot (rate changes cannot rewrite past refunds), several partial refunds can post per order (unique key now `(sellerOrderId, kind, reference)`), and Admin `/admin/settlements` shows platform commission, gross merchandise value and payout totals from `GET /admin/settlements/revenue`. Commission base includes the platform-funded discount share. Admin `/admin/commission` sets a platform default for new sellers and a rate per store, with a `StoreCommissionChange` trail; the seller finance page shows the seller's current rate. No automated transfer, payment gateway or dispute hold yet. See `docs/sellers/seller-finance-settlements.md` and `docs/sellers/commission-settings.md`. |
| Coupons/promotions | Merged foundation | Central pricing engine: `DiscountCampaign`, `DiscountRule`, `DiscountEligibility`, `PromoCode`, `PromoRedemption`, `DiscountUsageCounter`, `OrderDiscount`, `DiscountAuditLog`, migration `20261130090109_pricing_promotion_engine`. One pure engine prices percentage/fixed, product/category/plan/seller, bundle, quantity, minimum-order, first-order, loyalty-tier, schedule and budget-capped campaigns; fixed phase order, non-stackable cart lock, largest-remainder line allocation, payable floor at zero. Promo codes validate, reserve, redeem and release inside the order transaction for digital and COD physical checkout; forged browser discount amounts are rejected. Customer coupon wallet (collect/used/expired), Admin campaign center at `/admin/promotions` with codes, usage analytics, redemptions, audit trail and abuse signals, plus checkout and digital promo previews. Jest 46/46, HTTP E2E 24/24, typecheck/build pass. Browser click-through not recorded; no payment gateway, bulk import/export or shipping/tax discounting. |
| Production deployment | Not verified | No verified production ECS/RDS/CloudFront, secret manager, backups or restore exercise. |

## Evidence-based feature audit (2026-12-01)

This audit was run against the working tree at `45ebf99` plus the current branch
changes, not against the notes above. Evidence means source that was read and,
where stated, a command that was executed on this machine. The 25 domains below
are the audit scope; `PARTIAL` is the honest default for a workflow whose happy
path works but whose operational or provider half does not.

| # | Domain | Classification | Evidence (source / endpoint / test) | Gap that keeps it from COMPLETE |
|---|---|---|---|---|
| 1 | Storefront and catalogue | COMPLETE (local; production deployment not verified) | `apps/web/src/app/{products,categories,deals,stores,p}/**`; `modules/catalog` (`GET /catalog/products`, `/:slug`, `/categories`, `/stores`); demo catalogue seed; token-AND search with relevance ranking and unit tests (`catalog/search-rank.ts` + `search-rank.spec.ts`); Playwright suite in `apps/web/e2e` — 84 passing checks / 2 intentional skips against `next build` + `next start` on desktop and mobile — run by the `Storefront & Social E2E` workflow | No screenshot/visual-regression baseline; no screen-reader audit; a search whose result set exceeds the ranked 300-row window falls back to newest-first paging |
| 2 | Accounts and authentication | COMPLETE (free mock OTP; live SMS needs credentials) | `modules/auth` (OTP, sessions, demo, rate limits); `OTP_PROVIDER=mock` sends nothing and exposes `/auth/otp/dev-inbox` in development only; `bulksmsbd` posts the documented form; production refuses mock at startup. Item 7 (2026-12-14): Argon2id password hashing with legacy scrypt verify + transparent rehash, fail-closed STAFF/ADMIN second factor (403 + no session without a factor or crypto secrets), signed single-use email-verification links (`EmailVerificationService`, hash-only store, fail-closed 503 without provider), canonical E.164 seed/demo phones + append-only backfill migration, role/email display in the account portal + `/account/security`, duplicate-phone operator report script. Full API Jest 55 suites / 513 tests pass | No real BulkSMSBD key/Sender ID or SMTP credential here, so no live SMS/email; production ADMIN/STAFF must enrol a second factor before deploy; existing duplicate-phone groups need the operator-reviewed merge (script reports, never auto-merges) |
| 3 | Cart and checkout | COMPLETE | `customer-commerce.service.ts` (cart, wishlist, `POST /checkout`, `POST /checkout/quote`) | Variant lines, per-seller delivery pricing, server-authoritative totals, COD + SSLCommerz, idempotent; wallet top-up and saved cards still unimplemented |
| 4 | Orders and lifecycle | PARTIAL | `withSerializableRetry` checkout, seller accept/reject, expiry worker, shipment, delivery, cancellation, returns; `OrderEvent` audit; parent status aggregator; verified delivery proof; partial seller-order cancel and item-quantity cancel (migration unapplied); item-wise returns and multiple return requests per seller order; Admin shipment override API + UI | No dispute/chargeback state; no cancel after seller acceptance; no return evidence upload |
| 5 | Inventory and variants | PARTIAL | Conditional `updateMany({stockOnHand: {gte}})` decrement inside the order transaction; restore in customer cancel, seller reject and expiry sweep (all status-guarded) | Variant remove is refused with `409` when an order line uses it; variant stock edits still go through the product stock total |
| 6 | Payments and refunds | PARTIAL | `Order.paymentStatus`/`paymentMethod`; SSLCommerz hosted checkout (attempt + IPN inbox + validation); returns record an external refund and post a seller adjustment | Card gateway is sandbox-only and unverified live; no provider refund/void, no scheduled reconciliation; Admin review screen for `REVIEW_REQUIRED` implemented at `/admin/payments-review` (approve-as-paid / reject-and-release, audited); refunds are manual bookkeeping with wallet-credit option |
| 7 | Shipping and delivery | PARTIAL | `seller-orders.service.ts` `upsertShipment`/status events, `CourierShipment`/`ShipmentEvent`, Admin monitoring | Courier details are typed by hand; no courier API, pickup, label or webhook; no fee engine |
| 8 | Seller dashboard and operations | COMPLETE | `/seller/(console)/*` pages; services scope every query by the session's seller profile | Settlement disbursement and digital authoring are not seller-facing (see 16, 14) |
| 9 | Admin dashboard and RBAC | PARTIAL (RBAC code closed, merged) | 30 controllers; `AdminAuditLog`; central `AdminAccessService` guard (`anyAdmin`/`require`/`anyOf`) in `modules/auth` is now the single enforced policy for every admin service — canonical permissions (`payments:manage`, `catalog:manage`, `content:manage`, `digital:manage`, `social:moderation`, `membership:view`, `platform:manage`, …) plus `LEGACY_PERMISSION_ALIASES` for rows already granted; ADMIN/super-admin pass with no rows, STAFF needs the row. Full API Jest 52 suites / 485 tests, `nest build`, `tsc --noEmit`, and live HTTP (demo ADMIN 200, CUSTOMER/no-token 401 on payments review, CMS overview, platform) pass on this branch | No browser/UAT pass; no real STAFF account proven in PostgreSQL; exact-head CI not recorded; staff 2FA is the separate MFA increment |
| 10 | CMS, notifications and analytics | IMPLEMENTED (provider credentials pending) | Revision writer in every mutation transaction (create = revision 1) with SERIALIZABLE retry; event coverage for hero/banner/section/campaign/announcement/page/blog with non-swallowed writes and section counters; schedule worker (60 s poll + flush-on-read) with datetime UI; media approval workflow (PENDING → APPROVED/REJECTED, public gate, audit); customer SMS/email outbox (`CustomerNotification`, per-channel dedupe, SKIPPED when unconfigured, FAILED → retry → dead-letter alert); business analytics endpoint with date range; capability verification (LIVE requires live evidence). Jest 54 suites / 505 tests, `tsc` + API build + web `tsc` green; HTTP proof: customer notification SENT/SKIPPED rows, media pending→approve→public→reject cycle, scheduled page flips to PUBLISHED on read, business-analytics ADMIN 200 / CUSTOMER 403 / no-token 401, LIVE claim refused 409 without evidence. Real SMS/email sending still needs BulkSMSBD and SMTP credentials in the deployment env. |
| 11 | Social profiles, posts, feed, stories, reels | PARTIAL | `social-studio` (90 route handlers), `SocialStory*`, reels/explore/detail routes | No browser/visual verification; feed is per-request ranking, no fan-out or realtime |
| 12 | Social commerce and product tagging | PARTIAL (tagging now mandatory) | `SocialPostProduct` written by compose, post update and product PATCH; at least one approved product is required to create or submit a post/reel; feed/reel chips call `POST /social/posts/:id/products/:productId/click`, which increments `productClickCount` and writes `SocialProductClick`; new `/social/create` composer tags up to five catalogue products | No cart/order attribution from a social click, no creator earnings; `SocialFeedEvent` still has no writer |
| 13 | Creator Studio and Social AI | PARTIAL | `services/social-ai` FastAPI app + tests; NestJS `SocialAiClient` wired for caption assistant and advisory moderation score | Caption assistant route live (10/min, 503/429/400 verified); moderation score route live and advisory-only (no state change). Feed ranking/analytics/relevance/attribution/media plan still uncalled |
| 14 | Digital commerce and suppliers | COMPLETE for the implemented modes | `modules/digital`; `digital-commerce.e2e.mjs` 26/26 and `digital-advanced.e2e.mjs` 29/29 verified today | No provider inbound webhook/signature, no automatic reconciliation, no seller authoring |
| 15 | Promotions, coupons, discounts | COMPLETE | `modules/promotions` pricing engine; `promotions.e2e.mjs` 24/24; 50 Jest tests | No bulk import, no shipping/tax discounting |
| 16 | Financial ledger, commissions, payouts | PARTIAL | `finance/seller-finance.service.ts`: idempotent SALE/COMMISSION, refund reversal, hold, payout request/approve/mark-paid | `payoutReference` is typed by Admin after an external transfer; no disbursement API or reconciliation |
| 17 | Notifications | PARTIAL | `AdminNotification`, `SocialNotification`, outbox `ORDER_PLACED` handler, `/admin/(console)/notifications` | No customer email/SMS/push channel; no delivery provider or preference centre |
| 18 | Media upload and processing | PARTIAL | `product-images.service.ts` (S3 presign or local driver), CMS media assets, `services/social-media-worker` quarantine pipeline | No malware scan or EXIF strip for product media, no CDN/signed URLs, no retention job |
| 19 | Search and discovery | PARTIAL | `CatalogQueryDto.search` (`contains`), social search and explore ranking | No full-text/trigram index, no typo tolerance, no personalised ranking |
| 20 | Analytics and reporting | PARTIAL | `GET /admin/digital/summary` (revenue/cost/margin/refunds), Admin queue counts, social view/share counters | No order/revenue/seller dashboard, no funnel, no export, no warehouse |
| 21 | Security and audit logging | PARTIAL | Auth rate limits, origin checks, `no-store`, hashed tokens, `AdminAuditLog`, `CmsAuditLog`, `ChatAuditLog`, `AuthRateLimitBucket` | No staff 2FA, no CSRF token scheme (origin check only), no secrets manager, no security scan in CI |
| 22 | Migrations and data integrity | COMPLETE locally, NOT VERIFIED in production | 45/45 replay on disposable PostgreSQL 16.16, `migrate status` current, `migrate diff` empty from DB and from migrations, CI drift gate | Corrective migration has never run against shared/staging/production; no restore rehearsal |
| 23 | CI/CD and deployment | PARTIAL | `.github/workflows/ci.yml`: replay, integrity constraints, drift gate, Jest, API build, web typecheck/build, Compose, images, media-worker tests | No E2E job, no tests for `social-ai`/`autopromotion-engine`, no deploy/release job, no container vulnerability scan |
| 24 | Monitoring, backups, operational readiness | PARTIAL (built, not proven) | `/health`, `/health/live`, `/health/ready`; structured logs; advisory-lock scaling runbook; `scripts/backup-postgres.sh`, `scripts/backup-restore-test.sh`, `scripts/watchdog.mjs`, `scripts/ops-check.mjs`, `scripts/better-stack-uptime.mjs`; `deploy/cron/anan`, `deploy/systemd/` | External uptime monitors are live in Better Stack (web homepage + API readiness; email alerts only). APM traces, database metrics, paging/escalation, real backup/restore drill and load test still unproven |
| 25 | Mobile and desktop application readiness | MISSING | No mobile or desktop codebase in the repository | Responsive web only; no offline, push or app-store build |

### Audit summary

- **Verified working today (local, reproducible):** digital commerce across
  `CODE_POOL`, `INSTANT_DOWNLOAD`, `MANUAL` and `PROVIDER_API` (29/29 advanced
  checks incl. timeout, retry exhaustion, deduplicated delivery), promotions
  (24/24), CMS publish workflow (8/8), auth core (46 cases), seller finance
  ledger flow, seller store profiles, migration replay + drift gate, and the
  storefront + Social Studio Playwright suite (84 checks against the production
  build on desktop and mobile).
- **Partial:** catalogue, cart/checkout, order lifecycle, inventory variants,
  shipping, Admin RBAC, CMS, social, social commerce, media, search, analytics,
  notifications, CI/CD, monitoring.
- **Broken:** none verified broken in this audit. The 6 reported advanced-E2E
  failures were a test-bootstrap precondition (API started without the mock
  supplier adapter), not an application defect; they reproduce exactly and are
  now guarded by a fail-fast precondition check.
- **Missing:** online payments and gateway refunds, variant-aware ordering,
  Social AI integration, social attribution, customer push/email/SMS, business
  analytics, courier and disbursement APIs, staff 2FA, mobile/desktop apps.
- **Production blockers:** payment collection, payout disbursement, production
  deployment with migration release and restore rehearsal, real SMS, production
  media storage/CDN, and every provider credential listed in
  `known_issues.md`.
- **Requires a real external integration:** SMS/OTP, payment gateway, courier,
  payout/disbursement, object storage + CDN, push/email, AI provider, and one
  supplier contract per digital provider route.

Prioritised follow-up work is in
[docs/platform/next-development-roadmap.md](docs/platform/next-development-roadmap.md).

## Main architecture

- `apps/web`: Next.js storefront, customer/seller/Admin pages and server-side same-origin proxies.
- `apps/api`: NestJS modular monolith with auth, catalog, customers, health, sellers and social-studio modules.
- `apps/api/prisma`: canonical schema and append-only migration chain.
- `services/social-media-worker`: isolated FastAPI media processing worker.
- `docs`: architecture, feature contracts, operations and AI context.

Read [docs/architecture/repository-map.md](docs/architecture/repository-map.md) for physical file ownership and shared-file hotspots.

## Important implementation semantics

- Loyalty: 1 point per full ৳100 of eligible delivered merchandise value; shipping excluded. Tier thresholds: Bronze ৳0, Silver ৳5,000, Gold ৳15,000, Platinum ৳30,000. Redemption is 100 points = ৳1 off, capped at the goods total after promo; spent points return on pre-acceptance cancel; refunded amounts claw back their earned points (balance floored at 0). Expiry is not implemented.
- Admin retention segments: inactivity windows are based on `LoyaltyAccount.updatedAt`; do not describe as last login or last purchase without changing the query semantics.
- Expiry scheduler: PR #53 adds PostgreSQL transaction-scoped advisory locking and processes bounded batches to avoid every API replica running the same sweep.
- Social media: worker only processes quarantine objects. Successful processing does not constitute human moderation approval. 18+ is disabled pending real age assurance.
- Docker Compose is local development only and uses `prisma db push`; production must use reviewed migrations.

## Current PRs and CI evidence

- PR #53, `feat(platform): harden runtime for horizontal scaling`, merged. Merge commit: `bf824351cfa64232303cf607d614e022d92848cf`. CI run `46252291265` completed successfully (Prisma migration replay/schema checks, API tests/build, storefront, Compose and container/worker checks).
- PR #49 membership, #50 Admin membership segments, #51 Admin membership dashboard, #53 runtime foundation and the outbox foundation are merged. Re-check live PR/main before relying on this historical snapshot.
- Outbox dispatcher increment (this branch): API typecheck and the full Jest suite pass locally. PostgreSQL integration tests for claim SQL, lease reclaim and retry recovery are not written yet, and no exact-head CI run is recorded here.
- Auth rate-limit increment (this branch): PostgreSQL-backed distributed IP limits for OTP request (10/IP/15 min), OTP verify (20/IP/15 min) and demo sign-in (10/IP/15 min), plus the existing 6/phone and 3/purpose resend caps, all configurable and Joi-validated. Client IPs come from the socket peer unless trusted proxy CIDRs and hop count are configured; spoofed `X-Forwarded-For` is ignored. 429 responses carry `Retry-After`. Demo flag now fails safe across `ANAN_DEMO_LOGIN` and legacy `DEMO_LOGIN_ENABLED`. Web OTP/demo/account proxies share one same-origin check and `no-store`. Verified on a disposable PostgreSQL 16.16: 43 migrations replayed, new migration applied, `test/auth-rate-limit.integration.test.ts` (9 cases, includes 40-way concurrency and two-client sharing) and `test/auth-regression.integration.test.ts` (11 cases: OTP sign-in/replay/attempt lock, session revoke/expiry, seller approval, seller scoping, admin RBAC, demo isolation) pass; `test/client-ip.test.ts` (12 cases), `test/demo-auth.cjs` (9), `test/auth-hardening.test.ts` (5) pass; Jest 9 suites / 46 tests pass; `nest build`, `tsc --noEmit`, `next build` and `prisma validate` pass. HTTP check on the built API returned 429 + `Retry-After`. Not verified: browser cookies, real SMS delivery, multi-host deployment. Pre-existing schema/migration drift recorded in `known_issues.md`.
- Schema/migration drift increment (this branch): closed the remaining drift between `apps/api/prisma/schema.prisma` and the migration chain with `20261201140000_schema_drift_alignment` (8 CMS column renames, `DigitalCode`/`DigitalOrderItem` `updatedAt` backfills, `DigitalLedgerEntry.userId`, `DigitalRenewal.digitalOrderId`, `PlatformPolicy`, `DigitalSupplier.key` index, 21 foreign keys) plus schema corrections where the schema described an unreleased shape (`CmsStatus` enum names, `CmsHeroSlide`/`CmsHero`, list-vs-text `tags`, the `OrderDiscount.orderKey` and `StoreCollection.slug` uniques, `DigitalOrder.idempotencyKey`, `DiscountAuditLog.actorUserId`). Also fixed the two `seller-products` writes that serialized a JSON string into the `text[]` tags column. Verified on a disposable PostgreSQL 16.16: 45/45 migrations replay, `migrate status` up to date, `migrate diff` empty both from a replayed database and from the migration directory, fixture rows preserved through the renames and backfills, five auth suites (46 cases), Jest 9 suites / 46 tests, API typecheck, `nest build`, `next build` and `prisma validate` pass. Not applied to any shared, staging or production database; no browser run. See `docs/database/migration-drift-resolution.md`.
- Schema/migration drift follow-up review (this branch): audited whether removing `CmsHero` was correct (no `CmsHero` table was ever created by a migration, no API/service/seed code uses the model, the CMS `hero` entity and `/cms/public/home` both read `CmsHeroSlide`, and the web `CmsHero` component is only a React name for `heroSlides`; removal confirmed). Traced `DigitalOrder.promoCode` through schema, migration `20261130120000_pricing_promotion_engine` and PostgreSQL (`text`, nullable, no default) and found the digital writer never populated it; it now stores `quote.promoCode` and returns it in the order view. Found and fixed a **P1** regression from `7e92ae5`: the CMS service wrote the pre-rename `approvedByUserId` through a dynamic record, so approve/publish failed at runtime on the six renamed tables while `CmsHeroSlide` still needs the old name; `publicationFields` is now per entity with a Jest regression test. Also fixed `prisma db seed` failing on a fresh database (double concurrent seed pass from `seed-all.ts` importing `seed.ts`). Added a shadow-database `migrate diff` step to CI and `docs/database/migration-workflow.md`. Verified on a disposable PostgreSQL 16.16: 45/45 migrations replay, `migrate status` up to date, empty diff from both the database and the migration directory, 10 Jest suites / 50 tests, five auth suites (46 cases), `tsc`, `nest build`, `next build`, `prisma validate`, `cms-workflow.e2e.mjs` 8/8, `promotions.e2e.mjs` 24/24, `digital-commerce.e2e.mjs` 26/26. `digital-advanced.e2e.mjs` 16/22 — the six failures need the mock supplier adapter, which was not configured. Nothing pushed; no browser run.
- Auth hardening increment (this branch): demo sign-in is production-disabled by default, refuses to relabel an existing account on a reserved demo phone, and shares one `demoLoginEnabled()` rule with the web bridge and account proxy. OTP gained a per-phone resend cap, auth events emit redacted audit lines, `/api/v1/auth` is `no-store`, CORS rejects a wildcard origin, and account mutations reject a foreign `Origin`. Verified locally: `apps/api/test/demo-auth.cjs` (9 cases) and `apps/api/test/auth-hardening.test.ts` (5 cases) pass, `nest build`, `tsc --noEmit -p tsconfig.build.json` and `next build` pass. Not verified: PostgreSQL-backed OTP/session flows and any browser run.
- Advanced digital-commerce E2E repair + full feature audit (this branch): reproduced the reported `digital-advanced.e2e.mjs` failures on a disposable PostgreSQL 16.16 by starting the API **without** `DIGITAL_PROVIDER_MOCK_URL` — 15/22 passed, 7 failed, every provider item parked in `MANUAL_REVIEW`; with the documented adapter env the same build passed 22/22, proving the failure was a test-bootstrap precondition and not a delivery defect. The script now checks `GET /admin/digital/suppliers` for the `mock` adapter first and exits 2 with the exact restart command instead of a misleading cascade (verified: `EXIT=2` on the unconfigured API). The mock supplier now also simulates an unanswered request and a hard outage, and the suite grew to 29 checks: provider timeout → retryable failure → automatic recovery, retry exhaustion at `DIGITAL_PROVIDER_MAX_ATTEMPTS=3` → review, operator retry after outage, deduplicated delivery (one delivery row and one supplier call for a delivered item), plus the authorization contract (401 unauthenticated, 403 authenticated seller) as separate checks. Regressions on the same database: `digital-commerce` 26/26, `promotions` 24/24, `cms-workflow` 8/8, Jest 10 suites / 50 tests, `tsc --noEmit -p tsconfig.build.json`, `nest build`, `next build`, `prisma validate` all pass. A fresh audit of 25 domains is recorded above; `services/social-ai` and `services/autopromotion-engine` are not wired to the app, and `SocialProductClick`/`SocialFeedEvent` have no writer. Nothing pushed; no browser run.
- Social reels/explore increment (merged): migrations replayed from an empty local PostgreSQL 19 database with zero schema drift, `prisma db seed` succeeded, API typecheck and Jest (8 suites / 38 tests) pass, web typecheck passes, and 45 API end-to-end checks against the local API pass (catalog, feed, reels, explore, detail, view/share, likes/saves/comments, checkout → outbox → Admin notification, seller fulfilment, memberships). Browser interaction, visual review and exact-head CI are not recorded.

## Digital delivery recovery + variant-aware commerce (merged)

- Schema: `DigitalOrderItem.claimOwner` (nullable text) + `claimExpiresAt` (nullable timestamp) with index `(fulfillmentStatus, claimExpiresAt)` (migration `20261201150000_digital_delivery_claims`); `CartItem.variantId` (cascade delete) with widened unique `(userId, productId, variantId)` and index (migration `20261201160000_variant_aware_cart_and_orders`); `OrderItem.variantId` (set null) plus snapshot `variantColorName`/`variantSize`/`variantSku` with index. Additive only; no data rewrite; historical cart/order rows stay as legacy non-variant records.
- Digital recovery: atomic claim acquisition (`UPDATE ... WHERE status IN (QUEUED,FAILED) OR (PROCESSING AND claim expired/legacy-stale) RETURNING`), claim-token verification in `recordProviderResult`, `recoverExpiredClaims()` (expired provider claim → `MANUAL_REVIEW` with explanatory `lastError` + `CLAIM_EXPIRED_REVIEW`; expired local-mode claim → re-queue + `CLAIM_RECOVERED`), code-pool/download "already issued/released" guards, worker runs recovery before the FAILED scan, `retry()`/`deliverManually()` clear claim fields. Attempts counted at claim time and not reset. Provider calls stay outside transactions.
- Variant commerce: `CartItemDto.variantId`; `resolveVariant()` rejects missing/foreign/irrelevant variants; variant-aware cart stock/`maxQuantity`; `addCartItem`/`updateCartItem`/`removeCartItem(…, variantId?)`; checkout validates variant, keys promotion lines `productId:variantId`, snapshots variant on `OrderItem`, decrements variant + product with guarded `updateMany`; `DELETE /cart/items/:productId?variantId=`; seller dashboard, customer order list, seller/admin returns and order tracking surface colour/size/SKU; web `useProductActions(productId, nextPath, variantId?)`, `ProductPurchaseActions` and `ProductVariantShop` variant-aware.
- Shared `apps/api/src/database/stock-restore.ts` (`restoreOrderItemStock`) used by customer cancel, seller reject and expiry sweep.
- Tests: `digital-recovery.e2e.mjs` 17/17 (expired provider claim → review with no supplier call; expired code-pool claim → auto-recover + delivered once; legacy null-claim stale row; two workers → one supplier call; already-delivered protection; live claim not stolen; attempts preserved); `variant-inventory.e2e.mjs` 18/18 (validation, two-line cart, snapshot, exact-variant deduction, last-unit race, cancel/reject/expiry restore, legacy-line rejection, no invented snapshots). Regressions: `digital-advanced` 29/29, `digital-commerce` 26/26, `promotions` 24/24, `cms-workflow` 8/8, Jest 10 suites / 50 tests, `tsc` (api + web) 0, `nest build` 0, `prisma validate` 0, both `migrate diff` checks 0. Nothing pushed.
- Known limitation: `ProductVariant.pricePaisa` is not applied at checkout (not exposed on PDP); pricing stays on `Product.pricePaisa`. Web customer cart/checkout proxies to the real API do not exist (`/api/account/[...path]` serves mock data), so browser add-to-cart cannot reach the real API; API E2E is authoritative.

## Recommended next sequence

The prioritised, sized version of this list (with dependencies and risk) is
[docs/platform/next-development-roadmap.md](docs/platform/next-development-roadmap.md).

1. Add PostgreSQL integration tests for the outbox: atomic domain write + enqueue rollback, concurrent claim isolation, expired-lease reclaim, retry backoff and dead-letter replay.
2. Migrate one low-risk external side effect at a time (SMS/email delivery, courier events) to outbox handlers with provider idempotency keys.
3. Add authorization/ownership/concurrency integration tests for order, return, loyalty and Admin operations.
4. Complete media quarantine retention, private origin controls, cleanup and operational moderation workflow.
5. Choose production provider/infrastructure and implement release/migration/backup/observability procedures before launch.

## Logout unification & mobile logout (2026-12-02, branch freebuff/38b1f903ed538fc3d003b02d)

- Shared `apps/web/src/lib/session-revoke.ts` used by both logout routes; honest failure states (502/503/504, `retryable: true`) without clearing cookie on unconfirmed revocation.
- Mobile logout button added to `MobileOverview` with loading state, duplicate-click protection, accessible label.
- 17 vitest origin/CSRF tests pass; tsc 0; API + web builds pass; API Jest 10/50 pass.
- Desktop logout verified in browser (click → login, cookie cleared, /account → login redirect). Mobile not visually verified (viewport limitation).
- Branch pushed to origin; PR/merge blocked by missing GitHub credentials.

## Storefront + Social frontend completion (2026-12-08, branch `freebuff/27de1b3e3f803659567efed3`)

- **Storefront/catalogue:** remained fully API-driven; added token-AND search
  with relevance ranking (`apps/api/src/modules/catalog/search-rank.ts`, 5 unit
  tests) so an exact/prefix name match outranks a description mention and
  "cotton panjabi" no longer returns every cotton item. Verified live:
  `search=saree` → only `indigo-jamdani-saree`; `search=cotton panjabi` → 2
  matches. Result sets above 300 rows fall back to stable newest-first paging.
- **E2E now proves the production build:** the workflow builds the web app and
  serves it with `next start` before Playwright runs (previously `next dev`), so
  a broken build cannot pass. Local run: **84 passed, 2 skipped, exit 0**
  (catalog + API + social) on Desktop Chrome and Pixel 7.
- **Social Studio:** added the missing demo content seed; fixed a real crash in
  the header (a hook was called inside `onClick`), replaced the one-way theme
  toggle with an accessible Light/Dark/System menu, and fixed dark mode at the
  root cause: the `#hex` utility overrides in `globals.css` were unescaped
  selectors and had never applied, so dark surfaces kept charcoal text.
  Rebuilt the shell as one responsive system (sticky header, tablet icon nav,
  phone tab bar with safe-area, no 390px overflow), wrapped Creator Studio in
  it, added tablet/desktop grids for Explore/Saved, media-aware trending
  thumbnails and neutral comment scrim.
- **Evidence:** API typecheck 0, `nest build` 0, web `tsc` 0, ESLint 0,
  Jest 13/84, `next build` (69 routes) 0, and the Playwright suite above.
  Dark-mode screenshots taken at 1440×900, 834×1112 and 390×844 were reviewed
  by eye; no screenshot-diff baseline or screen-reader pass exists.
- **Not claimed:** UAT sign-off, accessibility audit, real-device testing,
  production deployment.

## Update protocol

Every feature PR updates this ledger, `known_issues.md` and the relevant feature docs. Record PR, commit, exact-head CI evidence, migration state and provider/deployment actions separately. Never mark production-ready from CI alone.


## CI coverage update (2026-12-02)

- Added independent Python 3.12 CI test steps for `services/social-ai` and `services/autopromotion-engine`; each installs its own `requirements.txt` and runs `python -m unittest discover -s tests -v` from its service root.
- This closes the specific gap where those two existing test suites were not run by CI. It does not integrate either service into the product API, nor does it add the separate HTTP E2E, PostgreSQL outbox integration, browser, security, load or accessibility suites.
- Validation status: pending CI for PR head; do not treat the workflow change as verified until that exact run passes.

## Shoppable Social composer + responsive shell (2026-12-08, branch `freebuff/27de1b3e3f803659567efed3`)

- **Product tags are now mandatory for every post and reel.** Enforced in
  `composePost`, `submitPost` (covers the S3/local video complete path) and the
  UI; maximum five approved products, validated against the live catalogue.
  Stories keep the tag optional, as requested.
- **New `/social/create` composer** with Post / Reel / Story modes, drag & drop,
  camera capture, browser resize, alt text, audience/language/location,
  debounced catalogue product picker and a "Buy this look" preview. Posts and
  reels are submitted for moderation in one flow.
- **One responsive shell:** phone top bar + five bottom tabs (Home, Explore,
  Create, Reels, Profile), tablet icon rail from 768px and labelled sidebar
  from 1024px with Shop, Appearance and Account; feed right rail at `lg`.
  Creator Studio's composer now blocks saving without a product tag.
- **Docs:** new [Social UI/UX guideline](docs/social/ui-ux-guideline.md) and a
  new section in [Social Studio](docs/social-studio.md). Known remaining gaps:
  in-browser recording/filters/editing, scheduling, DMs, Close Friends, formal
  accessibility audit, and production deployment.

## Every account is a creator; Creator Studio removed (2026-12-08)

- **Automatic creator identity:** `creator-profile.ts` provisions a unique
  public handle on sign-up, demo login, the first social write, or simply
  opening `/social/me` (`GET /creators/me/profile`). No separate "creator
  profile" gate remains; `creatorContext` no longer rejects accounts without a
  profile. Handler is idempotent/race-safe and covered by 5 unit tests.
- **Creator Studio deleted:** `/social/creator` is now a redirect to
  `/social/me`. The new profile page carries the cover/avatar header, inline
  profile editor, Posts/Drafts/Archive grid with submit/delete, 30-day
  analytics, shop-click count, story archive and saved/blocked/activity links.
  Navigation (rail and phone tabs) points at Profile; create/reel/feed links
  were repointed to `/social/create` and `/social/me`.
- **Docs:** `docs/social-studio.md` and `docs/social/ui-ux-guideline.md` updated.
  Collections and collaboration management currently have API but no UI.

## Account proxy trusted-origin fix (2026-12-09, branch `freebuff/d3f325b1c754f9d38ff3e1c0`)

- **Cause:** `apps/web/src/app/api/account/[...path]/route.ts` carried a second,
  private same-origin check that compared only the `Origin` host with the
  request `Host`. Behind a proxy or on any non-localhost hostname the two differ,
  so every cookie-authenticated account write (add to cart, address save,
  checkout, cancel, wishlist) was refused with `403 Cross-site request rejected`
  even after login. The auth and payments proxies already used the shared
  allowlist, so sign-in worked while the order pipeline did not.
- **Fix:** the account proxy now imports `isSameOriginRequest` and
  `noStoreHeaders` from `apps/web/src/lib/same-origin.ts`; the duplicate check is
  deleted. `apps/api/.env.example` documents `ANAN_APP_ORIGIN` and
  `ANAN_TRUSTED_ORIGINS` for the web process.
- **Verified locally (PostgreSQL 19 disposable database, 49/49 migrations,
  `prisma db seed`):** demo sign-in → cart add with variant → `/checkout` quote
  with per-seller delivery → COD order → `/orders/:id` tracking page, driven in
  a real browser against `next build` + `next start`. `tsc --noEmit` 0,
  `next build` 0, `vitest same-origin` 17/17, `nest build` 0.
- **Not verified:** OTP SMS sign-in (no SMS credential configured; the request
  endpoint answers 503, as designed), SSLCommerz online payment, production
  deployment.

## OTP SMS delivery through BulkSMSBD (2026-12-09, branch `freebuff/d3f325b1c754f9d38ff3e1c0`)

- **Change:** `apps/api/src/modules/auth/otp-delivery.service.ts` now sends the
  verification code through `https://bulksmsbd.net/api/smsapi` when
  `BULKSMSBD_API_KEY` and `BULKSMSBD_SENDER_ID` are set. Request body is
  form-urlencoded (`api_key`, `senderid`, `number`, `message`, `type=text`);
  E.164 numbers become `88017XXXXXXXX`; success is `response_code: 202`.
  `BULKSMSBD_API_URL` overrides the endpoint. The previous generic JSON adapter
  (`OTP_DELIVERY_URL` + `OTP_DELIVERY_TOKEN`) still works and is used only when
  the BulkSMSBD pair is absent.
- **Safety:** the raw code is never logged. A provider error logs the response
  code and provider message only, answers 503, and deletes the challenge row in
  `OtpService.request`, so no usable code is left behind.
- **Config:** `apps/api/src/app.module.ts` validates the three new variables;
  `apps/api/.env.example` documents them. `docs/auth/customer-otp.md` has the
  provider section, error codes and the Bengali-mask (1012) note.
- **Verified:** `nest build` 0. A local mock endpoint drove the compiled
  service: no config → 503; `+8801700000000` → `8801700000000`; body carries
  `api_key`, `senderid`, `number`, `type=text` and the code in `message`;
  `response_code: 202` resolves; `response_code: 1007` answers 503 and logs a
  warning with the provider message only. BulkSMSBD is chosen over the generic
  adapter when both are configured.
- **Not verified:** a live SMS (no real `BULKSMSBD_API_KEY`/`BULKSMSBD_SENDER_ID`
  in this environment, and an API key must never be committed or pasted into a
  chat). Save both values as project secrets, restart the API, then request a
  code for a real number.

## OTP verification system: free mock provider + BulkSMSBD (2026-12-09, branch `freebuff/d3f325b1c754f9d38ff3e1c0`)

- **Provider switch:** `OTP_PROVIDER` = `mock` | `bulksmsbd` | `generic` | `none` | `auto`.
  `auto` uses real credentials when they exist and the mock otherwise. In
  production the resolved provider is never `mock`, and the API refuses to start
  when `OTP_PROVIDER=mock` (config error names the allowed values).
- **Free development path:** `OtpDeliveryService` keeps the mocked message in
  process memory and logs `"event":"otp.delivery","reason":"mock"` with a masked
  phone and no code. `GET /api/v1/auth/otp/dev-inbox?phone=+880…` returns the
  message only while the mock is active; it answers 404 otherwise.
  `OTP_MOCK_FIXED_CODE` works only with the mock, outside production, for the
  allowlisted demo numbers, and only when a live challenge exists.
- **Real path:** BulkSMSBD form post over HTTPS with certificate checks, 10 s
  timeout, `88017…` number conversion, `202` = gateway accepted, every other
  code (1001–1032) answers 503 with a mapped meaning in the log and deletes the
  challenge. HTTP 200 alone is never treated as delivery. The generic JSON
  adapter remains as a fallback.
- **Endpoints:** `POST /auth/otp/send` and `POST /auth/otp/resend` added as
  aliases of `POST /auth/otp/request`, so resend cannot bypass the cooldown.
  New limits: `OTP_EXPIRY_SECONDS` (300), `OTP_RESEND_COOLDOWN_SECONDS` (60),
  `OTP_MAX_ATTEMPTS` (5, `AUTH_OTP_MAX_ATTEMPTS` still wins).
- **Phone identity:** incoming numbers are normalised to E.164 for challenges,
  and user lookups accept both `+88017…` and `017…`, which fixes admin and
  seller OTP login for the seeded demo accounts.
- **Database:** migration `20261209130000_otp_provider_tracking` adds
  `provider`, `providerStatus` and `sentAt` to `OtpChallenge`.
- **Docs:** `docs/authentication/otp-system.md` (architecture, dev setup,
  BulkSMSBD, env table, API, DB, security, tests, production checklist,
  troubleshooting); links from `docs/README.md` and `docs/auth/customer-otp.md`;
  two new open risks in `known_issues.md`.
- **Verified locally (disposable PostgreSQL 19, 50/50 migrations, seed, API
  running from `dist`):** mock flow for customer (existing and new), seller and
  admin with the fixed code; random code read from dev-inbox and verified;
  wrong code 400; replayed code 401; expired code 401; five wrong attempts burn
  the code (401 afterwards); purpose mismatch 401; resend inside cooldown 429;
  invalid phone 400; the OTP response and the audit log never contain the code;
  `OTP_PROVIDER=mock` with `NODE_ENV=production` exits 1 with the config error;
  with `OTP_PROVIDER=bulksmsbd` pointed at a local fake gateway the form body is
  correct, `202` completes verification and `providerStatus=ACCEPTED` is stored,
  `1007` answers 503 and leaves no challenge row, and dev-inbox answers 404.
  `nest build` 0, Jest 16 suites / 117 tests pass.
- **Not verified:** a real SMS. No BulkSMSBD key or Sender ID is configured here
  and no message reached `bulksmsbd.net`.

## Roles, founder admin seed and authorized admin CLI (2026-12-09, branch `freebuff/d3f325b1c754f9d38ff3e1c0`)

- **Audit result:** one role system already existed (`UserRole`: CUSTOMER,
  SELLER, ADMIN, STAFF; `User.role` defaults to CUSTOMER; `email`, `phone`,
  `passwordHash` are unique/nullable; seller approval is `SellerProfile.status`).
  No duplicate role model was added.
- **Gap found and fixed:** `/auth/session` accepted only CUSTOMER and SELLER
  sessions, so an admin who signed in was told the session had expired on every
  page. It now accepts ADMIN and STAFF, still refuses an inactive user and an
  unapproved seller, and returns `name` and `isSuperAdmin`.
- **Founder bootstrap (seed):** `apps/api/prisma/seed-admin.ts` reads
  `INITIAL_ADMIN_EMAIL` / `INITIAL_ADMIN_PASSWORD` (optional
  `INITIAL_ADMIN_NAME`), hashes with scrypt, creates `ADMIN` +
  `isSuperAdmin=true`, writes `ADMIN_PROVISION_BOOTSTRAP` to `AdminAuditLog`,
  is idempotent without resetting the password, refuses to promote an existing
  customer or seller, refuses a second bootstrap, and in production refuses
  unless `ALLOW_INITIAL_ADMIN_SEED=true` for that run. Wired into `prisma db
  seed` and exposed as `pnpm admin:seed`.
- **Additional admins (CLI):** `apps/api/scripts/admin-create.ts`
  (`pnpm admin:create`) prompts with hidden input or reads piped lines, requires
  an active super admin (`--actor` + password, hash-verified) and creates a
  normal ADMIN with `ADMIN_PROVISION_CREATE` recording the actor. It refuses
  non-ADMIN or inactive actors and any already-used email.
- **Admin password sign-in:** `POST /api/v1/auth/admin/login` (IP rate-limited,
  generic errors, timing-equalized) creates the same 30-day session; the web
  proxy `POST /api/auth/admin/login` sets the HttpOnly cookie and
  `/admin/login` now shows an email/password card above the existing OTP form.
- **Role display:** the admin and seller console headers show `SUPER ADMIN` /
  `ADMIN` / `SELLER` and the signed-in email from the session.
- **Database:** migration `20261209140000_super_admin_flag` adds
  `User.isSuperAdmin` (default false). No other schema change.
- **Docs:** new `docs/authentication/admin-provisioning.md` (role
  identification SQL, login and redirect map, seed, CLI, env, security,
  production procedure, recovery, troubleshooting); linked from
  `docs/README.md`; three new entries in `known_issues.md`.
- **Verified locally (disposable PostgreSQL, migrations 52/52, seed, API from
  `dist`):** seed created the super admin and a second run changed nothing; the
  CLI created `second@anan.test` with an audit row and refused a duplicate, a
  wrong actor password and a weak password; `/auth/admin/login` answered 200
  for the owner and the second admin, 401 for a wrong password, an unknown
  email and a suspended account; `/auth/session` returned role ADMIN and
  `isSuperAdmin=true`; a customer demo session got 401 from
  `/admin/notifications` while the admin token got 200; neither password appears
  in the API log. `nest build` 0, Jest 18 suites / 141 tests pass, web
  `tsc --noEmit` 0.
- **Not verified:** production provisioning, a real server run outside this
  sandbox, and admin 2FA (recorded in `known_issues.md`).

## Dual login: email or mobile + password, OTP before purchase (2026-12-09, branch `freebuff/d3f325b1c754f9d38ff3e1c0`)

- **Shipped:** `User.normalizedEmail` / `normalizedPhone` (unique), `failedLoginCount`, `lockedUntil` and the `AuthIdentityLog` table, via migration `20261209150000_dual_identity_password_auth`. One account signs in with an email address or a mobile number and a password; the same row keeps the cart and orders. `POST /auth/signup`, `/auth/login`, `/auth/password/reset{,/request}`, `/auth/phone/{request,verify,change}`, `/auth/email/add`. Public sign-up always creates CUSTOMER. Checkout and payment initiation refuse an unverified number server-side (`403 PHONE_UNVERIFIED`) under both policies; `OTP_VERIFICATION_POLICY` defaults to `BEFORE_FIRST_PURCHASE`. New pages: `/login/reset`, `/account/security`; `/login`, `/signup`, `/seller/login` and `/admin/login` now offer password sign-in with an SMS-code alternative.
- **Evidence:** `nest build` 0, `prisma validate` OK, migration applied to the local database, Jest 20 suites / 158 tests pass (new `identity.spec.ts`, `password-auth.spec.ts`), web `tsc --noEmit` 0 and `next build` 0. Live HTTP run `apps/api/test/dual-auth.e2e.mjs` passed 11/11 with the mock provider: email sign-up, duplicate refusal, add phone, email and phone login to one id, blocked checkout, OTP verify with replay refused, password reset, admin workspace separation, and a public sign-up that stayed CUSTOMER.
- **Not verified:** a real BulkSMSBD send, email ownership (no email provider, `emailVerifiedAt` stays null), and a browser pass over the new screens.

## Recent security and operations updates (2026-12-13, branch `freebuff/d3f325b1c754f9d38ff3e1c0`)

- **CMS dynamic scheduling:** `CmsScheduleWorker` now runs every 60s and calls `flushSchedules()`.
- **Promotion dynamic expiry:** `PromotionScheduleWorker` now expires campaigns/codes by end date.
- **Category cards via CMS:** `TOP_CATEGORIES` section renders dynamically in `CmsHomeSectionsBlock`.
- **Rate limiting:** general API uses PostgreSQL-backed shared store (200/min general, 20/min auth).
- **Fake-order detector:** Python tool at `tools/fake_order_detector`.
- **Security scan:** `scripts/security-scan.mjs` clean.
- **Dependency overrides:** pnpm overrides reduced vulnerabilities (27 → 18).
- **MFA fields:** `User.mfaSecret`, `User.mfaEnabled` added.
- **RLS plan:** `prisma/rls.sql` example (not auto-run).
- **Watchdog:** `scripts/watchdog.mjs` monitors API health.
- **CMS/promotion seed data:** `seed-cms.ts`, `seed-promotions.ts`.
- **Recommended products:** `/catalog/recommended` endpoint.

## Phase 0 + Phase 1 security pass (2026-12-13, branch `main`)

- **Schema drift fixed:** migration `20261213100000_schema_reconciliation`
  adds `User.mfaEnabled`/`mfaSecret` (the seed `P2022` root cause) and drops the
  undeclared `MetaAdAccount_sellerId_adAccountRef_key` index. Fresh empty DB:
  `migrate deploy` + `seed-all.ts` pass, `prisma migrate diff --exit-code` = 0.
- **Admin TOTP MFA shipped:** `apps/api/src/modules/auth/mfa.ts` (AES-256-GCM
  secret, RFC 6238 SHA-1 TOTP, recovery codes), `admin-totp.service/controller`,
  migration `20261213110000_admin_totp_mfa`. Login challenges with
  `mfaMethod: "TOTP"`; recovery code works once; web UI at `/admin/security`
  plus TOTP/recovery input in the admin password form. Live-verified against a
  real DB: enrol → confirm (10 codes) → TOTP login → recovery login → disable.
- **Staff permission policy:** `admin-permissions.ts` + shared
  `SessionService.requireAdminPermission()`; admin session list/revoke now
  requires `sessions:manage` (super admin exempt).
- **E2E gate fixed:** `.github/workflows/e2e.yml` build step now passes
  `ANAN_DEMO_LOGIN=true` (the demo card was baked out of the production build).
  Local Playwright run: **74/74 passed** (catalog + social, desktop + mobile).
- **Evidence:** API Jest 42 suites / 411 tests pass; web `tsc --noEmit` 0,
  `next build` 0; live TOTP flow pass (see above).
- **Not verified here:** GitHub CI on the pushed branch, real production
  deployment, backup/restore rehearsal, real SMS/email providers.

## Phase 2 — product & storefront hardening (2026-12-13, branch `main`)

- **EAN/GTIN check digit:** new `apps/api/src/modules/catalog/gtin.ts`
  (8/12/13/14-digit validation). Generated barcodes now end with the real
  check digit instead of a hash digit, and seller-typed barcodes must pass
  the check digit or the save is refused. `gtin.spec.ts` covers all lengths.
- **Variant identity audited:** cart, order, stock decrement and seller edits
  all key on the same `ProductVariant.id`; order lines snapshot SKU/colour/
  size, and variants used in orders cannot be deleted. No change needed.
- **Approval lifecycle audited:** DRAFT → PENDING_APPROVAL → APPROVED /
  CHANGES_REQUESTED / REJECTED / SUSPENDED with re-approval on live edits,
  image required before submit and before approve. No change needed.
- **SEO validation at submit:** title ≤70 chars, description 70–320 chars,
  image alt text required (`seo-validation.ts` + submit gate).
- **Accessibility audit:** new `apps/web/e2e/accessibility.spec.ts` (axe,
  WCAG 2 AA) found real contrast failures. Fixed: muted grey text
  `#94969F` → `#5F636E` (114 files), brand pink text → `#C21847`, solid
  button pink → `#D61C4E`/`#C21847`, plus a missing select label. Axe now
  passes on home, listing, categories, login and product pages (5/5).
- **Evidence:** API Jest 44 suites / 419 tests pass; web build pass; Playwright
  accessibility 5/5 pass.
- **Not verified here:** GitHub CI on the pushed branch, manual screen-reader
  pass, real barcode scanner test.

## Phase 3 — payments & finance hardening (2026-12-13, branch `main`)

- **Fixed: bKash pre-order advance never reached the ledger.** A validated
  bKash advance set the attempt `PAID` but left `PreOrderReservation.paidPaisa`
  and `PreOrderPayment` empty. Both providers now share
  `applyPreOrderAdvance()`, which also refuses to credit the same transaction
  reference twice.
- **Fixed: abandoned online checkouts held stock forever.** Only personal MFS
  had an expiry sweep. New `OnlineOrderExpiryWorker` (5-minute poll,
  `ONLINE_PAYMENT_WINDOW_MINUTES` default 120) cancels unpaid SSLCommerz /
  bKash-merchant orders past the window: stock restored, coupon and loyalty
  released, stale attempts `EXPIRED`. An order with a PAID attempt is never
  selected.
- **Fixed: payment-review permission vocabulary.** Payments checked a
  hard-coded `PAYMENTS_REVIEW` row; MFS settings checked `PLATFORM_WRITE`.
  Both now accept the shared names (`payments:manage`, `platform:manage`) and
  still honour the old rows. STAFF needs the row; ADMIN keeps full access.
- **Refund rules locked by tests:** partial refunds (two partials summing to
  the payment, a third refused, mismatched confirmed amount → review, amount
  change on one return refused, timeout read back not re-sent).
- **Real sandbox rehearsal script:** `apps/api/test/payment-sandbox-check.mjs`
  (credentials + public HTTPS callback URLs → open a real session → poll to
  PAID). Exit 2 means "not proven".
- **Evidence:** API Jest 46 suites / 436 tests pass; `nest build` 0; API boots
  with `OnlineOrderExpiryWorker` started; the rehearsal script correctly
  reports BLOCKED here (no SSLCommerz store id/password, callback URLs are
  not HTTPS).
- **Still not proven:** a real sandbox transaction, IPN delivery and provider
  refund. Wallet top-up/spend remains unimplemented (needs a nullable
  `PaymentAttempt.orderId` and a stored-value decision).

## Phase 4 — courier & delivery (2026-12-13, branch `main`)

- **Webhook replay protection fixed.** The dedupe key ignored the body, so two
  genuine updates with the same status (two failed attempts) collapsed into one
  and the second was dropped as a "duplicate". The key now includes a hash of
  the raw body: an identical retry is still a no-op, a new payload still
  applies.
- **Webhook storage errors no longer hide.** A failed insert used to answer
  `200 duplicate`; now only a Prisma `P2002` is a duplicate and any other error
  is `503`, so the courier retries.
- **Webhook security verified live** on a local API: no secret → `503` naming
  the missing variable, wrong signature → `401`, unknown provider → `404`.
  Secret comparison is constant-time (`secretMatches`).
- **Retry/DLQ reviewed:** outbox claim/lease, exponential backoff, dead-letter
  and audited admin replay (`outbox-policy.spec.ts`); no live database run.
- **New tests:** `delivery-webhook.spec.ts` (7 cases). Delivery suite 73 tests.
- **Docs:** `docs/shipping/phase4-courier-verification.md` (secrets, headers,
  replay rules, retry/DLQ, live checklist).
- **Not verified:** no courier credential exists here, so no real booking,
  tracking number or courier callback. The rider dashboard has no browser test.

## Phase 6 — digital commerce and background jobs (2026-12-13)

- **Stuck PROCESSING recovered.** Each item is claimed atomically with a token
  and a lease; a worker tick first recovers abandoned claims. Local modes
  (code pool, download) are re-queued; a provider item goes to review because
  the supplier may already have delivered it.
- **Blind retry blocked.** Retrying an item whose supplier call may have
  completed now returns `409` until the operator sends
  `confirmSupplierChecked: true`; the Admin console asks for that confirmation.
- **Double manual delivery blocked.** Manual delivery is refused while a
  supplier claim is still live.
- **Stuck QUEUED orders recovered.** New `processStalledQueuedOrders` sweeps
  orders whose items sat QUEUED for 5+ minutes (crash after `markPaid`). No
  sweep covered that state before.
- **Worker always recovers.** `DIGITAL_RETRY_ENABLED=false` now stops the FAILED
  retry loop only; claim recovery and the stalled sweep always run. The worker
  also runs once at start.
- **Advisory lock removed.** A session advisory lock could stay held on a
  different pooled connection and freeze every later sweep; the E2E run showed
  it. Per-item atomic claims make it unnecessary.
- **New tests:** `digital-recovery.spec.ts` (9), `test/outbox-postgres.mjs`
  (9 checks on real PostgreSQL: dedupe, SKIP LOCKED, lease release, stale ack,
  dead letter).
- **New CI job:** `digital-fulfilment` — migrate from empty, seed, start API
  with a mock supplier, run `digital-advanced.e2e.mjs` (29),
  `digital-recovery.e2e.mjs` (18) and `outbox-postgres.mjs` (9).
- **Verified locally:** 29/29, 18/18, 9/9 on a freshly migrated and seeded
  database; API Jest 452/452; web typecheck and lint pass.
- **Not verified:** a real supplier API call (no credential), and the new CI
  job itself (it runs only on GitHub).

## Phase 7 — CMS, promotions and platform operations (2026-12-13)

- **CMS schedule sweep no longer hides failures.** It wrapped seven tables in one
  `Promise.all(...).catch(() => undefined)`, so one broken table stopped the rest
  and a failed sweep looked like nothing due. Each table now runs on its own; the
  sweep returns counts and failed entity names, and the worker logs them.
- **Missed windows are archived.** A `SCHEDULED` row whose `endAt` passed was
  never published and never archived; it is now archived like a published row.
- **CMS worker is tunable.** `CMS_SCHEDULE_INTERVAL_MS` (10 s – 15 min) and
  `CMS_SCHEDULE_WORKER=false`.
- **Promotion expiry gap closed.** A code whose own `endsAt` was null stayed
  `isActive` after its campaign ended: the Admin list showed a usable code that
  checkout refused. Such codes are now switched off, and a `PAUSED` campaign
  past its end expires too.
- **Capability registry gap closed.** Digital commerce had no rows, so a shipped
  paid feature could not be described from the ledger. Added
  `digital.fulfilment`, `digital.subscriptions` (LIVE) and
  `digital.supplier_api` (PARTIAL, no live supplier proven). Seed total 29.
- **Queue monitoring.** `/admin/platform` counts now include queued and
  dead-letter outbox events, the age of the oldest queued event, and digital
  items in review, with a warning banner when dead letters exist or the queue is
  older than 15 minutes.
- **Watchdog alerting.** `scripts/watchdog.mjs` posts `{ text, level, at }` to
  `WATCHDOG_ALERT_WEBHOOK` (cooldown `WATCHDOG_ALERT_COOLDOWN_MS`), stops
  restarting after `WATCHDOG_MAX_RESTARTS_PER_HOUR` and sends a critical alert
  instead of looping.
- **New tests:** `cms-schedule.spec.ts` (4), `promotion-expiry.spec.ts` (3),
  `scripts/watchdog.test.mjs` (4, added to CI). API Jest 459/459.
- **Verified on real PostgreSQL:** 11 checks — due page published, future page
  untouched, published and never-published ended rows archived, active campaign
  expired, its code deactivated, a live campaign and code untouched.
- **Verified watchdog:** two webhook alerts received; a killed API process was
  restarted and healthy again in 1 s.
- **New docs:** `docs/operations/runbooks.md`.
- **Not verified:** the admin readiness page was typechecked and linted, not
  opened in a browser. No notification is delivered outside the app.

## Phase 8 — production infrastructure preparation (2026-12-13)

Nothing here is a deployment. No host, domain, certificate, provider account or
managed database exists, so every row that needs one stays unproven.

- **Production preflight added.** `scripts/prod-preflight.mjs --file
  .env.production` refuses a development `NODE_ENV`, demo sign-in, a mock SMS
  provider, `DATABASE_URL` on `127.0.0.1`, non-HTTPS public URLs, `CORS_ORIGINS=*`,
  half-configured gateways and couriers, and missing object storage. 8 rules
  with 8 tests (12 tests with the watchdog suite).
- **Backup script added.** `scripts/backup-postgres.sh`: custom-format dump,
  `.sha256` file, refuses a dump under 1 KB, reads the dump back with
  `pg_restore --list`, prunes by age.
- **Restore drill added.** `scripts/backup-restore-test.sh` restores into a
  second database, compares 9 table counts plus applied migrations, and exits 2
  when both URLs point at the same database.
- **New CI job `backup-restore`:** migrate → seed → dump → verify checksum →
  restore into an empty database → compare. It also proves the drill refuses
  its own source.
- **New doc `docs/development/production-readiness.md`:** every checklist row
  marked built, proven or not proven, first-deploy order, backup schedule, RPO/
  RTO steps, monitoring gaps and a load-test plan.
- **Verified:** script logic with stub `pg_dump`/`pg_restore`/`psql` — success,
  dump failure (exit 1), checksum written, row mismatch (exit 1), source
  overwrite refused (exit 2), `bash -n` clean, CI YAML parses.
- **Not verified:** a real `pg_dump`/`pg_restore` cycle (no PostgreSQL client
  binaries in this workspace), the new CI job (never ran on GitHub), DNS, TLS,
  staging and production deployment, production SMS, gateway sandbox, courier
  accounts, load test and a disaster-recovery drill.

## Roadmap Step 6 — Social Studio, first increment (2026-12-13)

The roadmap order is respected: Steps 1–5 were done in earlier phases (with the
named live-provider blockers), Step 6 is the current phase, and Step 7 (digital
workers) and Step 8 (infrastructure preparation) were already completed ahead of
it. Step 9 is not started.

- **AI integration: first real link.** `POST /api/v1/creators/me/assistant/caption`
  now calls `services/social-ai` through a new `SocialAiClient`. Before this,
  no code called that service.
- **Advisory, fail-closed client.** 4 s timeout, no retry storm, invalid or empty
  responses become `null`, and the API answers `503` with a clear reason. A
  moderation decision is never taken from the service.
- **Abuse control.** 10 calls per user per minute through the existing
  PostgreSQL minute buckets; `429` after that.
- **Fixed a real output bug in the Python engine.** `tone: "short"` produced
  `।.` in Bangla; it now produces one clean sentence, with a regression test.
- **Verified live:** uvicorn `:8090` + built API `:4000`; real suggestions,
  `401` unauthenticated, `503` unconfigured, `429` over budget, `400` bad input.
  Python 11/11, API social module Jest 21/21, API build pass.
- **Composer button shipped (web):** `/social/create` now calls the caption
  assistant through `/api/social/me/assistant/caption` and lets the creator
  apply a suggestion or hashtag with one click. The reply stays advisory.
- **Still not built:** feed-ranking, moderation-score, analytics, relevance,
  attribution and media-plan endpoints remain uncalled; order-level
  attribution and creator earnings are unimplemented.

## Digital recovery hardening, follow-up (2026-12-13)

Phase 6 left three gaps in automatic recovery. All three are closed and proven.

- **One bad row no longer stops the sweep.** Each candidate has its own
  transaction and error handling; a failure is logged, counted in `failed`, and
  the rest of the batch still recovers.
- **A human is told.** An expired provider claim writes one
  `DIGITAL_CLAIM_EXPIRED` admin notification (dedupe `digital-claim-expired:<itemId>`),
  so a paid order cannot sit unseen in review.
- **An operator can act now.** New route
  `POST /admin/digital/orders/:id/items/:itemId/release-claim` settles an expired
  claim immediately, refuses a live claim with `409`, refuses a non-PROCESSING
  item, and writes `DIGITAL_CLAIM_RELEASED` to the audit log.
- **Tunable and bounded:** `DIGITAL_RECOVERY_BATCH` (1–100) and
  `DIGITAL_STALLED_QUEUE_MS` (1 min – 1 h), alongside the existing lease and
  interval.
- **Proven live:** with the worker running and **no API request**, a provider
  item with an expired claim reached `MANUAL_REVIEW` with the supplier-uncertain
  marker and its claim cleared; a code-pool item was delivered again; one
  notification was written. Operator release `201`, live claim `409`,
  anonymous `401`. 9/9 checks. New Jest tests 7 (module total 16).
- **Not proven:** a live `SIGKILL` in the middle of a real supplier HTTP call.

## 2026-12-19 — Compact design system (phase 1)
- Shared compact tokens and controls added to `apps/web/src/app/globals.css` (`.compact-*`, `.drawer-*`): 13px body, 12.5px tables, 24px page title, 16px section heading, 12–14px card padding, 44px rows, 32–36px buttons, 36px inputs, 11px badges, 16px gaps.
- Reusable `DetailsDrawer` (`apps/web/src/components/ui/details-drawer.tsx`): right-side drawer on tablet/desktop, full-screen on phone, Escape/backdrop/button close, scroll lock, focus on close button.
- Seller Applications page rebuilt: compact status tabs, desktop table (Store / Email / Date / Status / Actions), mobile compact list, row click opens details drawer with full applicant info, application info, applicant message, internal notes and review actions; "More actions" row menu with Approve / Reject / Mark reviewing.
- Workspace shell compacted: 216px sidebar, 32px nav rows, 48px top bar, tighter main padding, wider 1400px content area.
- Verification: `tsc --noEmit` 0 and ESLint 0 on changed web files. Not yet verified in a browser; other admin/seller pages not yet converted to the compact system.

## 2026-12-19 — Web dead-code cleanup (review)
- Deleted 7 unreferenced files in `apps/web/src` (confirmed no imports, route refs or e2e refs): `components/cms/cms-hero.tsx`, `components/cms/cms-home-sections.tsx`, `components/customer-otp-form.tsx`, `components/product-card.tsx`, `components/social/stories-row.tsx`, `components/social/story-highlights.tsx`, `app/social/creators/[handle]/report-creator-button.tsx`.
- Removed unused exports: `RelatedProductsSection` (`social-promotion-card.tsx`), `SocialShopHint` (`social-shell.tsx`), `CreatorLine` (`social-ui.tsx`), `categoryLabel` (`category-tree.ts`), `getCmsBlogPost` + `CmsBlogDetail` (`cms.ts`), `availablePaymentLabels` (`commerce-policy.ts`), `DEFAULT_CONSENT`/`clearConsent`/`hasConsented` (`cookie-consent.ts`), `PlatformQueueCounts` (`platform.ts`), `privateMetadata`/`noIndex` (`seo.ts`), `clientSentryStarted`/`serverSentryStarted`.
- Kept on purpose: `lib/openui.tsx` (source for the OpenUI CLI spec, per `docs/admin/openui-assistant.md`); web proxy routes `api/cms/media/[id]` and `api/social/media/[id]` (API returns those URLs to browsers); `api/seller-onboarding/public-config` (used by `/sell`).
- Open review note: `apps/web/src/app/api/auth/admin/login/route.ts` has no caller in web source (login uses `/api/auth/password/[...action]`); not deleted because it is an auth proxy and may serve old clients — needs owner confirmation. 66 `@next/next/no-img-element` lint warnings remain (down from 73 after deletions). `api/auth/admin/login` decision register not added to known_issues.
- Verification: `npx tsc --noEmit` 0; `npx eslint src` 0 errors / 66 warnings; web `vitest` has no test files. Not verified: `next build` (sandbox OOM on earlier runs; Vercel build covers it on push), Playwright/e2e not run.

## 2026-12-19 — Connected-services live check (integration audit)
- **Supabase:** project `hzexprsxswnzigbdskov` healthy; prod DB has all media tables and migration `20261219120000_seller_onboarding_control` applied (Sentry error ANAN-API-4 about missing `businessCategorySlug` happened 15:10–15:13 UTC, before the migration finished at 15:28 UTC — already resolved). Storage bucket `anan-public-media` is public, empty, 10 MB limit, images only. Still blocked: `SUPABASE_SERVICE_ROLE_KEY` is not set on Render, so uploads stay on the ephemeral disk.
- **Sentry:** org `anan-49`, projects `anan-web` and `anan-api` are live and receiving events. Open API issues are fail-closed OTP messages (SMS provider not configured) and a pre-migration Prisma column error. Open web issues (`ANAN-WEB-1/2`, `TypeError … reading 'M_ID'` from `app:///executors/200.js`) come from a browser extension, not app code; `sentry-client.ts` now sets `denyUrls` for `app://`, `chrome-extension://`, `moz-extension://` and Safari extension URLs. Web `tsc --noEmit` 0 and ESLint 0 for the file; live deploy not yet re-checked.
- **Better Stack:** 2 uptime monitors live and `up` — `5442378` ANAN Web Homepage (180 s, 4 regions) and `5443495` ANAN API Readiness keyword `"database":"ok"` (300 s, 3 regions). No heartbeats configured (not used). Alerts are email only.
- **Vercel:** project `anan-web` (`prj_ilQ04mZwXLmDAOVZvYorLGl0R0j4`, team `team_mjSM9FpZuspE3KHw1vyWtBe6`) deploys `main` from `dipanjanswapna/anan-`. Production deploy for `3f15727` was BUILDING at check time. Env has Sentry DSNs, `ANAN_API_URL`, origins and Google client id; no `NEXT_PUBLIC_GA_MEASUREMENT_ID`. Vercel Web Analytics is enabled in project features.
- **Render:** API `https://anan-api.onrender.com/api/v1/health/ready` → 200 `{"database":"ok"}`; no deploy needed at check time.
- **Resend:** connected key is send-only (`restricted_api_key`), so domains cannot be listed through the app; docs record only `onboarding@resend.dev` as usable sender. Blocked on a verified sending domain plus `RESEND_API_KEY`/`EMAIL_FROM`/`EMAIL_PROVIDER=resend` on Render.
- **Cloudflare:** connected token still fails with `403 9109 Invalid access token` and R2 is disabled on the account, so DNS/WAF/Turnstile/CDN/R2 cannot be changed from here. Cloudflare Browser Rendering is not used by ANAN code.
- **Google Analytics:** connected account lists 6 GA4 properties, none named ANAN; no `NEXT_PUBLIC_GA_MEASUREMENT_ID` in the web app and no GA4 loader code. In-house analytics (`/api/v1/analytics/*`, `/admin/analytics`) remains the only live analytics.
- **Google Calendar/Docs/Sheets, GitLab:** no runtime integration in ANAN; GitHub is the active repo used by both Vercel and Render; GitLab is unused.

## 2026-12-19 — Any-format media upload (admin media library + CMS media)
- `POST /api/v1/media/assets/upload`: accepts any file type up to 10 MB. Content-type is normalized; the stored extension comes from a shared map (`media-file-types.ts`) or the safe file name. JPEG/PNG/WebP/AVIF still pass magic-byte checks; other types are stored as-is. Alt text is optional (defaults to the file name).
- Local serving (`GET /media/*` and web `/api/media/*` proxy): adds `X-Content-Type-Options: nosniff`; active types (HTML, SVG, XML, JS, CSS) are served as `Content-Disposition: attachment` with `Content-Security-Policy: sandbox`. Web proxy now forwards these headers.
- CMS media storage (`CmsMediaStorageService`): accepts any format as DOCUMENT (PDF, Office, ZIP, text, CSV, audio, ... plus images/GIF/SVG/MP4/WebM), keeps signature checks for JPEG/PNG/WebP/MP4/WebM/PDF and SVG sanitizing; public CMS media route downloads active types as attachments in a sandbox.
- Admin Media management (`/admin/media`): new "Upload file" control accepts any format; non-image assets show a file tile with an open link. Copy updated from images to files.
- Supabase bucket `anan-public-media`: `allowed_mime_types` cleared (all types); `file_size_limit` stays 10 MB (matches the API cap).
- Verification: API `tsc` 0; Jest `media-file-types.spec.ts` + `cms-media-storage.service.spec.ts` 8/8 pass; web `tsc` 0 and ESLint 0 on changed files.
- Live test (2026-12-19, Render deploy `dep-dcjdjfafngtc73de3e9g` live, temp admin user/session created and fully deleted afterwards): PDF, TXT, CSV, ZIP, HTML, MP4 and binary uploads → 201 with correct content type/extension; every download matched the uploaded SHA-256; HTML served as `attachment` with CSP `sandbox`; TXT/PDF/CSV/ZIP/MP4 inline with `nosniff`; fake PNG rejected 409; web proxy upload + download via `/api/media/assets/upload` and `/api/media/media/<key>` 201/200 with matching bytes and `nosniff` headline; permanent delete returned 200 and URL became 404. Test assets: 0 rows left in `MediaAsset`; temp user/session removed. Storage driver is still the local Render disk because `SUPABASE_SERVICE_ROLE_KEY` is not set on Render — files will not survive a redeploy until that key exists.

## 2026-12-19 — Compact design phase 2 (admin + seller console)
- Admin Store management (`admin-stores.tsx`) rebuilt: compact status summary chips, compact filter toolbar, desktop table (Store / Owner / Status / Products / Orders / Actions) with 44px rows, mobile compact list, and right-side `DetailsDrawer` (full-screen on mobile) with follower/delivery/revenue stats, store + owner info, verification request with Approve/Reject + note, status changes, commission %, policies and verification history. All existing endpoints and actions kept; no auto-open of the first store.
- Admin home (`app/admin/(console)/page.tsx`) compacted: compact header, slim guidance strip, compact live queue tiles (5 columns), compact quick action tiles, "Needs a decision" compact cards, "Keep an eye on" and "Run the marketplace" as compact link lists; same links and copy preserved.
- Seller dashboard (`seller-dashboard.tsx`) compacted: smaller gradient header, compact stat cards, tighter recent orders, quick links, pre-orders, selling rules and shortcut row; same data/API calls.
- Verification: web `tsc --noEmit` 0, ESLint 0 on changed files (2 `<img>` warnings in admin-stores). Not yet browser-verified; other admin pages (orders, products, categories, CMS, finance, etc.) and other seller pages (orders, products, finance, store) still use the older spacing.
- **Phase 2 live verification (2026-12-19, commits `ab41da2` + `d7665a1`, Vercel production):** Admin pages `/admin`, `/admin/stores`, `/admin/seller-applications` checked with a temporary admin session (deleted afterwards) at 320/375/390/430/768/1024/1280/1440/1920 px: no horizontal overflow; page title 20px on phone up to 24px on desktop; table row 47px; buttons 32px. Seller Applications details drawer: 460px right-aligned panel on desktop, 375x812 full-screen panel on phone, closes with Escape, no overflow. Found and fixed a grid min-width overflow on `/admin` at 320–390 px (`grid-cols-1` + `min-w-0` on link-list sections; same hardening on seller dashboard). Not verified: Store details drawer with real data (API returned 0 stores), seller console pages in browser (no approved seller account; `/seller/dashboard` redirected to `/seller/login`).

## 2026-12-19 — Seller application password (login only after admin approval)
- Seller application form (`/sell`, `seller-application-form.tsx`) now requires Password + Confirm password (12+ chars). The API `POST /api/v1/seller-applications` requires `password` (12–200 chars, upper/lower case, number, symbol; not containing the email name or starting with a common word). Weak passwords return 400; the API stores only an Argon2id hash in `SellerApplication.passwordHash` and never returns it.
- Login before approval: `POST /api/v1/auth/login` with `workspace: "SELLER"` finds the application by email or mobile number. A correct password gets 403 "still waiting for ANAN approval" (PENDING/UNDER_REVIEW), "not approved" (REJECTED) or "not active yet" (APPROVED without a ready account). A wrong password keeps the generic 401. No session is issued.
- Admin approval (`AdminSellerApplicationsService.review`): copies `passwordHash` to the newly created seller `User`; an existing seller account without a password receives it; an existing password is kept. Approved message updated. Legacy applications without a hash keep the old phone-OTP path. Existing session guard still refuses any non-APPROVED seller.
- Migration `20261219193000_seller_application_password` (`ADD COLUMN IF NOT EXISTS "passwordHash" TEXT`) applied by Render `prisma migrate deploy`; `_prisma_migrations` recorded finished. Existing prod column had been added first by SQL, so the first Render build failed with P3009; the failed row was marked rolled back and the idempotent migration then applied.
- Verification: API Jest `seller-application-password.spec.ts` 7/7 pass; API `tsc --noEmit` 0; web `tsc --noEmit` 0 and ESLint 0 on the form. Live (Render `dep-dcje4lu1egvs73ba45vg`, Vercel `/sell` shows the password fields, temp rows deleted afterwards): weak password → 400; strong application → 201; seller login before approval by email and by phone → 403 waiting; wrong password → 401; admin approval → 200 and password hash copied; seller login after approval by email and phone → 200 + valid session (`SELLER`).
- Not verified: browser form submission through the `/sell` page (only live HTML + API checks); seller OTP sign-in path unchanged; existing pending applications have no password and still need the old OTP route or a manual reset.

## 2026-12-20 — Seller phone OTP removal + TOTP 2FA integration (web)
- Removed all SMS/phone OTP from the seller flow: `SellerApplicationsService` no longer depends on `OtpService`; `phoneVerifiedAt` always null; `SellerOnboardingSettings.otpEnabled` forced false in code (column kept for compat); `code` field removed from `CreateSellerApplicationDto`; approval message updated; deleted `seller-otp-form.tsx`; removed OTP UI from application form, seller login and admin onboarding toggle.
- Enabled seller TOTP 2FA: `CustomerTotpService` now allows SELLER role (session + enrolment + approval check); reused shared bridges `/api/auth/password/customer/totp/*`.
- Added `/seller/security` page + nav link reusing the shared Security Center (TOTP setup/confirm/disable/recovery codes, password, sessions).
- Checks: API `tsc --noEmit` 0; Web `tsc --noEmit` 0; `next build` exit 0; `seller-application-password.spec.ts` 7/7 PASS.
- Not verified: browser click-through of the new seller security page; live TOTP enrolment by a seller account.

## 2026-12-20 — Seller application status page + sub-pages + test
- Added `GET /seller-applications/status?email=` and web proxy `GET /api/seller-applications`.
- Added `/seller/application-status` page (email lookup, status display).
- Added `/seller/security/2fa` and `/seller/security/sessions` redirect pages.
- Added `seller-application-status.spec.ts` (3 tests PASS).
- Checks: API + Web `tsc --noEmit` 0.

## 2026-12-20 — Seller authorization: access-denied page, permission catalog, staff tables, ownership guard
- Added `/seller/access-denied` page.
- Added permission catalog + default role matrix in `authorization/permission-catalog.ts`.
- Added `AuthorizationService` with store ownership guard + 3 tests PASS.
- Added migration `20261220000000_seller_authorization` + schema models: SellerRole, SellerPermission, SellerRolePermission, SellerStaff, SellerStaffPermission, SellerAuthorizationAudit (Prisma validate PASS).
- Checks: API + Web `tsc --noEmit` 0.

## 2026-12-20 — Seller permissions/me API + service test
- Added `SellerPermissionsService` + `SellerPermissionsController` (`GET /seller/permissions/me`).
- Added `seller-permissions.service.spec.ts` (3 tests PASS).
- Checks: API `tsc --noEmit` 0.

## 2026-12-20 — Customer authorization: permission catalog, ownership guard, tests
- Added `customer-permission-catalog.ts` (21 permissions, account status types).
- Added `CustomerOwnershipService` + 3 tests PASS.
- Checks: API `tsc --noEmit` 0.

## 2026-12-20 — Customer authorization: account status guard
- Added `CustomerStatusGuard` + `CUSTOMER_STATUS_KEY` decorator key.
- Checks: API `tsc --noEmit` 0, Web `tsc --noEmit` 0.

## 2026-12-20 — Login & signup page redesign
- Redesigned `AuthLayout` + `PasswordAuthForm` (rounded cards, modern inputs, focus rings). All features intact.
- Preview: login + signup pages verified via browser snapshot + screenshot.
- Checks: Web `tsc --noEmit` 0, dev server ready on port 3001.
