# ANAN — Known issues, risks and launch blockers

> Updated 2026-12-14 (Item 7 auth/integrity pass). Evidence-based risk register. Keep items open until the code fix is merged and verified. “Not verified” is not proof of failure.

## Severity

- **P0 Critical:** data loss, unauthorized access, financial/security incident or launch-stopping outage.
- **P1 High:** production launch blocker or major workflow risk.
- **P2 Medium:** important quality, operations or maintainability gap.
- **P3 Low:** cleanup/non-blocking improvement.

## Open risks

### P1 — Backup and restore are scripted, not yet proven on real PostgreSQL
- **Evidence:** `scripts/backup-postgres.sh` and `scripts/backup-restore-test.sh`
  pass with stub tools (success, dump failure, row mismatch, source-overwrite
  refusal). No `pg_dump` binary exists in this workspace, so no dump of a real
  database has been taken or restored here. The new CI job `backup-restore` is
  the first real run and has not finished on GitHub.
- **Action:** read the first `backup-restore` run, then run the same two
  commands on the server before the first customer and record the timestamps.
- **State:** Open.

### P2 — No load test has been run
- **Evidence:** no k6/autocannon scenario exists in the repository and no
  staging environment exists to run one. The plan (scenarios, ramp, criteria)
  is in `docs/development/production-readiness.md`.
- **Action:** run the plan against staging once it exists; store the numbers
  with the release notes.
- **State:** Open.

### P2 — Notifications exist only inside the Admin console
- **Evidence:** every notification is an `AdminNotification` row (`ORDER_PLACED`,
  `PAYMENT_CONFIRMED`, courier failure, acceptance timeout, chat) with a stable
  dedupe key. There is no email, SMS or push channel, so nobody is told while
  the console is closed, and sellers and customers get no notification at all.
- **Action:** choose a provider, send from the outbox with a `notification:<id>`
  dedupe key, and add a bounce/failure path.
- **State:** Open.

### P3 — New operations surfaces are typechecked, not viewed
- **Evidence:** `/admin/platform` gained outbox and digital queue cards plus a
  warning banner; the API response was checked live, but the page was not
  opened in a browser.
- **Action:** open `/admin/platform` with an Admin session and look at the cards
  and the banner.
- **State:** Open.

### P3 — Digital recovery is proven from a simulated crash, not a real one
- **Evidence:** `digital-advanced.e2e.mjs` (29 checks), `digital-recovery.e2e.mjs`
  (18), `test/outbox-postgres.mjs` (9) and a 9-check live sweep pass against a
  real PostgreSQL, including automatic recovery with no API request, one admin
  alert per expired claim, and an operator release route. The crashed state is
  still produced through Prisma, not by killing a live process with `SIGKILL`.
- **Action:** in staging, kill the API during a supplier call and confirm the
  item lands in `MANUAL_REVIEW` with the `SUPPLIER_MAY_HAVE_DELIVERED:` reason
  and that a blind retry is refused.
- **State:** Open.

### P3 — New `digital-fulfilment` CI job has not run on GitHub yet
- **Evidence:** the job was verified step by step locally (migrate → seed →
  start API → three scripts), but GitHub Actions has never executed it.
- **Action:** watch the first run on `main` and fix any environment difference.
- **State:** Open.

### P2 — Email ownership verification (Item 7, code closed; live needs SMTP)
- **Area:** Authentication.
- **Evidence:** `EmailVerificationService` now issues a signed (HMAC-SHA256,
  `OTP_HASH_SECRET`) single-use token link, stores only its SHA-256 hash in
  `EmailVerificationToken`, spends it atomically, and sets `emailVerifiedAt`
  with an audit log. Provider unconfigured = fail-closed 503. Mail goes
  through the shared `EmailDeliveryModule` (SMTP env; `EMAIL_PROVIDER=mock`
  in-memory proof). `/account/security` carries the verify UI; a `?token=`
  landing verifies and strips the token from the URL. Jest
  `item7-hardening.spec.ts` + live HTTP proof cover verify and replay-refusal.
- **Impact:** Email becomes a proven identity once a real SMTP credential is
  set. Until then receipts/recovery by email stay disabled (503, never silent).
- **State:** Closed in code; real SMTP delivery not verified (no credential).

### P2 — Legacy unverified accounts must re-verify before buying
- **Area:** Authentication migration.
- **Evidence:** The dual-identity migration copies `phoneVerifiedAt` exactly as it was; it never assumes an old number is verified. Accounts imported without that timestamp now hit `403 PHONE_UNVERIFIED` at checkout until they pass one OTP. Item 7 policy: the canonical-phone backfill migration never touches `phoneVerifiedAt`, so a format rewrite does not silently verify anyone; support walks the shopper through one OTP at `/account/security`. Count first with `scripts/report-duplicate-phones.mjs` (also reports unverified rows).
- **Impact:** An affected shopper cannot order until they verify once. This is intended, but support should know before a migration.
- **Action:** Before a live migration, count `User` rows with a phone and a null `phoneVerifiedAt`, and tell support how to walk a shopper through `/account/security`.
- **State:** Open; expected behaviour.

### P3 — Dual-login screens are typechecked, not hand-tested
- **Area:** Web authentication screens.
- **Evidence:** `/login`, `/signup`, `/login/reset`, `/seller/login`, `/admin/login` and `/account/security` pass `tsc --noEmit` and `next build`, and the API flows pass unit and live HTTP tests. No browser pass has been recorded for the new password forms or the checkout verification panel.
- **Impact:** Layout and keyboard behaviour at 360/768/1280 px are unverified.
- **Action:** Manual pass on each screen and on the checkout refusal → verify → retry path.
- **State:** Open; not verified.

### P1 — No verified production deployment or recovery exercise
- **Area:** Infrastructure/operations.
- **Evidence:** Repository has local Compose and target AWS architecture; no deployed ECS/RDS/CloudFront environment or backup/restore/DR exercise is recorded.
- **Impact:** Do not call ANAN production-launched or claim availability SLOs.
- **Action:** Select provider; implement network/security, compute, managed DB, secrets, monitoring, backups, restore/DR and controlled migration release.
- **State:** Open; production not verified.

### P2 — Wallet has a refund credit writer; top-up/payment still absent
- **Area:** Customer account portal/commerce.
- **Evidence:** Coupons redeem at checkout through the central pricing engine. `WalletTransaction` gained a writer: an Admin return refund with method `WALLET` credits the buyer's wallet (unique `refund:<returnId>` reference, idempotent). There is still no top-up or pay-from-wallet path.
- **Impact:** Wallet balance can rise from refunds but cannot be topped up or spent yet.
- **Action:** Add a top-up/payment path only with a payment-gateway decision.
- **State:** Partially closed; refund credit writer implemented and smoke-verified.

