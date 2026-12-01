# Pricing and promotion engine

One server-side engine prices every discount for both commerce channels: physical marketplace orders (COD) and digital orders (AI subscriptions, AI tools, game top-ups, gift cards, software licences, downloads). Admin configures campaigns; customers apply codes at checkout or save them in the account coupon wallet. The browser never supplies a discount amount — it is always recalculated by the API.

## Status

Local increment (uncommitted). API typecheck, `nest build`, the web typecheck and `next build` pass. Jest covers the pure engine (9 suites / 46 tests) and `apps/api/test/promotions.e2e.mjs` covers the HTTP flows (24 checks). Browser click-through of the new Admin and wallet screens is not recorded.

## Files

| Area | Location |
|---|---|
| Pure calculation | `apps/api/src/modules/promotions/pricing-engine.ts` |
| Orchestration | `apps/api/src/modules/promotions/promotions.service.ts` |
| Customer API | `apps/api/src/modules/promotions/promotions.controller.ts` — `/promotions/offers`, `/wallet`, `/wallet/collect`, `/quote` |
| Admin API | `apps/api/src/modules/promotions/promotions-admin.controller.ts` — `/admin/promotions/*` |
| Expiry worker | `apps/api/src/modules/promotions/promotions-reservation.worker.ts` |
| Schema | `DiscountCampaign`, `DiscountRule`, `DiscountEligibility`, `PromoCode`, `PromoRedemption`, `DiscountUsageCounter`, `OrderDiscount`, `DiscountAuditLog` in `apps/api/prisma/schema.prisma` |
| Migration | `prisma/migrations/20261130090109_pricing_promotion_engine` |
| Admin UI | `/admin/promotions` → `apps/web/src/components/admin-promotions.tsx` |
| Customer UI | checkout promo panel, digital buy form, account portal Coupons section |
| Web proxies | `/api/promotions/*`, `/api/admin/promotions/*` |

## Data model

- **DiscountCampaign** — name, channel (`PHYSICAL` / `DIGITAL` / `ALL`), value type (`PERCENT` / `FIXED` in paisa), caps and minimum order, window, total usage limit, per-customer limit, discount budget, stackable, auto-apply, wallet-visible, first-order-only, loyalty tiers, `restoreOnRefund`, status.
- **DiscountRule** — `MIN_ORDER`, `QUANTITY`, `BUNDLE` with a threshold and optional `KIND:ID` targets.
- **DiscountEligibility** — `PRODUCT`, `CATEGORY`, `PLAN`, `SELLER`, `PRODUCT_TYPE`, `DIGITAL_TYPE`, each `INCLUDE` or `EXCLUDE`. New product types need eligibility rows only, never new discount logic.
- **PromoCode** — unique code, campaign link, optional per-code usage limits and expiry.
- **PromoRedemption** — one row per reserved/redeemed/released use, with the order key and discount snapshot.
- **DiscountUsageCounter** — atomic per-campaign and per-code totals and discount spend.
- **OrderDiscount** — immutable snapshot written on the order (campaign, code, label, phase, base, amount, stackable, sequence), so later campaign edits never change an old order.
- **DiscountAuditLog** — every Admin create/update/status/code/revoke action with actor.

Money is integer paisa in the database; the API serializes every amount as a string.

## Calculation order

1. Product price (channel line gross).
2. Automatic campaigns and bundles.
3. Promo code campaign.
4. Loyalty is only a campaign condition (`loyaltyTiers`), never an extra discount outside stacking policy.

`priceCart` is pure: it validates eligibility, minimum order, quantity/bundle rules, budget and caps, then applies a fixed phase order. A non-stackable application locks the whole cart; later candidates are rejected with `NOT_STACKABLE`. `autoApply` campaigns run without a code; a typed code only adds its own campaign. Allocation across lines uses largest-remainder so line discounts sum exactly to the order discount. Payable is clamped at zero.

## Lifecycle

