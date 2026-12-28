# ANAN Delivery Management System · ডেলিভারি ম্যানেজমেন্ট সিস্টেম

Built 2026-12-28 on top of the existing courier module (Steadfast, Pathao,
RedX, CarryBee, Paperfly, eCourier), PR140 delivery-charge governance
(`delivery-charge-governance.md`), COD settlement and seller finance.
Nothing here replaces those; it adds the partner registry, automatic
booking with fallback/retry, per-order money reconciliation, seller/admin
shipment management, RedX pickup-store management, the seller-integration
governance switch, and a product-picker free-delivery flow.

## Money flow · টাকার প্রবাহ

Customer pays product + delivery together. Prepaid: delivery is inside the
online payable. COD: the courier collects product + delivery + COD fee at
the door (`cash_collection_amount`).

```text
CUSTOMER
  prepaid online ──────────────┐
  COD cash at door ──► COURIER collects (product + delivery + COD fee)
                              │ remits (webhook "paid" / manual reconcile)
                              ▼
                         ANAN platform
        delivery pool: charged + seller-borne − courier actual cost
                              │
        seller payable = product − commission − seller-borne delivery
                         ± adjustments  ──► manual payout record
```

Per shipment/order the ledger (computed from existing rows — subsidies,
seller ledger, COD settlement, payment journal; no duplicate money table)
shows: product amount, delivery charged to customer, gross fee before
waiver, COD fee, seller-borne, platform-borne, courier actual cost (when
recorded), commission, cash to collect, COD collected, COD remitted,
seller payable, delivery-pool net.

Honest money states (EN/BN in UI): `PREPAID`, `PENDING_COLLECTION`
(তোলা বাকি), `COLLECTED_BY_COURIER` (কুরিয়ার তুলেছে), `REMITTED`
(জমা হয়েছে), `PAYABLE` (পরিশোধযোগ্য), `PAID_MANUAL` (পরিশোধিত — manual
record), `RECONCILIATION_REQUIRED`, `DISPUTED`, `RETURNED_NO_COLLECTION`.
Payout is a manual record; "paid" is never claimed from delivery alone.
Mismatch flags fire when collected ≠ expected or remitted ≠ collected.

Two money bugs fixed in this build:

1. Multi-seller COD booking sent the whole order COD due to every seller
   parcel. Booking now splits COD due proportionally (`splitCodDue`,
   largest-remainder, sums exactly).
2. Seller-borne delivery (free/flat shortfall) was recorded as a subsidy
   but never debited. It is now an `ADJUSTMENT` ledger debit
   (reference `delivery-subsidy`) at delivery, with a reversal
   double-debit guard.

## Delivery-fee determination · ফি নির্ধারণ

Chain, shown in UI and used by checkout + preview (same engine):

```text
1 Admin policy → 2 Seller mode within bounds → 3 Zone + weight
→ 4 Free / promo (best wins) → 5 Final customer fee + who bears shortfall
```

- **Admin fee control centre** (`/admin/delivery/fee-centre`): zone base
  rates, included weight + per-500g step, free threshold, cap, COD fee,
  seller override on/off + min/max bounds, return payer rules, live
  preview calculator (zone/weight/order value → breakdown), change
  history from the audit log.
- **Seller fee steps** (first-class in ANAN Delivery page): 1) choose mode
  (platform / own flat per zone inside-outside Dhaka / always free / free
  above ৳X), 2) enter rates within Admin bounds with inline red-mark
  validation, 3) live preview table (৳500/1,000/2,000 × inside/outside ×
  1kg/3kg: customer pays / seller bears / platform bears), 4) save —
  new orders only, existing snapshots unchanged. Hidden with platform
  rate applied when Admin switches seller override/integration off.

## Free delivery on a product · পণ্যে ফ্রি ডেলিভারি

Seller picks own live products in a search picker (image/name/price —
never typed IDs), chooses scope (eligible-share vs whole-shipment),
funding (seller / shared with %), minimum quantity and optional max
subsidy cap, then submits. Status is visible: pending Admin approval →
active / rejected; pause/resume anytime. Only approved + active rules
price at checkout and show the "Free delivery" badge on the product card
and product page. Checkout shows the waived amount and who funds it
(seller, or seller ৳A + ANAN ৳B); the subsidy row snapshots the split.

## Automatic delivery · অটোমেটিক ডেলিভারি

- Seller accepts → auto-booking queued; parcel packed (ready) → booked.
  Worker sweep (default 2 min, `AUTO_BOOKING_ENABLED`) + retry queue with
  backoff 5/15/45/120/360 min, max 6 attempts, Admin notification on
  final failure.