### P3 — Account portal not click-through tested
- **Area:** Web/account UI.
- **Evidence:** The new portal, the QR identity panel and the 5-per-row categories grid were verified by TypeScript typecheck, API smoke calls (coupons, wallet arithmetic, orders shape, delete conflict/close) and server-rendered HTML checks. No browser interaction, responsive or screen-reader pass has been recorded.
- **Impact:** Modal, filter and mobile-tile behaviour may still need adjustment at 360/768/1280 px.
- **Action:** Manual pass on sign-in, address modal, order filters, invoice print window and account closure before launch.
- **State:** Partially closed by Item 7: `apps/web/e2e/account.spec.ts` now drives sign-in, profile, role/email/phone display, the security page badges and the signed-out redirect in Chromium (desktop + Pixel 7) through the Storefront & Social E2E workflow. Manual pass on address modal, order filters, invoice print and account closure is still open.

### P3 — Social Studio is automated-tested, not UAT-signed-off
- **Area:** Social Studio UI/UX.
- **Evidence:** `apps/web/e2e/social.spec.ts` now drives the real production build in Chromium at desktop, tablet (834×1112) and phone (390×844) widths: seeded feed/explore/reels/creator/search content, the three-way appearance menu painting actual dark surfaces (`#0f1014` canvas, `#1b1d23` cards, light ink) and persisting across reload, comment-sheet scroll lock and Escape, phone tab bar, tablet icon navigation, and removal of dark document hints when leaving Social. Dark-mode contrast was found and fixed here: every `#hex` utility override in `globals.css` was an unescaped selector and had never applied, so dark surfaces kept charcoal text.
- **Impact:** Interaction regressions on these journeys now fail CI. There is still no screen-reader, zoom or real-device pass, and no visual-diff baseline.
- **Action:** Manual pass at 360/768/1280 px with a screen reader, plus visual sign-off, before launch.
- **State:** Closed for automated coverage; manual accessibility/UAT open.

### P2 — Variant selection is not carried into the cart
- **Area:** Storefront/catalogue.
- **Evidence:** `ProductVariant` provides colour × size SKU/barcode, and the PDP identity card reflects the selection, but `CartItem` still references only `productId`. Selecting "Maroon / M" adds the product, not that variant.
- **Impact:** The bag, order lines and stock cannot tell colours or sizes apart; the SKU shown on the PDP is not the SKU ordered.
- **Action:** Add `variantId` to `CartItem` and `OrderItem` (append-only migration), validate variant stock in cart/checkout, and surface colour/size in bag, orders and seller fulfilment.
- **State:** Open; documented limitation of the local increment.

### P2 — Variants have no seller or Admin editor, and demo barcodes are placeholders
- **Area:** Catalogue data integrity.
- **Evidence:** Variants are created only by `prisma/seed.ts`. There is no product-form UI or API for sellers/Admins to add colours, sizes, SKU or barcode. Seeded barcodes are 12-digit `89` + hash + `0` placeholders, not retail GTIN/EAN-13 codes.
- **Impact:** Real products would need direct database edits, and printed tags could not be scanned.
- **Action:** Seller/Admin variant CRUD with SKU uniqueness conflict handling, EAN-13 check-digit validation/generation, and variant-level stock adjustments.
- **State:** Open.

### P1 — Online payment integration unverified against the real gateway
- **Area:** Payments/finance.
- **Evidence:** SSLCommerz hosted checkout now exists (`PaymentAttempt`, `PaymentNotification` IPN inbox, `/payments/sslcommerz/initiate|ipn|orders/:id`, checkout method selection, result pages). It is covered by 29 mocked tests and the migration replays cleanly, but no real sandbox transaction, IPN delivery or validation response has been observed in this environment.
- **Impact:** The code path is exercised only with mocked provider responses, so gateway-side contract drift (field names, response shape, TLS/IP allowlist) would only appear during a real sandbox run.
- **Action:** Run one sandbox payment end to end with merchant credentials and a publicly reachable `ANAN_PUBLIC_API_URL`, then verify PAID order state, duplicate IPN no-op, failure/cancel cancellation and stock restoration.
- **State:** Open; sandbox run BLOCKED on credentials and public callback URL. The Admin review screen for `REVIEW_REQUIRED` now exists (`/admin/payments-review`, approve-as-paid / reject-and-release with audit and stock/coupon/loyalty release); provider refunds and reconciliation are still absent.

### P1 — Admin privileged account lifecycle and MFA incomplete
- **Area:** Identity/Admin.
- **Evidence:** Admin/Staff authorization and permission checks exist; secure provisioning, authenticator 2FA, recovery and complete permission-management lifecycle are not verified.
- **Action:** Break-glass bootstrap, MFA, recovery, session/device revocation and audit.
- **State:** Open.

### P2 — Authentication security is verified on a disposable PostgreSQL, not in a deployed environment
- **Area:** Identity/Auth.
- **Evidence:** Verified on a disposable PostgreSQL 16.16 (all 43 pre-existing migrations replayed, plus `20261201120000_auth_rate_limit_bucket`): OTP verify → session → `/auth/session` → logout → revoked token rejected; expired and malformed tokens rejected; seller sessions require `APPROVED`; seller context is scoped to the session owner; admin context requires ADMIN or an explicit permission; demo sign-in is refused in production by default, fails safe when `ANAN_DEMO_LOGIN` and `DEMO_LOGIN_ENABLED` disagree, and never relabels an account that owns a demo phone. Distributed IP limits (OTP request 10/IP/15 min, OTP verify 20/IP/15 min, demo 10/IP/15 min, phone 6/15 min) are PostgreSQL counters shared by independent Prisma clients; 40 concurrent requests against a limit of 10 yielded exactly 10 allowed with `count = 40` in one row. A real HTTP run of the built API returned `429` with `Retry-After: 640` and a generic message, including when the caller spoofed `X-Forwarded-For`.
- **Impact:** Not verified in a deployed environment: no browser cookie test, no real SMS provider, no load balancer, no multi-host deployment. The web demo bridge now calls the real API demo endpoint and stores an API-issued hashed session in the HttpOnly `anan_session` cookie; logout via `/api/auth/otp/logout` revokes the API session. Verified by browser (authenticated /account render) and curl (login→session→revoke→401). The repository has no password or Google OAuth flow, so password hashing/reset and OIDC validation have no implementation to assess. Per-IP limits are per-address, so a large NAT/campus network can share one budget (configurable via `AUTH_OTP_REQUEST_IP_LIMIT`).
- **Action:** Browser cookie/CSRF test on a staging origin, real SMS provider run, edge-level (WAF/CDN) limits in addition to application limits, and per-account login throttling once password auth exists.
- **State:** Open; integration-verified on a disposable database only.

