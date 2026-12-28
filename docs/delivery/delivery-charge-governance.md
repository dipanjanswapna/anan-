# Delivery charge governance — ডেলিভারি চার্জ কে ঠিক করবে

Owner decision (28 Dec 2026): delivery charge is redesigned from the root.
One server quote prices cart, checkout and order creation
(`pricedCheckout` → `priceShipmentDelivery`); the client never sets a fee.

## Who decides what / কে কী ঠিক করবে

| Decision | Admin (অ্যাডমিন) | Seller (সেলার) | Customer (কাস্টমার) |
|---|---|---|---|
| Zones | Inside Dhaka / Outside Dhaka base charge per zone | — | Sees zone on the breakdown |
| Weight | Included grams (default 1kg), extra per 500g over it, default product weight | Adds product/variant weight (prompted when missing) | Sees weight charge part |
| Free delivery | Platform threshold (ANAN bears), cap, COD fee | Own free / free-above (seller bears), inside admin bounds | Sees "add ৳X more for free delivery" |
| Seller override | On/off switch + min/max bounds | Platform rate / own flat per zone / free / free-above | Sees seller rate/free label |
| Returns | Who pays: seller-fault vs change-of-mind | — | Delivery fee refund follows the policy |
| Courier actual cost | Recorded separately for reconciliation (admin/seller finance) | Sees own finance split | Never shown; never charged after order |

Where: Admin → Delivery → Zone rates (governance panel on top).
Seller → Delivery details → "Your delivery charge".
Customer → cart + checkout per-seller breakdown before ordering.

## Defaults (editable, not seeded)

Used only when Admin has saved no row; labelled "default" in Admin UI:
inside Dhaka ৳60, outside Dhaka ৳120, +৳10 per started 500g over the
first 1kg (= +৳20/kg), free delivery at ≥৳1,000 per seller shipment,
COD fee ৳0, seller flat bounds ৳0–৳300, missing product weight = 500g.
Saving in Admin replaces them (audit-logged `DELIVERY_CHARGE_POLICY_UPDATED`).
No live DB seed was run for this change.

## Pricing rules

- Zone from address **district** first: Dhaka district = inside; a
  Dhaka-division address in Gazipur is outside. Legacy division/DEFAULT
  rate rows still work when no zone row exists.
- Multi-vendor: each seller ships one parcel, charged once per seller.
- Seller flat replaces base+weight for the customer; if it is below the
  platform gross, the seller bears the shortfall (DeliverySubsidy
  `SELLER_FLAT`, deducted in seller finance). Above gross, the extra is
  platform/courier pool revenue, not seller profit.
- Free-delivery offers (platform threshold, zone threshold, seller
  free/free-above, product rules, coupon shipping %) compete best-wins,
  waived once per shipment. COD fee is added after and never waived.
- Admin cap limits the customer-facing gross per shipment.
- An override that later falls outside tightened admin bounds (or the
  switch is turned off) prices at the platform rate — no surprise charge.
- Order snapshot on `SellerOrder`: zone, base, weight fee, COD fee,
  gross, bearer (CUSTOMER/SELLER/PLATFORM combos), reason. Courier's
  actual charge stays on `CourierShipment.actualCourierChargePaisa`.
- Per-product delivery override is **not** offered: product free-delivery
  rules already cover per-product offers, and a second per-product price
  would fight the per-seller parcel price. Documented, not hidden.

## Audit findings this fixed (28 Dec 2026)

1. Zone was division-only: Gazipur paid the Dhaka-city rate.
2. Weight charged from 0g (base + steps), not "over 1kg".
3. Missing product weight silently counted as 0.
4. No seller per-store mode, no admin cap/COD fee/bounds/return payer.
5. No rate row → checkout 503 instead of editable defaults.
6. Snapshot stored only division base fee; weight/COD/bearer/reason lost.
7. Checkout showed no zone/weight parts or free-delivery progress.
