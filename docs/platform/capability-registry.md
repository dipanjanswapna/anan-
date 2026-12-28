# Platform capability registry

The `PlatformCapability` ledger is a shared, DB-backed policy source for the
buying and selling claims shown on the integrated surfaces. It is **not** the
only place platform rules live and not yet a platform-wide source of truth:
several pages (help centre, loyalty membership copy, Social Studio limits, and
launch/SLA wording outside the Admin console) still hardcode their copy. This
page states exactly which rows are consumed where, and what remains uncovered.

## Why

The same claim used to appear in three places with different wording (product
page delivery copy, checkout payment copy, seller dashboard, Admin pages). A
planned payment or refund could accidentally be described as live. Rows give
those surfaces one value to read, and an Admin status change is visible wherever
the affected row is consumed.

## Data model

`apps/api/prisma/schema.prisma` (migration
`20261129230000_platform_capabilities`, append-only):

- `PlatformCapability` — unique `key`, `area`, `label`, `status`
  (`LIVE | PARTIAL | PLANNED | TARGET`), public `summary`, optional `detail`,
  `sortOrder`, `updatedByUserId`.
- `SupportSlaTarget` — priority and `targetMinutes`. These are goals, not
  staffed guarantees.
- `LaunchPhase` — private test → beta → public, with
  `PENDING | IN_PROGRESS | DONE`.

The demo seed that wrote the initial capability rows was removed with the demo
data cleanup (`8ba7798`). Manage capability rows in the Admin console; an Admin
status change is recorded in `AdminAuditLog` and does not overwrite other
capabilities. See the coverage map below for which public surfaces read these
rows.

## API

| Method | Route | Access | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/platform` | public | grouped capabilities, payments, support targets, launch phases |
| `GET` | `/api/v1/admin/platform` | Admin/Staff session | the same ledger plus live queue counts |
| `PATCH` | `/api/v1/admin/platform/capabilities/:key` | Admin role, or Staff with `PLATFORM_WRITE` | change `status` and `summary`, audited |

Every accepted update writes an `AdminAuditLog` row
(`PLATFORM_CAPABILITY_UPDATED`) with the actor, key and new values. The same-
origin proxies are `apps/web/src/app/api/platform/route.ts`,
`apps/web/src/app/api/admin/platform/route.ts` and
`apps/web/src/app/api/admin/platform/capabilities/[key]/route.ts`.

## Consumers

- **Product page** (`app/products/[slug]/page.tsx`) reads `payment.cod`,
  `returns.foundation`, `catalogue.product_approval`,
  `trust.customer_account_required` and `trust.seller_verification` for the
  delivery/returns cards, the details table and the trust badges. A planned
  seller-verification appears as “Planned”, never as verified.
- **Checkout** (`components/customer-checkout.tsx`) renders the live payment
  option from the ledger and lists planned wallets/cards separately with a
  “not available yet” note. The order endpoint still supports COD only.
- **Seller Centre** (`components/seller-dashboard.tsx`) shows the selling rules:
  catalogue approval, verification, the acceptance deadline, withdrawable
  earnings and the commission-only revenue model. The "awaiting acceptance"
  label also comes from `orders.acceptance_deadline`.
- **Admin overview** (`components/admin-live-queues.tsx`) shows live queue counts
  from `/admin/platform`.
- **Admin readiness** (`/admin/platform`, `components/admin-platform.tsx`) shows
  queue counts, launch phases, support targets and every capability, with an
  inline status/summary editor.

## Coverage map

Only these rows have a consumer in the current codebase:

| Surface | Keys read |
|---|---|
| Product page | `payment.cod`, `returns.foundation`, `catalogue.product_approval`, `trust.customer_account_required`, `trust.seller_verification` |
| Checkout | every `payment.*` row (live options and the planned list) |
| Seller Centre dashboard | `catalogue.product_approval`, `trust.seller_verification`, `orders.acceptance_deadline`, `seller.earnings_release`, `seller.revenue_model` |
| Admin readiness | every capability, plus `SupportSlaTarget` and `LaunchPhase` tables and live queue counts |
| Help centre | `trust.seller_verification`, `catalogue.product_approval`, `orders.acceptance_deadline`, `fulfilment.tracking_manual`, `returns.foundation`, `legal.documents` |
| Seller landing | `trust.seller_application`, `trust.seller_verification`, `seller.revenue_model`, `seller.earnings_release` |
| Digital pages | `digital.fulfilment`, `digital.supplier_api`, `digital.subscriptions` |
| Seller finance | `seller.earnings_release` (plus hardcoded manual-payout notice; no payout capability row exists yet) |
| Account wallet | hardcoded not-spendable notice (no wallet capability row exists yet) |

These rows are seeded and visible in the Admin/public API, but no storefront or
seller surface reads them yet: `orders.parent_child`,
`fulfilment.seller_managed`,
`growth.loyalty_earn`, `growth.loyalty_redemption`, `growth.coupons`,
`social.one_media`, `social.commerce`, `social.age_gate`,
`security.staff_2fa`, `legal.documents`, `support.sla` and `launch.path`.
For the last two, the Admin console renders the `SupportSlaTarget` and
`LaunchPhase` tables directly; the capability rows are descriptive only.

## Not registry-driven yet

These pages still repeat platform rules from hardcoded copy. They are consistent
with the seed today, but an Admin status change will not reach them:

- **Membership** (`components/customer-membership.tsx`): "1 point for every
  ৳100" and the note that redemption is not enabled.
- **Social Studio** (`app/social/*`): one-media-per-post, and the
  no-paid-placement and 18+ exclusions.
- **Home and footer trust copy**: returns and account/verification badges.
- **Admin readiness**: support targets and launch phases come from their own
  tables, so `support.sla` and `launch.path` cannot drift into those panels.

## Status meanings

- `LIVE` — implemented and reachable in this codebase.
- `PARTIAL` — a foundation exists; a named part is missing (for example manual
  refunds, manual tracking, return review without platform money movement).
- `PLANNED` — designed but not integrated or verified.
- `TARGET` — an operational/legal goal, not an implemented feature.

## Remaining work

- Status edits change what users are told; they do not implement the feature.
  There is no draft/review workflow for policy copy, only the audit log.
- The storefront falls back to safe copy when the policy API is unreachable, so
  an outage never turns a planned feature into a claimed one.
- Editing launch phases and support targets is seed-driven today; only
  capabilities are editable in the UI.
- Digital commerce was missing from the ledger until Phase 7, so a shipped paid
  feature could not be described from it at all. It now has three rows (delivery
  LIVE, subscriptions LIVE, supplier API PARTIAL because no live supplier is
  proven). Storefront digital pages read them since batch 3 (2026-12-28).
- Close the gaps in the coverage map before describing the registry as the
  single source of truth: either read the listed keys on the help centre,
  membership and Social Studio surfaces, or remove the uncovered rows from the
  ledger so the registry does not imply wider control than it has.
