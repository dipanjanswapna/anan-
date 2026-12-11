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
  `{ rateBps, reason?, applyToStores? }`. `applyToStores` moves only stores that
  still sit on the old default; stores with a custom rate are not touched.
- `PATCH /api/v1/admin/commission/stores/:id` — body `{ rateBps, reason? }`.
- `PATCH /api/v1/admin/stores/:id/commission` — existing store form, kept, and it
  now writes the same history row.

All mutations write `StoreCommissionChange` and the store form still writes its
`AdminAuditLog` entry. A change to the same value is a no-op.

## Where it appears

- Admin: **Commission** under People & partners (`/admin/commission`) — default
  rate with an optional reason and "also move stores on the old default", a
  store table with inline rates, and the change trail.
- Admin store detail (`/admin/stores`) still has the per-store field.
- Seller finance (`/seller/finance`) shows the seller's current rate next to the
  commission card.
- New seller approval copies `CommissionPolicy.defaultRateBps` into the store.

## Checks recorded

- API `tsc --noEmit` and web `tsc --noEmit` + ESLint pass; Jest 244/244.
- Migration applied locally; `prisma migrate diff` reports no difference.
- Live check against the local API, 9/9: overview loads; default changes to
  12.5%; store changes to 7.5%; both appear in overview and history; 60% is
  refused with `400`; no session gets `401`. Test rows removed and old rates
  restored.
- Not checked: browser click-through of `/admin/commission`, approval of a real
  seller application to confirm the default seed, production migration.