- Partner ranking: seller's own account/preference first (when allowed),
  then Admin priority + zone/district coverage; fallback to next partner
  on failure. Manual partners are never API-auto-booked.
- Seller explicit MANUAL mode is respected; unpaid prepaid is blocked;
  COD confirmed at placement books. Booking keeps batch-7 idempotent
  claim/cooldown hardening.
- Tracking ID, printable label/invoice view, pickup via partner,
  webhook status sync + RedX polling refresh, customer tracking timeline
  with delivery breakdown, delivered/returned/COD-collected drives
  finance through the same path as webhooks.
- Manual override (seller/Admin): rebook / change partner / cancel with
  required reason + audit. Manual partner assign + mark
  picked/delivered/COD-collected from shipment detail.

## Partner management · পার্টনার ব্যবস্থাপনা

Admin registry (`/admin/delivery/partners`): built-in providers mirror
`CourierSetting` enable/mode (one truth); custom/manual partners (own
rider fleet, local courier: name, phone, coverage zones/districts, base
rates). Priority, sandbox/production, credential status masked
(configured/not — never shown or logged; registry stores only an
env-var *name*), webhook path + secret status, mock-safe test-connection
(labelled configuration check), stats (parcels, delivered %, avg days,
COD pending). Every Admin-offered courier has a logo button (clean local
wordmark tiles, no hotlink — replace with licensed logos if obtained)
opening its full config page (`/admin/delivery/partners/[id]`).

Seller UI is two separate pages, never mixed:

1. **My Courier Partners** (`/seller/delivery/my-couriers`) — own courier
   connect, own RedX pickup stores, own rider/partners, bulk booking,
   store identifiers.
2. **ANAN Delivery (Admin)** (`/seller/delivery`) — platform courier logo
   buttons → config pages (`/seller/delivery/couriers/[provider]`, Admin
   controls locked/hidden for sellers), fee steps, dashboard, shipments,
   free-delivery offers, COD/returns ops.

## Governance switch · সেলার ইন্টিগ্রেশন সুইচ

Admin master switch (global) + per-seller override on the partners page,
with audit. OFF: My Courier Partners button and page disappear, own
integration UI is hidden, backend refuses own-credential booking /
pickup-store / partner APIs (`SELLER_OWN_INTEGRATION_DISABLED`),
auto-booking never uses seller credentials/partners — platform partners
and Admin pickup stores only. Existing seller data is preserved inactive;
re-enable restores it. In-flight parcels keep tracking/webhooks. Seller
still sees platform status, tracking and finance. Fee-mode section hides
only on explicit switch-off (PR140 fee override defaults on while courier
credentials default off); platform rate then applies at checkout.

## RedX OpenAPI

Base `sandbox.redx.com.bd` / `openapi.redx.com.bd` v1.0.0-beta,
`API-ACCESS-TOKEN: Bearer <token>` (env/encrypted storage only, never
logged). Sellers create a pickup store from ANAN (name/phone/address,
area search `GET /areas?district_name|post_code` → `area_id`,
`POST /pickup/store`) on their own RedX account if connected, else the
platform account — labelled which. Mapping seller ↔ `pickup_store_id`
stored with set-default; parcel create sends `pickup_store_id`,
`parcel_details_json`, `paid_return_charge`, `is_closed_box`, `value`
(product subtotal). Charge calculator, track (`message_en`/`message_bn`),
info, update/cancel (`PATCH /parcels`). Webhook statuses include
ready-for-delivery, delivery-in-progress, delivered, agent-hold,
agent-returning (in-transit, not terminal), returned, agent-area-change,
paid (→ COD remitted at collected amount, mismatch stays flagged).
Delivery types: regular/reverse/exchange/partial. Admin manages platform
pickup stores and sees seller stores.

**Security residual:** a RedX webhook callback URL with its token was
pasted in chat by the owner; it was not used or recorded. Rotate
`REDX_WEBHOOK_ACCESS_TOKEN` (and the previously pasted Steadfast/Google
secrets) — rotation is owner action, still pending.

## Schema

Append-only migrations: `20270118000000_delivery_management_system`
(DeliveryPartner registry; CourierShipment partner/manual/auto-booking
columns), `20270119000000_redx_seller_pickup_stores` (seller RedX store
mapping). No secret columns. Applied on live via Render migrate deploy.

## Honest limits

- No live courier booking proof without merchant credentials in env;
  RedX paths are mock-tested. Sandbox proof only if existing env
  credentials already work.
- Courier actual cost is recorded when the provider/webhook reports it;
  until then the breakdown says "not recorded yet".
- Payout disbursement is not built; payout stays a manual record.