### P1 — Media safety and production storage configuration
- **Area:** Product media/Social Studio.
- **Evidence:** Product image upload foundation verifies object metadata/size but does not by itself prove safe decoded content. Social worker scans/normalizes quarantine media; production S3/IAM/bucket/CDN configuration is not verified.
- **Impact:** A successful upload or processing job does not prove public-delivery safety or human content approval.
- **Action:** Private quarantine and approved origins, least-privilege IAM, decode/re-encode, scanner signature refresh, quotas, orphan/retention cleanup, exact-origin CORS and sandbox S3 security tests.
- **State:** Open; code foundation exists, operational configuration incomplete.

### P1 — Courier tracking is seller/Admin-entered
- **Area:** Shipping.
- **Evidence:** Shipment/tracking records exist; no live carrier adapter or verified carrier webhook.
- **Action:** Provider adapters, signed webhooks, replay protection, event dedupe, retry/DLQ and reconciliation.
- **State:** Open; partial.

### P2 — Refunds adjust the seller ledger; no provider payout yet
- **Area:** Returns/finance.
- **Evidence:** An Admin-recorded refund now debits the seller's net share from
  the ledger, reverses the commission snapshot proportionally, can post several
  partial refunds per order (reference-scoped unique key), writes a wallet credit
  for `WALLET` refunds and claws back loyalty points. There is still no provider
  refund/void API, no reconciliation feed and no signed provider evidence.
- **Action:** Add a provider refund adapter and reconciliation only with gateway
  credentials.
- **State:** Ledger side implemented and unit-tested; provider side open.

### P1 — Production migration workflow and clean database evidence
- **Area:** Database/CI.
- **Evidence:** Schema/migration drift was resolved on 2026-12-01 by `20261201140000_schema_drift_alignment` plus schema corrections; the migration chain (49 migrations as of 2026-12-08) replays onto an empty PostgreSQL 16.16 (`prisma migrate deploy`, 49/49; re-confirmed 2026-12-08), `migrate status` reports up to date, and both `prisma migrate diff --from-url` and `--from-migrations` return "No difference detected". Details, per-object audit and data-preservation rehearsal are in `docs/database/migration-drift-resolution.md`. CI (`.github/workflows/ci.yml`) now replays the whole chain on an empty `postgres:16-alpine` service, asserts an empty `migrate diff` from the replayed database **and** from `prisma/migrations` with a shadow database, checks `migrate status` and the integrity constraints/indexes. The workflow is documented in `docs/database/migration-workflow.md`. Still outstanding: the migration has **not** been applied to any shared/staging/production database, no backup/restore rehearsal exists, and the local Compose profile still uses `prisma db push` (local-only, documented).
- **Impact:** A database built from migrations matches the Prisma client, and CI now fails on new drift. A production cut is still untested because no restored backup has been migrated.
- **Action:** Rehearse the cut on a restored backup with the pre-flight orphan queries from the drift doc; decide whether the Compose profile should switch to `migrate deploy`; record the first staging/production deploy with its backup identifier.
- **State:** Drift closed, integration-verified on a disposable database and guarded by CI; production cut still open.

### P2 — Loyalty lifecycle complete; tier perks are status-only
- **Area:** Customer retention/finance.
- **Evidence:** Earn, redemption spend, cancel refund, refund clawback, 24-month expiry and audited Admin adjustments all run through `LoyaltyService` with one ledger. Expiry is a serializable, advisory-locked sweep (`LoyaltyExpiryWorker`, every 6 h) that expires each `ORDER_EARN` row at most once and never below the balance. `POINT_EXPIRY` rows are visible in the customer ledger. Unit tests cover every movement. Live HTTP smoke verified earn-once, redeem, cancel-refund and clawback; the expiry sweep is unit-tested, not yet run against a large staging dataset.
- **Impact:** Tiers currently grant status only; there is no tier-based earn multiplier or free-shipping perk.
- **Action:** Decide tier perks (earn rate or shipping) before advertising them.
- **State:** Lifecycle implemented; tier perks and a staging soak run open.

### P2 — Outbox coverage and PostgreSQL integration tests incomplete
- **Area:** Background processing.
- **Evidence:** The outbox now has schema, transactional enqueue, a `FOR UPDATE SKIP LOCKED` dispatcher with leases, exponential backoff, dead-letter handling, a handler registry, two producers/handlers (`ORDER_PLACED` and `PAYMENT_CONFIRMED`) and Admin inspect/replay routes. `PAYMENT_CONFIRMED` previously dead-lettered because no handler existed; it now writes an idempotent Admin notification. `test/outbox-postgres.mjs` now proves 16 checks against a real PostgreSQL: dedupe enqueue, concurrent `SKIP LOCKED` claims with no double-claim, expired-lease reclaim, stale-owner acknowledgement refusal, dead letters never claimed, rolled-back transactions leaving neither the domain row nor the event, backoff invisibility until `availableAt`, exactly one winner in a racing replay, and handler idempotency under redelivery. A dead-lettered event now also raises exactly one `OUTBOX_DEAD_LETTER` Admin notification (`outbox-dead-letter:<eventId>` dedupe key); the alert write is best-effort and never blocks the dead-letter transition. The integration test also exposed a real race: Prisma `upsert` is read-then-write, so concurrent handlers could fail with P2002; handlers and the alert now go through `upsertByDedupeKey`, which treats a racing duplicate as already-done.
- **Impact:** Delivery is at-least-once only. Do not describe general asynchronous jobs as durable, and do not claim exactly-once delivery or that every side effect is outbox-backed.
- **Action:** Migrate external side effects (SMS/email, courier, payment) one at a time with provider idempotency keys. The PostgreSQL suite runs in CI (`digital-fulfilment` job); confirm it stays green on the merged head. Staging kill (`SIGKILL`) and multi-replica verification remain open (see Digital recovery item).
- **State:** Partially resolved; dispatcher, dead-letter alerting and PostgreSQL integration coverage implemented. Producer migration and staging crash/multi-replica verification pending.

### P2 — CI dependency installation is not frozen
- **Area:** Reproducibility.
- **Evidence:** A `pnpm-lock.yaml` (lockfileVersion 9.0, generated by the pinned pnpm 10.0.0) is now committed and `.github/workflows/ci.yml` installs with `pnpm install --frozen-lockfile`.
- **Action:** Keep the lockfile updated in the same PR that changes dependencies; a frozen install failure means package.json and the lockfile diverged.
- **State:** Resolved in code; confirm the next CI run installs successfully with the frozen lockfile.