- **Quote** (`POST /promotions/quote`) prices the live cart (physical) or named plans (digital) and returns subtotal, line discounts, applications and rejected candidates. It never reserves usage.
- **Checkout** recalculates and reserves inside the order transaction. Browser-supplied `discountPaisa` / `totalPaisa` is rejected by the validation pipe.
- **Digital**: checkout creates `RESERVED` redemptions; `markPaid` commits them to `REDEEMED`; refund releases them when the campaign's `restoreOnRefund` is true. Unpaid orders expire after `PROMOTION_RESERVATION_TTL_HOURS` (default 24) through the reservation worker.
- **Physical COD**: there is no payment capture, so checkout reserves and commits immediately (`commitNow`); customer cancellation and a full Admin refund release the usage. Partial refunds keep it.
- Concurrent checkouts are serialized by a conditional counter update inside a `Serializable` transaction, so exactly one of two racing checkouts wins and the other gets a clear error.
- Failed payment never counts: only a verified `markPaid` commits.

## API summary

Customer: `GET /promotions/offers`, `GET /promotions/wallet`, `POST /promotions/wallet/collect` (`{ code }`), `DELETE /promotions/wallet/:codeId`, `POST /promotions/quote` (`{ channel, promoCode?, items? }`). `/customers/me/coupons` is kept for the existing portal and now returns the same engine offers.

Admin: `GET /admin/promotions/summary|campaigns|campaigns/:id|redemptions|audit`, `POST /admin/promotions/campaigns`, `PATCH /admin/promotions/campaigns/:id`, `POST /admin/promotions/campaigns/:id/status`, `POST /admin/promotions/campaigns/:id/codes`, `POST /admin/promotions/codes/:id/revoke`.

Admin summary includes discount spend, top campaigns and an abuse signal: one phone number used by several accounts that redeemed promotions. It is informational only; nothing is blocked automatically.

## Admin and customer surfaces

- **Admin campaign center** (`/admin/promotions`): campaign list with status, window, usage, discount given and per-campaign code drawer; create/edit form with channel, value, caps, limits, window, stacking/auto-apply/wallet flags, first-order and loyalty conditions, eligibility rows with a digital-plan picker, advanced rules; pause/activate; redemption list by status; audit trail.
- **Customer coupon wallet** (`/account` → Coupons): available offers from the engine, collect and copy, per-coupon state, plus used and expired/revoked lists.
- **Checkout**: promo field with server preview, applied-code chip, per-discount breakdown and payable from the quote; the order body carries only the code.
- **Digital buy form**: promo field with plan-aware preview and discounted total; the code is attached to the digital order.

## Configuration

| Variable | Effect |
|---|---|
| `PROMOTION_RESERVATION_TTL_HOURS` | Hours before an unpaid digital reservation is released (default 24) |
| `PROMOTION_RESERVATION_WORKER` | `false` disables the reservation worker |
| `PROMOTION_RESERVATION_INTERVAL_MS` | Worker sweep interval (default 15 minutes) |

## Verification

- `cd apps/api && node_modules/.bin/jest --config jest.config.js` — 46 tests pass, including stacking, non-stackable lock, caps, allocation and zero floor.
- `node apps/api/test/promotions.e2e.mjs` — 24/24: campaign creation, offers, collect, wallet, physical quote (150000 → 42000 → 108000), forged body rejection, digital reserve → markPaid → redeem, analytics, refund restore, reuse rejection, paused/expired codes, concurrency (one success, one rejection), revoke, audit, customer 403.
- Existing digital suites stay green (26/26 and 22/22 with the mock provider).

## Limitations

- No payment gateway, so "payment verified" means the existing server-side Digital `markPaid` and physical COD flow.
- Loyalty tier conditions read the existing membership tier; points redemption is not part of this engine.
- Bulk code import/export is not built; a code drawer generates batches or adds exact codes.
- Shipping and tax are not discounted yet; the engine prices goods only.
- No automatic reversal beyond the documented full-refund policy, and no fraud scoring beyond the Admin abuse report.
