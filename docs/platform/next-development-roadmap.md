# ANAN — prioritised development roadmap

> Created 2026-12-01 from the 25-domain feature audit in
> [`feature_status.md`](../../feature_status.md#evidence-based-feature-audit-2026-12-01).
> Status values here describe the code as audited; everything marked
> "verified" was executed locally on a disposable PostgreSQL 16.16 with the
> API, Jest, `tsc`, `nest build`, `next build` and `prisma validate` runs
> recorded in that ledger. Nothing in this document is a commitment or a
> production-readiness claim.

> **Item 8 note (2026-12-14):** issue truth lives in `known_issues.md` (KI-001…KI-075).
> Where this roadmap disagrees with that register, the register wins. Corrections made
> in the Item 8 pass are marked inline; the original 2026-12-01 snapshot is kept as history.

Complexity: **S** ≤ 3 days, **M** ≈ 1–2 weeks, **L** ≈ 3–6 weeks, **XL** > 6 weeks
for one experienced full-stack engineer including tests and docs.

## A. Critical launch blockers

These must work before a real customer can pay or a real seller can be paid.

| # | Item | Business value | Current status | Dependencies | Size | Risk if delayed | Priority | Now? |
|---|---|---|---|---|---|---|---|---|
| A1 | Online payment provider (bKash/Nagad/SSLCommerz) with one adapter interface | Without it ANAN can only take COD; no prepaid order, no digital checkout at scale | MISSING: `paymentMethod` hardcoded `CASH_ON_COD`, `paymentStatus` never leaves `UNPAID` | Provider sandbox contract, `Order` payment-intent columns (append-only migration), outbox handler | L | Cannot launch a paid marketplace | P0 | **Now** |
| A2 | Signed, idempotent payment webhook inbox | Prevents forged/replayed payment status; the current code trusts nothing because nothing exists | MISSING | A1, signature verification, replay window, `paymentEvent` table with unique provider event id | M | Payment fraud or double delivery once A1 lands | P0 | **Now** (same release as A1) |
| A3 | Refund and dispute workflow tied to the provider | Refunds today are bookkeeping entries only (`digitalRefund`, seller ledger reversal) with no money movement | PARTIAL: manual refund records + ledger reversal | A1, provider refund API, `ReturnRequest`/`DigitalRefund` state machine | L | Customer cash never returns automatically; support load explodes | P0 | **Now** |
| A4 | Production release path: real deployment, controlled `migrate deploy`, backup + tested restore | The corrective migration has never run on a shared database; there is no deploy job, backup schedule or restore rehearsal | NOT VERIFIED: CI only; Compose is local-only and uses `db push` | Hosting decision, secrets manager, migration release job, backup policy | L | Launching without a restore rehearsal risks unrecoverable data loss | P0 | **Now** |
| A5 | Seller payout disbursement + reconciliation | Sellers can request a balance that Admin pays outside the system and types back as a reference | PARTIAL: ledger, hold, request/approve/mark-paid | A1 (money in), disbursement provider, signed callback, negative-balance rule | M | Sellers cannot be paid at scale; manual errors are unrecoverable | P1 | Now (after A1) |
| A6 | Variant-aware cart, order and stock | Colour/size are shown on the PDP but the bag and order lines only know the product, so the SKU sold is not the SKU picked | CLOSED IN CODE (KI-014/KI-045): `CartItem`/`OrderItem` carry nullable `variantId` (migrations `20261201160000`, `20261201170000`); checkout prices `variant?.pricePaisa ?? product.pricePaisa`. Browser variant-in-bag proof still open | Append-only migration on `CartItem`/`OrderItem`, checkout validation, seller fulfilment display | M | Wrong item shipped; stock counts diverge from reality | P1 | **Now** |

## B. Important improvements

Operational, security and reliability work that removes day-to-day risk.

| # | Item | Business value | Current status | Dependencies | Size | Risk if delayed | Priority | Now? |
|---|---|---|---|---|---|---|---|---|
| B1 | Unify Admin RBAC behind one permission guard, then add staff 2FA | Today a staff member must become a full Admin to review anything outside digital commerce | CLOSED IN CODE (KI-043/KI-017): central `AdminAccessService` guard (`d5c9d0e`, PR #62); fail-closed MFA gate for STAFF/ADMIN (`c4c6bb7`). Remaining: seeded real STAFF proof + operational enrolment | Permission keys per route, grant backfill, 2FA enrolment | M | Over-privileged staff; no least-privilege story for launch | P1 | Now |
| B2 | Durable digital delivery claim/lease | A crash between the supplier call and the result write leaves a paid item in `PROCESSING` forever | CLOSED IN CODE (KI-040): `claimOwner`/`claimExpiresAt` lease + `recoverExpiredClaims()` sweep + `DIGITAL_CLAIM_EXPIRED` alert + admin release route (`73b0065`, `0b34b75`); proof `digital-recovery.e2e.mjs` 18/18 Local+CI. Staging SIGKILL drill still open (KI-005) | `DigitalOrderItem` claim timestamp (append-only migration), worker sweep | S | A paying customer silently gets nothing | P1 | **Now** |
| B3 | Courier integration + delivery fee engine | Shipping is hand-typed tracking and a hardcoded ৳0 fee, which caps margin and trust | PARTIAL: `CourierShipment`, manual status events | Courier API contract, rate table, `deliveryFeePaisa` pricing in checkout | M | Every order is under-priced and untracked | P1 | Now |
| B4 | E2E suite in CI on disposable PostgreSQL | Five HTTP suites (29 + 26 + 24 + 8 checks) run only by hand; the advanced failure this audit fixed was invisible to CI | CLOSED (KI-006/KI-044): `digital-fulfilment` job boots API + mock supplier and runs advanced 29 + recovery 18 + outbox 16, green on PR #64 head `3d0f5ff`; Playwright storefront/social suites also in CI | CI service container, API + mock supplier startup, exit-code 2 handling | S–M | Regressions in checkout, promotions, delivery and auth contract ship unnoticed | P1 | **Now** |
| B5 | Customer notification channel (email or SMS) behind the outbox | Customers currently learn nothing about acceptance, shipment or delivery | PARTIAL (KI-003): customer email channel exists (`CustomerNotification` + outbox handler + `EmailDeliveryModule`, `c8c2079`); SKIPPED-by-policy when unconfigured. SMS/push + seller channel still open | Provider account, template set, preferences/unsubscribe, outbox handler | M | Support cost; no transactional trust signal | P2 | Next |
| B6 | Full-text product search with relevance | `contains` scans cannot rank, tolerate typos or scale past a small catalogue | PARTIAL: `CatalogQueryDto.search` | PostgreSQL `pg_trgm`/`tsvector` index and ranking, synonym list | M | Shoppers cannot find products; conversion loss | P2 | Next |
| B7 | Metrics, tracing and alerting | `/health` exists but nothing reports latency, error rate, queue depth or dead letters | PARTIAL: liveness/readiness endpoints | Provider choice, OpenTelemetry, dashboards, on-call runbook | M | Outages are found by customers | P2 | With A4 |
| B8 | Product media hardening: malware scan, EXIF strip, CDN, retention | Seller uploads are downscaled and stored, but not scanned or served from a CDN | PARTIAL: S3 presign or local driver | Storage/CDN, scanner, worker reuse | M | Malicious upload or privacy leak from EXIF | P2 | Next |
| B9 | Business analytics: order, revenue, seller and funnel reporting | Only the digital finance summary reports money; there is no commerce dashboard | PARTIAL: `/admin/digital/summary`, queue counts | Read models, scheduled aggregation, export | M–L | Decisions are made without data | P2 | Next |

## C. New growth features

| # | Item | Business value | Current status | Dependencies | Size | Risk if delayed | Priority | Now? |
|---|---|---|---|---|---|---|---|---|
| C1 | Wire `services/social-ai` into post composition | Turns an unreachable Python service into caption/hashtag assistance creators will use | PARTIAL (KI-041): caption assistant wired (`POST /social/creators/me/assistant/caption`, advisory-only fail-closed, `fa85052`/`d5c9d0e`). Auto-promotion engine still standalone | Server-side client, per-user quota, provider key, generated-text moderation, CI job | M | The capability is claimed nowhere and usable nowhere; sunk cost | P2 | Next |
| C2 | Social attribution: click → cart → order → creator credit | The only path to creator affiliate revenue; today tagging is decorative | PARTIAL (KI-042): clicks recorded (`recordProductClick` → `SocialProductClick`, counts feed creator totals) and `SocialFeedEvent` written; order-level credit still missing (`Order`/`OrderItem` have no creator/post ref) | C1 (optional), attribution token in checkout, order columns, commission rule | L | Creator programme cannot launch on real data | P2 | Next |
| C3 | Loyalty redemption and return/refund clawback | Points accrue but can never be spent or reversed | PARTIAL: earn + tiers; redemption and clawback absent | Ledger reversal design, checkout integration, policy sign-off | M | A retention programme that cannot pay out | P2 | Next |
| C4 | Recommendation and personalisation | Home/Explore ranking is per-request heuristics | MISSING | Analytics (B9), catalogue embeddings or co-purchase data | L–XL | Low differentiation, but no correctness risk | P3 | Later |
| C5 | Referral and campaign tooling on the existing pricing engine | The engine already prices campaigns, coupons and eligibility | PARTIAL: campaigns exist; no referral programme, no bulk import | Promotions module, abuse signals | M | Growth loops stay manual | P3 | Later |

## D. Later-stage features

| # | Item | Why later |
|---|---|---|
| D1 | Mobile (iOS/Android) apps | No codebase, no push channel, and the API contract still changes with A1/A3/A6. Do after core commerce is stable and a public API contract is frozen. |
| D2 | Desktop application | No demand signal; the responsive web app covers the same jobs. |
| D3 | Customer support ticketing | `Conversation`/`ChatMessage` already cover buyer–seller chat; a separate ticket system duplicates it until volume justifies SLAs (see `SupportSlaTarget`). |
| D4 | Fraud scoring / abuse ML | Needs real order data (A1–A3) and analytics (B9) first; the promotions module already has abuse signals to build on. |
| D5 | 18+ social content | Deliberately disabled pending real age assurance; not a feature gap to close casually. |
| D6 | Multi-currency / international shipping | Out of scope until Bangladesh COD + online payments are stable. |
| D7 | Custom domains and drag-and-drop store builder | Store profiles ship as a first release; analytics and campaigns are more valuable than layout freedom at current seller count. |

## Sequencing

1. **Release 1 (money in):** A1 payment provider → A2 signed webhook inbox → A3 refunds,
   with B4 (E2E in CI) and B2 (delivery lease) riding along.
2. **Release 2 (correct orders):** A6 variant ordering → B3 shipping fee and courier →
   B1 RBAC/2FA.
3. **Release 3 (money out):** A5 payout disbursement and reconciliation.
4. **Release 4 (operations):** A4 production deployment, backup/restore drill, B7
   observability, B5 notifications.
5. **Release 5 (growth):** C1 Social AI, C2 attribution, C3 loyalty redemption, B6
   search, B9 analytics.

## What not to build now

- Mobile or desktop clients, recommendation engines, fraud ML and 18+ content: they
  depend on data or infrastructure that does not exist yet (see section D).
- A second discount, promotion, notification or chat subsystem: the pricing engine,
  outbox, `AdminNotification`/`SocialNotification` and buyer–seller chat already cover
  those domains and need completion, not replacement.
- Any feature whose "completion" would mean marking a capability live without the code
  behind it — the capability registry records status, it does not implement it.

## Verification note

Feature statuses in the tables come from source inspection and the executed checks
recorded in `feature_status.md`. The sizes, business values and sequencing are
engineering recommendations, not verified facts; no provider sandbox, hosting
account or external credential was exercised for this roadmap.
