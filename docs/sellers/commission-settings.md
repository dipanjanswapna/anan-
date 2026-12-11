# Commission settings (ANAN's share)

Status: local increment, uncommitted. Admin can set the platform default and a
rate per store. The rate is charged on delivery and stored with the order.

## What the rate means

Commission is stored in **basis points** (bps): `1000` = 10.00%, `250` = 2.50%.
The allowed range is 0–5000 bps (0–50%). A rate of 0% is a valid partner deal.

```
commission  = round(commission base × rateBps / 10000)
base        = delivered subtotal (after seller-funded discounts)
              + platform-funded discount snapshot
net earning = base − commission
```

Platform-funded campaigns and loyalty points are added back to the base, so a
platform discount never lowers ANAN's commission. A seller coupon does lower it.
See `seller-finance-settlements.md`.

## Data model

- `CommissionPolicy` — one row, id `platform`, holds `defaultRateBps` for new
  sellers. Default when the row is first created: `1000` (10%).
- `SellerProfile.commissionRateBps` — the store's own rate. It exists since the
  store-profile migration; the platform default now seeds it on approval.
- `StoreCommissionChange` — append-only trail: scope (`DEFAULT` or `STORE`),
  store name, old and new rate, reason, acting Admin and time.
- `SellerOrder.commissionRateBps` — checkout snapshot. Delivery reads this, so a
  later rate change never rewrites past earnings or refund reversals.

Migration: `20261211230000_commission_policy`.

## API

Admin session (or `STORE_MANAGE` permission via `StoreAuth`):

- `GET /api/v1/admin/commission` — policy, every store with its current rate,
  products and commission earned, plus the last 40 changes.
- `PATCH /api/v1/admin/commission/default` — body
  `{ rateBps, reason?, applyToStores?, moveZeroRateStores? }`. `applyToStores`
  moves stores on the old default. `moveZeroRateStores` moves stores that pay 0%
  today, for example stores created before a default existed. Running either
  switch alone works even when the default itself does not change. Stores with
  another custom rate are never touched.
- `PATCH /api/v1/admin/commission/stores/:id` — body `{ rateBps, reason? }`.
- `PATCH /api/v1/admin/stores/:id/commission` — existing store form, kept, and it
  now writes the same history row.

All mutations write `StoreCommissionChange` and the store form still writes its
`AdminAuditLog` entry. A change to the same value is a no-op.

Every moved or changed store also gets a `SellerNotification` row
(`COMMISSION_RATE_CHANGED`) that states the old and new rate and the reason.
The seller finance payload includes the last ten notices and an unread count;
`POST /api/v1/sellers/me/finance/notifications/read` marks them read.

## Where it appears

- Admin: **Commission** under People & partners (`/admin/commission`) — default
  rate with an optional reason, two move switches (old default and 0% stores), a
  store table with inline rates, and the change trail.
- Admin store detail (`/admin/stores`) still has the per-store field.
- Seller finance (`/seller/finance`) shows the seller's current rate next to the
  commission card, and a **Commission updates** panel lists the notices with a
  "Mark all read" button.
- New seller approval copies `CommissionPolicy.defaultRateBps` into the store.

## Checks recorded

- API `tsc --noEmit` and web `tsc --noEmit` + ESLint pass; Jest 244/244.
- Migration applied locally; `prisma migrate diff` reports no difference.
- Live check against the local API, 9/9: overview loads; default changes to
  12.5%; store changes to 7.5%; both appear in overview and history; 60% is
  refused with `400`; no session gets `401`.
- Live approval check, 7/7: default set to 13.5%; a real seller application
  approved through `PATCH /admin/seller-applications/:id/review` produced a store
  at exactly 13.5%; a separate 0% store moved to 13.5% with
  `moveZeroRateStores`; it received an unread notice reading
  "ANAN commission moved from 0.00% to 13.50%". Test data and rates restored.
- Browser check of `/admin/commission` against the local dev server: page renders
  with the Commission heading, default card at 10.00%, both move checkboxes, five
  stores and the change trail; no page errors. Screenshot recorded during the
  check.
- Not checked: production migration, a seller opening the notice panel, and email
  or push delivery (notices are in-app only).