### P2 — Logout revocation was previously inconsistent (partially resolved 2026-12-02)
- **Area:** Web auth/logout.
- **Evidence:** OTP logout previously cleared the cookie on any upstream response (incl. 5xx) and demo DELETE cleared without revoking. Now both share `apps/web/src/lib/session-revoke.ts`; cookie cleared only on confirmed revocation (2xx or 401); 5xx/network/timeout → 502/503/504 with `retryable: true`, cookie retained. Mobile logout button added to `MobileOverview`. 17 vitest origin/CSRF tests pass; tsc 0; builds pass. 404 is no longer treated as success (may indicate a missing endpoint).
- **Remaining:** Mobile logout not visually verified (cloud preview viewport is desktop-width; mobile layout hidden). Logout on network timeout retains cookie (honest failure + retry path). Failure-scenario UI not exercised against a mock server.
- **State:** Partially resolved; not browser-verified on mobile.

### P2 — Critical-flow test coverage not complete
- **Area:** QA.
- **Evidence:** CI now installs Python 3.12 dependencies and runs the `social-ai` and `autopromotion-engine` unittest suites independently. The local HTTP E2E scripts (`digital-commerce`, `promotions`, `digital-advanced`, `store-profile`, `cms-workflow`) are still not part of CI. `promotions` and `cms-workflow` may exhaust the demo-login IP limit after repeated runs unless `AUTH_DEMO_LOGIN_IP_LIMIT` is raised. Broad customer/seller/Admin E2E, PostgreSQL outbox integration, security, load and accessibility suites are not demonstrated.
- **Action:** Add disposable-PostgreSQL integration tests; auth matrix; race/idempotency tests; browser E2E; security/load/accessibility scans.
- **State:** Partially improved in code; confirm the new Python CI steps on the exact PR head.

### P2 — API modules have mixed feature ownership
- **Area:** Architecture/AI parallelism.
- **Evidence:** `apps/api/src/modules/sellers` contains seller and Admin operations; `customers` contains profile, commerce and loyalty workflows.
- **Impact:** Shared module/schema/service edits can conflict.
- **Action:** Follow `agents.md`; extract bounded modules incrementally with contract/regression tests.
- **State:** Open; ownership map documented.

### P2 — Social Studio Trust & Safety operations incomplete
- **Area:** User-generated content.
- **Evidence:** Creator posts, reporting, blocking and moderation UI/API foundations exist. Age assurance, appeals, evidence-retention policy, escalation/staffing and full operational controls are not verified.
- **Impact:** Do not enable 18+ or claim public UGC safety operations are launch-ready.
- **Action:** Keep 18+ disabled; implement age assurance, appeals, evidence retention, abuse escalation, staffed moderation and audited policies.
- **State:** Open; partial implementation.

### P2 — Product media workflow and SEO configuration need production validation
- **Area:** Catalog/media/SEO.
- **Evidence:** Product media needs full safe processing and gallery workflow verification. SEO canonical domain/locale URLs must be checked against an owned production domain; current domain ownership is not verified.
- **Action:** Complete seller product-media workflow, gallery controls, owned domain, localized URLs, sitemap/robots/structured-data checks.
- **State:** Open.

### P2 — Social reels metrics and Instagram-style UI need operational review
- **Area:** Social Studio UI/metrics.
- **Evidence:** Views are counted per play and shares per share action; neither is unique reach and reloads can inflate views. Trending ranking is recomputed per request over a bounded 30-day window, not a personalized recommendation model. The feed, Reels, Explore, post detail, creator profile, search and Saved/Notifications states now run in `apps/web/e2e/social.spec.ts` against the production build in Chromium on desktop and phone viewports; accessibility and real-device review are still missing.
- **Impact:** Do not report views as reach or impressions, and do not treat the UI as UAT-approved or accessibility-audited.
- **Action:** Add unique-view design with privacy review, precomputed trending if volume grows, and a screen-reader/real-device pass before launch.
- **State:** Open; implementation present, verification partial.

### P2 — Brand v2 restyle and category hierarchy are not click-through verified
- **Area:** Storefront/Social UI, catalogue hierarchy.
- **Evidence:** The Playwright suite (84 passing checks, 2 intentional skips) runs against `next build` + `next start`, not `next dev`: home rails and self-scrolling category rail, category tiles, listing search/sort/filters, pagination, deals, PDP variants and demo add-to-cart on desktop and Pixel 7. The API tree/filter contract is exercised against local PostgreSQL (`/catalog/categories` returns the depth-first tree with aggregated counts). No screenshot-diff baseline and no screen-reader pass exist, so hover mega menus, the mobile drawer and swipe gallery remain manually unverified.
- **Impact:** Do not report the redesign as visually approved or accessibility-audited. Do not claim the migration is deployed anywhere beyond the local dev database.
- **Action:** Browser review at mobile/tablet/desktop widths, keyboard and reduced-motion pass, then visual sign-off before launch.
- **State:** Open; implementation present, verification partial.

### P2 — No Admin UI for the category tree
- **Area:** Catalogue administration.
- **Evidence:** `Category` supports `parentId`/`sortOrder` and the storefront reads the tree, but there is no Admin create/edit/reorder endpoint or screen. Category changes currently require the seed or a reviewed SQL/Prisma task.
- **Impact:** Operations cannot reorganise the catalogue without a developer.
- **Action:** Add authenticated Admin category CRUD with cycle prevention and product-count guardrails before sellers depend on frequent reorganisation.
- **State:** Open.

### P2 — Capability registry covers only part of the platform's public claims
- **Area:** Platform policy copy.
- **Evidence:** 25 capabilities are seeded, but only 11 have a consumer: five on the product page, the four payment rows at checkout, and five on the Seller Centre dashboard (two overlap). The help centre, membership loyalty copy, Social Studio pages and home/footer trust copy still hardcode acceptance, return-window, loyalty, media and payment rules. Support targets and launch phases render from their own tables rather than the `support.sla` and `launch.path` rows.
- **Impact:** The registry looks like a platform-wide source of truth while an Admin status change reaches only the integrated surfaces. Readers of the uncovered pages can be told something the ledger contradicts.
- **Action:** Wire the listed surfaces to their keys, or remove the unconsumed rows, before the registry is described as the single source of truth. Treat the [coverage map](docs/platform/capability-registry.md#coverage-map) as the accurate scope until then.
- **State:** Open.

### P2 — Platform status can be changed without implementing the feature
- **Area:** Admin platform readiness.
- **Evidence:** `PATCH /admin/platform/capabilities/:key` changes the public status and summary, and the surfaces listed in [the coverage map](docs/platform/capability-registry.md#coverage-map) read the affected rows. Only the `AdminAuditLog` records the change; there is no approval workflow or automatic check that the underlying code exists.
- **Impact:** An Admin could mark a planned payment or payout as live, and the product page, checkout or Seller Centre would immediately repeat the claim. Copy on surfaces outside the coverage map does not change, so the ledger and the UI can disagree.
- **Action:** Keep policy edits with release sign-off, add a code-backed verification checklist per capability before beta, and review the audit log during QA.
- **State:** Open (partially mitigated 2026-12-13: `GET /admin/platform` now returns a per-capability `verification` result from live sources — payment gateway availability, courier credentials, digital supplier env, Meta config — and `PATCH` refuses a LIVE claim with ConflictException (409) when the check fails. HTTP proof: sslcommerz LIVE refused 409 in an unconfigured environment. Provider credentials are still required before any payment/courier row can honestly be LIVE.).

### P3 — New console shells are not click-through tested
- **Area:** Admin console and Seller Centre UI.
- **Evidence:** `tsc --noEmit` and `next build` pass for the new workspace shell, route groups, drawer and sign-in layouts, but no browser interaction (drawer, active nav, sign-out, mobile widths) was recorded.
- **Impact:** A visual or focus regression could reach review unnoticed.
- **Action:** Sign in as demo Admin and Seller and walk the sidebar, mobile drawer and one order action per role before merging.
- **State:** Open.

### P2 — Store profile system is a first release with deferred commerce controls
- **Area:** Seller storefronts.
- **Evidence:** Profile, public storefront, policies, verification, collections, announcements, replies, follows and Admin management are implemented and pass the local 22-check HTTP E2E. Seller store campaigns, seller-side digital authoring, follower notification limits/unsubscribe, product-view analytics, custom domains and a drag-and-drop builder are absent. The storefront data fetch revalidates every 60 seconds, so seller edits are not immediate.
- **Impact:** Do not describe the store system as a complete storefront platform. A seller cannot yet launch a store-scoped promotion or create a digital product, and customers receive no follow notifications.
- **Action:** Implement the deferred seller campaign and digital-authoring paths through the existing pricing and digital modules, then add notification preferences with frequency caps. Browser and visual review of `/seller/store`, `/admin/stores` and `/stores/<slug>` is still required.
- **State:** Open; implementation present for the first release, verification partial.

### P1 — Seller settlement records external transfers but does not move money
- **Area:** Seller finance and payouts.
- **Evidence:** Delivered-order ledger, hold, payout request and Admin approve/reject/mark-paid are implemented and exercised locally. `SellerPayout.payoutReference` is entered by Admin after an external transfer; there is no bKash disbursement, bank API, signed provider callback or reconciliation. Commission policy is now explicit: seller-funded discounts lower the base, platform-funded discounts are added back, and Admin sets a platform default plus per-store rates with a change trail (`/admin/commission`). Commission is snapshotted on `SellerOrder`; refunds reverse the seller net share including proportional commission.
- **Impact:** A Seller can see and request a balance, but ANAN cannot pay it automatically. Do not describe payouts as automated or production-ready.
- **Action:** Decide commission/reimbursement policy, integrate a disbursement provider with signed callbacks, add negative-balance and dispute-hold handling, then add duplicate-delivery/refund and concurrent-payout tests plus browser UAT.
- **State:** Open; implementation present, providers and browser verification absent.

### P2 — Product approval states are collapsed compared with the full publishing model
- **Area:** Seller Product Studio / Admin review.
- **Evidence:** `ProductStatus` has `DRAFT`, `PENDING_APPROVAL`, `APPROVED`, `CHANGES_REQUESTED`, `REJECTED`, `SUSPENDED` and `ARCHIVED`. `APPROVED` is also the public/live state, so there is no separate `PUBLISHED` state, no Admin "start review" claim (`UNDER_REVIEW`), no scheduled publishing and no bulk approval. `CHANGES_REQUESTED` and revision history were added and verified by HTTP.
- **Impact:** The mandatory no-approval-no-publishing rule is enforced, but the dashboard cannot show the finer pending vs actively-reviewing distinction from the product brief, nor schedule a release.
- **Action:** Add an explicit review-claim state/assignee, separate approved from published if release control is needed, then add scheduled publishing and bulk review with per-item audit.
- **State:** Open by design; current approved-means-published mapping is documented.

### P1 — A paid digital provider item can stall in `PROCESSING`
- **Area:** Digital commerce/delivery durability.
- **Evidence:** `digital-fulfillment.service.ts` commits `attempts + 1` and
  `fulfillmentStatus = PROCESSING` inside a transaction, then calls the supplier
  **outside** it and records the result in a second transaction. If the API
  process exits between those two steps, the item stays `PROCESSING`.
  `DigitalRetryWorker.tick()` selects only `FAILED`, and `retry()` resets only
  `FAILED`/`MANUAL_REVIEW`, so nothing recovers a `PROCESSING` item automatically.
- **Impact:** A customer who paid can be left without delivery until an operator
  inspects the order by hand. No duplicate-supplier-call protection is lost, but
  the retry guarantee does not cover a crash mid-call.
- **Action:** Add a claim timestamp/lease to `DigitalOrderItem` (append-only
  migration) and have the worker sweep `PROCESSING` rows older than the provider
  timeout, with `attempts` still bounding the total.
- **State:** Open; found by reading the code, not reproduced (a kill between the
  two transactions is the repro).

### P2 — Social AI and auto-promotion services are not connected to the app
- **Area:** Creator Studio/growth.
- **Evidence:** `services/social-ai` and `services/autopromotion-engine` are
  standalone FastAPI apps with their own tests, but no file under `apps/api` or
  `apps/web` references them: there is no client, queue, credential, quota or
  route. Only `services/social-media-worker` is called from the API.
- **Impact:** Do not describe Creator Studio caption/hashtag/auto-promotion
  features as implemented; the code exists but no user can reach it.
- **Action:** Add an authenticated server-side client with per-user quota and a
  provider key, wire it into post composition behind a capability flag, add
  moderation for generated text, and run both Python suites in CI.
- **State:** Open; services exist, integration missing.

### P2 — Social commerce records no attribution
- **Area:** Social commerce/creator earnings.
- **Evidence:** `SocialPostProduct` tagging is written by
  `PATCH /social/posts/:id/products`, but `SocialProductClick` and
  `SocialFeedEvent` have no reader or writer anywhere in `apps/api` or
  `apps/web`, and `Order`/`OrderItem` carry no creator or post reference.
- **Impact:** A creator cannot be credited for a sale, so affiliate payouts and
  "creator revenue" reporting cannot be built on the current data.
- **Action:** Record an attributed click on the tagged-product tap, carry an
  attribution token into checkout, persist it on the order, and define the
  commission rule before any creator payout is promised.
- **State:** Open; tables exist unused.

### P2 — Admin RBAC is role-only outside the digital module
- **Area:** Authorization.
- **Evidence:** `AdminPermission` is read only by `digital-auth.ts`
  (`DIGITAL_MANAGE`). `admin-products`, `admin-membership`,
  `admin-notifications`, `admin-seller-applications` and `product-images`
  services compare `session.user.role !== "ADMIN"` directly, so a `STAFF` user
  cannot be granted a narrow Admin scope there, and no staff 2FA exists.
- **Impact:** Staff access is all-or-nothing: the only way to let a staff member
  review products is to make them a full Admin.
- **Action:** Introduce one shared Admin guard that checks a permission key per
  route, backfill grants for existing Admins, and add 2FA before staff accounts
  are issued.
- **State:** Closed in code (2026-12-13, uncommitted on this branch) — fixed
  by the central `AdminAccessService` guard in `apps/api/src/modules/auth/`;
  every admin service now resolves its actor there through `anyAdmin` /
  `require` / `anyOf`, service-private session+permission lookups are gone,
  and pre-existing legacy rows (`PRODUCT_REVIEW`, `PLATFORM_WRITE`,
  `CMS_PUBLISH`, …) keep working via `LEGACY_PERMISSION_ALIASES`. ADMIN and
  super-admin accounts keep full console access with no rows; a STAFF account
  needs the canonical row. CMS `canManage`/`canReview`/`canPublish` now derive
  from the one `content:manage` permission (the publish-only nuance of the old
  three flags is dropped). Full API Jest is 52 suites / 485 tests green,
  `nest build` and `tsc --noEmit` pass, and live HTTP on the rebuilt API
  proves the allowed/refused paths (demo ADMIN with no rows → 200 on
  `/admin/payments/review`, `/cms/admin/overview`, `/admin/platform`;
  CUSTOMER and missing token → 401). Not yet proven: a real STAFF account in
  PostgreSQL (only Jest-level mocks, no seeded STAFF exists) and a green CI
  run on the exact head — both are the next evidence step, not a code gap.
  Backfill of grants is unnecessary because ADMIN/super-admin pass with no
  rows; add 2FA is already enforced by the separate MFA increment.

### P3 — The advanced digital E2E still is not part of CI
- **Area:** QA.
- **Evidence:** `digital-advanced.e2e.mjs` now fails fast (exit 2) when the API
  under test has no `mock` provider adapter, and passes 29/29 with it, but CI
  still does not start the API + mock supplier, so a regression in the provider
  delivery, retry or authorization contract is only caught manually.
- **Action:** Add a CI job that boots the API on a disposable PostgreSQL with the
  documented `DIGITAL_PROVIDER_*` env, runs the five E2E scripts, and fails on a
  non-zero exit (2 counts as blocked, not as a pass).
- **State:** Open.

## Resolved (2026-12-01, advanced E2E repair and feature audit)

- **P2 — `digital-advanced.e2e.mjs` reported 6 misleading failures.** Root cause
  was the API under test being started without `DIGITAL_PROVIDER_MOCK_URL`, so
  the engine correctly parked every provider item in `MANUAL_REVIEW`. Proven on a
  disposable PostgreSQL 16.16: 15/22 without the adapter, then 22/22 with it on
  the same build and database. The script now verifies the adapter precondition,
  prints the exact restart command and exits 2 instead of a cascade of failures.
  The mock supplier additionally simulates an unanswered request and a hard
  outage; the suite is now 29 checks and covers provider timeout and recovery,
  retry exhaustion to review, operator retry, deduplicated delivery and the
  401-vs-403 authorization contract. `digital-commerce` 26/26, `promotions` 24/24,
  `cms-workflow` 8/8, Jest 50/50, `tsc`, `nest build`, `next build` and
  `prisma validate` still pass.

## Resolved (2026-12-01, schema-drift follow-up review)

- **P1 — CMS approve/publish wrote a renamed column.** `cms.service.ts` built the
  update payload as a dynamic record, so writing `approvedByUserId` after
  `20261201140000_schema_drift_alignment` renamed it to `approvedById` compiled but
  failed at runtime for pages, banners, sections, campaigns, blog posts and
  announcements. `CmsHeroSlide`, which kept the old name, would have broken under a
  blanket rename. Fixed per entity; pinned by `apps/api/src/modules/cms/cms.service.spec.ts`
  and exercised end to end by `apps/api/test/cms-workflow.e2e.mjs` (8/8: page
  submit → approve → publish, hero approve, public home), with the stored
  `approvedById` / `approvedByUserId` values read back from PostgreSQL.
- **P2 — `prisma db seed` failed on a fresh database.** `seed-all.ts` imports
  `seed.ts`, whose top-level `main()` started a second concurrent pass that raced on
  the `CategoryAttributeOption(attributeId, value)` unique index. `seed.ts` now
  self-runs only as the entry point; the full seed completed on an empty database
  and the API could be started from it.
- **P3 — `DigitalOrder.promoCode` had no writer.** The digital checkout now stores
  the applied code and the order view returns it; `promotions.e2e.mjs` passes 24/24
  and the stored rows match the quoted discounts.

Open, unchanged by the follow-up: the CMS tables have no index on the new
`approvedById` columns (fine at current content volume), the corrective migration
has not run on a shared database, and no browser/browser-cookie verification exists.

### RESOLVED — Variant price override is applied at checkout
- **Area:** Catalogue/cart/checkout.
- **Evidence:** `ProductVariant.pricePaisa` exists in the schema but checkout still prices on `Product.pricePaisa`; the PDP does not expose a variant price.
- **Impact:** A variant with a different selling price cannot be charged correctly until the PDP and cart send the variant price.
- **Action:** Expose `pricePaisa` on `ProductVariant` in the PDP and apply it as the line unit price in cart/checkout when set.
- **State:** Open; documented limitation of this increment.

### P2 — Web customer cart/checkout proxies (resolved in this increment)
- **Area:** Storefront/web.
- **Evidence:** `apps/web/src/app/api/account/[...path]/route.ts` now forwards to the real NestJS API with an explicit route/method allowlist, Bearer token from the HttpOnly `anan_session` cookie, CSRF origin checks, no-store headers and `variantId` query/body forwarding. Mock demo tokens are rejected (API session validation); real OTP/API-demo sessions work. Verified by curl: cart GET 200, anonymous 401, cross-origin mutation 403, method-not-allowed 404, backend errors propagated.
- **Impact:** Browser add-to-cart/checkout can now reach the real API. The web demo-login bridge still issues stateless mock tokens that the API cannot validate, so demo-mode cart calls remain limited to development accounts signed in via the API demo endpoint; production uses OTP sessions.
- **State:** Resolved for real sessions; demo-mode limitation documented.

### P2 — Legacy cart/order lines without variant identity
- **Area:** Data compatibility.
- **Evidence:** Historical `CartItem`/`OrderItem` rows have null `variantId` and no variant snapshot. `resolveVariant()` rejects variant-less lines on variant products, so those shoppers are asked to remove and re-add the item.
- **Impact:** Existing baskets for newly variant-enabled products need a re-add; historical orders remain readable as legacy non-variant lines.
- **State:** Open; documented limitation, no data rewrite performed.

### P3 — Digital recovery transaction timeout sensitivity
- **Area:** Digital commerce/worker.
- **Evidence:** `recoverExpiredClaims()` and `recompute()` run inside Prisma interactive transactions; under load the default 5s timeout expired (9310ms observed locally) and left the order in `QUEUED` while the item was `MANUAL_REVIEW`. Timeouts raised to 30s.
- **Impact:** If recovery work grows, recompute may still need batching or a separate job.
- **Action:** Monitor; split recompute into a follow-up if it exceeds 30s.
- **State:** Mitigated; keep under observation.

## Verification run — 2026-12-08 (local, disposable PostgreSQL)

Scope: clean install from `pnpm-lock.yaml`, empty PostgreSQL 16.16, full migration chain,
seed, the built NestJS API and the Next.js dev server. Results:

- `pnpm install --frozen-lockfile`: 0 (904 packages).
- `prisma validate`, `prisma migrate deploy` 49/49, `migrate status` up to date, `migrate diff --from-url`
  "No difference detected".
- `prisma db seed`: completes and seeds 95 categories, 20 attributes, 3 demo accounts, 2 coupons,
  25 capabilities, 4 support targets, 3 launch phases, 6 digital product types — but **0 products
  and therefore 0 variants** (open P2 below).
- `@anan/api` Jest: 12 suites / 79 tests pass; the separate `test:auth` (26 `node:test` checks) and
  `test:auth:integration` (9 checks against the disposable PostgreSQL) suites also pass. `@anan/web`
  Vitest 17/17; `tsc --noEmit` 0 errors in both apps; `next build` succeeds; storefront `eslint` 0 errors.
- Python: social-media-worker 17, social-ai 10, autopromotion-engine 12 — all pass.
- HTTP E2E against the built API and real PostgreSQL: store-profile 22/22, variant-inventory 18/18,
  promotions 24/24, cms-workflow 8/8, digital-commerce 26/26, digital-advanced 29/29,
  digital-recovery 17/17 (144 checks). The three digital suites need `DIGITAL_CODE_SECRET` and
  `DIGITAL_PROVIDER_MOCK_URL=http://127.0.0.1:4555/fulfill` on the API under test, and a demo-login
  rate limit high enough for repeated runs.
- Auth boundary smoke: anonymous 401 on `/customers/me`, `/sellers/me/store` and `/admin/*`; a customer
  token is refused on admin/seller routes (401/403); an admin token gets 200 on `/admin/*` and 401 on
  `/customers/me`; a foreign-origin CORS preflight returns no `Access-Control-Allow-Origin`. Helmet
  headers (CSP, HSTS, nosniff, frame options, no-referrer) are present.
- Storefront smoke: 18 representative routes return 200 and 126 internal links gathered from seven
  pages all resolve.
- Not covered by this run: browser interaction, mobile widths, screen readers, real SMS/payment/courier
  providers, Docker (no daemon in the verification environment), production deployment, and the social
  posting/moderation flows (no automated suite exists for them).

## Resolved (2026-12-08, repository and pipeline review)

- **P1 — CI ran zero API unit tests.** `.github/workflows/ci.yml` called
  `pnpm --filter @anan/api test -- --runInBand`. pnpm forwarded a literal `--`, Jest treated it as a
  test-path pattern, matched nothing, and `--passWithNoTests` turned that into a green step — so the
  "Run API unit tests" job proved nothing. The workflow now runs
  `pnpm --filter @anan/api exec jest --runInBand`, the API `test` script no longer uses
  `--passWithNoTests`, and the real suite is 12 suites / 79 tests.
- **P3 — A tracked `apps/web/package-lock.json` sat inside a pnpm workspace.** It made Next.js infer
  multiple lockfiles and invited a diverging `npm install`; removed.
- **P3 — Root `pnpm lint` exited 1.** `apps/api` declared `eslint .` without an ESLint dependency or a
  config file, so `pnpm -r lint` always failed. The API has no lint configuration; root `lint` now runs
  the storefront (which has `eslint.config.js`), and API quality is covered by `typecheck`, Jest and the
  HTTP E2E suites. Adding ESLint to the API remains a choice, not a hidden failure.
- **P3 — Python bytecode was untracked noise.** `.gitignore` now ignores `__pycache__/`, `*.py[cod]` and
  `.pytest_cache/`.

## Open after the 2026-12-08 review

### P2 — A fresh seed has no demo catalogue
- **Area:** Local development/seed data.
- **Evidence:** `apps/api/prisma/seed.ts` seeds categories, demo accounts, coupons, variants *for
  existing products* and platform policies, but never creates a `Product`. It therefore reports
  `Seeded 0 demo colour/size variants across 0 products`, and the demo catalogue queries described in
  `docs/catalog/category-hierarchy.md` (a Punjabi in `men-panjabi`) cannot be reproduced from the
  repository alone. On a clean database the storefront lists nothing until a seller flow or the HTTP
  E2E fixtures create products.
- **Impact:** A developer following `README.md` gets an empty shop; the catalogue documentation
  overstates what the seed provides.
- **Action:** Add a deterministic demo catalogue (demo seller, approved products with images placed in
  seeded categories) or correct the docs to state that the seed creates no products.
- **State:** Open; deliberately not changed here because the demo catalogue contents are a product
  decision, not a bug fix.

### P3 — The digital E2E scripts misreport demo-login rate limiting
- **Area:** QA tooling.
- **Evidence:** `digital-advanced.e2e.mjs` and `digital-recovery.e2e.mjs` authenticate three demo roles,
  then read `adapters` from `GET /admin/digital/suppliers`. With the default
  `AUTH_DEMO_LOGIN_IP_LIMIT=10` per 15 minutes, a few sequential suite runs exhaust the budget, the login
  helper yields no token, that request returns 401, and the scripts print
  "BLOCKED: no provider adapter named \"mock\" is configured". The same API and build passed 29/29 and
  17/17 once the limit was raised, which proves the provider adapter was configured all along.
- **Impact:** A misleading diagnosis: the operator is sent to provider configuration when the real cause
  is auth throttling.
- **Action:** Assert that each demo login returned a session token and exit 2 with that reason before
  checking adapters; document raising `AUTH_DEMO_LOGIN_IP_LIMIT` for repeated local runs.
- **State:** Open; scripts unchanged.

### P2 — No real BulkSMSBD transaction observed
- **Area:** Authentication/SMS delivery.
- **Evidence:** `OtpDeliveryService` posts the documented BulkSMSBD form over HTTPS and is covered by
  21 unit cases plus an end-to-end run against a local fake gateway (`202` accepted, `1007` rejected,
  challenge removed, `providerStatus` written). No request has reached `bulksmsbd.net` from this
  repository, because no real API key or approved Sender ID exists here.
- **Impact:** Contract drift (field names, response body, IP allowlist, Bengali masking) would appear
  only on the first real send.
- **Action:** Set a rotated `BULKSMSBD_API_KEY` and `BULKSMSBD_SENDER_ID` as API secrets,
  `OTP_PROVIDER=bulksmsbd`, then send one code to an authorised number and watch the log for
  `reason":"provider-rejected"`.
- **State:** Open; provider code verified against a fake gateway only.

### P2 — Seeded demo accounts store local phone numbers, not E.164
- **Area:** Authentication/data integrity.
- **Evidence:** `prisma/seed.ts` writes `01700000000/1/2`, while OTP-created accounts store
  `+88017…`. `OtpService` now normalises to E.164 for challenges and looks up both shapes, so admin and
  seller OTP login works for the seeded numbers. The database still holds two rows for the same person
  if an OTP sign-up used a seeded number before this fix.
- **Impact:** Existing duplicate rows keep separate sessions and history; a unique phone constraint
  cannot be added until data is merged.
- **Action:** One-off data merge to E.164 plus a `User.phone` uniqueness review, then normalise the
  seed to E.164.
- **State:** Partially closed by Item 7: seed + demo accounts now store canonical
  E.164 and `normalizedPhone: phone` directly; append-only migration
  `20261214130000_canonical_phone_backfill` rewrites format-only rows to
  canonical form when no other account owns the canonical number (never
  touches `phoneVerifiedAt`); destructive merge stays operator-reviewed via
  read-only `scripts/report-duplicate-phones.mjs` (exit 1 = groups found).
  Existing production duplicate groups still need the operator pass.

### P1 — Administrator second factor (Item 7, code closed; enrolment is operational)
- **Area:** Authentication/security.
- **Evidence:** TOTP + verified-phone OTP already exist (`mfa.ts`,
  `AdminLoginService.createChallenge`). Item 7 makes it fail-closed:
  STAFF/ADMIN password-only login now returns `403` with NO session when the
  account has no second factor (no verified phone, no TOTP) or when
  `OTP_HASH_SECRET`/`MFA_ENCRYPTION_SECRET` is unset — crypto-less mode
  disables both challenges because OTP codes are HMAC-hashed with that secret.
  Accounts with a factor get the `mfaRequired` challenge as before. Proven by
  `item7-hardening.spec.ts` and live HTTP (no-MFA 403 + no session row,
  verified-phone challenge, CUSTOMER on admin route 403).
- **Impact:** A stolen admin password alone no longer opens the console. An
  existing production admin with no factor enrolled will be refused until
  enrolled — provision the factor (verified phone or TOTP) before deploy.
- **Action:** Enrol every production ADMIN/STAFF factor before enabling; keep
  secrets set. WebAuthn remains a future increment (see Blocked in handoff).
- **State:** Closed in code; production enrolment is an operator step.

### P2 — Password hashing Argon2id migration (Item 7, closed)
- **Area:** Authentication/security.
- **Evidence:** `hashPassword()` now writes Argon2id (OWASP m=65536, t=3, p=4);
  `verifyPassword()` still verifies legacy scrypt rows; successful login
  transparently rehashes (`passwordNeedsUpgrade`). Proven by
  `item7-hardening.spec.ts` (signup/reset write `$argon2id$`, legacy scrypt
  verifies) and live readback of `$argon2id$` in the database.
- **State:** Closed.

### P2 — Only one customer-role label is shown in the account portal (Item 7, closed)
- **Area:** Web UI.
- **Evidence:** API now sends `role` + `emailVerifiedAt` on session/profile;
  the account portal profile shows an "Account type" row and `/account/security`
  shows the role row with VERIFIED/UNVERIFIED badges. Covered by
  `apps/web/e2e/account.spec.ts`.
- **State:** Closed.

## Open after the 2026-12-13 security and payments passes

### Wallet top-up is not implemented
- **Severity:** High for the "wallet" promise, low for launch.
- **Evidence:** `CustomersService.wallet()` returns `topUpEnabled: false` and
  the account screen prints "Wallet top-ups are not enabled yet". Wallet
  spending at checkout does not exist either; refunds do credit the ledger.
- **Why it is not a quick fix:** `PaymentAttempt.orderId` is non-null and
  bound to an order, so a top-up attempt has nowhere to live. It needs a
  nullable `orderId` (or a separate `WalletTopUp` table) plus a stored-value
  decision (who holds the float, refund rules, regulatory position).
- **Action:** decide stored-value policy, then add the table and the gateway
  callback branch.
- **State:** Open.

### Courier integration is not live-tested
- **Severity:** Blocker for automated delivery.
- **Evidence:** no Steadfast, Pathao, RedX, CarryBee or Paperfly credential is
  set, so no real booking, tracking number or courier callback exists. Local
  HTTP proves the webhook route is closed without a secret (`503`), refuses a
  wrong signature (`401`) and rejects an unknown provider (`404`).
- **Action:** follow the live checklist in
  `docs/shipping/phase4-courier-verification.md` once the merchant accounts
  exist.
- **State:** Open.

### Real online payment is still unproven
- **Severity:** Blocker for taking money online.
- **Evidence:** no SSLCommerz store id/password and no public HTTPS API URL in
  this environment. `apps/api/test/payment-sandbox-check.mjs` exists and
  correctly exits `2` (blocked) here.
- **Action:** set the four values, run the rehearsal script with `--wait`, and
  confirm PAID, duplicate-IPN no-op, failure/cancel cancellation and one real
  refund.
- **State:** Open.

## Resolved in the 2026-12-13 passes

- **Schema drift + seed failure:** `User.mfaEnabled`/`mfaSecret` existed only
  in the datamodel. Fixed by `20261213100000_schema_reconciliation`; empty-DB
  migrate + seed pass, `migrate diff --exit-code` = 0.
- **E2E demo card missing in the production build:** the workflow build step
  did not pass `ANAN_DEMO_LOGIN`; Playwright now passes 74/74 locally.
- **WCAG AA contrast failures site-wide:** muted grey and brand-shade text
  darkened; `e2e/accessibility.spec.ts` (axe) passes on five pages.
- **bKash pre-order advance never reached the ledger.**
- **Abandoned SSLCommerz / bKash checkouts held stock forever.**

## Not verified — do not claim

- Production AWS credentials, S3 bucket, CloudFront distribution, BulkSMSBD (or any SMS provider) credentials or courier credentials are configured.
- Production database migrations have been applied.
- Real online payment collection or automated refunds work.
- Backup restore, DR, availability SLO, load testing or formal security audit passed.
- Windows local runtime or Docker startup was exercised by this documentation change.
- A CI success is not production deployment or browser/UAT evidence.

## Resolution policy

Keep a concise resolved record with former issue/severity, PR/commit, exact CI/tests and any remaining operational action. Do not erase risk history without evidence.
