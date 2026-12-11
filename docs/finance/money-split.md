# Order money split (who gets what)

Status: local increment, uncommitted. A read-only Admin report for delivered
seller orders. It does not move money and does not open a new payment path.

## Where

Admin → People & partners → **Money split** (`/admin/money-split`), API
`GET /api/v1/admin/settlements/money-split?limit=`.

## What each row shows

Per delivered seller order:

| Column | Meaning |
|---|---|
| Customer paid | `Order.totalPaisa`, counted once per order even when several sellers share it |
| Delivered at | `CourierShipment.deliveredAt`, falling back to the seller order's update time, shown in Dhaka |
| Seller gets | The seller's net: SALE − COMMISSION − REFUND + ADJUSTMENT from the seller ledger. The delivery share alone shows when refunds exist |
| ANAN commission | The COMMISSION ledger amount from delivery, so the row matches the seller statement |
| Delivery fee | `CourierShipment.customerDeliveryChargePaisa`, falling back to the seller order delivery fee |
| Courier gets | `CourierShipment.actualCourierChargePaisa` from the booking; when the courier returns no charge, Admin types it in the row and saves (`PATCH /admin/settlements/money-split/:sellerOrderId/courier-cost`, 0–৳100,000). The source (booking or Admin) and the edit history show under the value |
| ANAN funded | Platform-funded discount (campaigns + loyalty) and platform delivery subsidy |
| ANAN net | commission + customer delivery fee − courier cost − platform-funded discount − platform subsidy |

`SellerDeliverySharePaisa` and loyalty points are shown as notes on the row.

Totals repeat the same sums; customer paid is de-duplicated by order so a
multi-seller basket is not counted twice.

## Ledger alignment

Every money figure on this page comes from the seller ledger (`SALE`,
`COMMISSION`, `REFUND`, `ADJUSTMENT`), not from the store's current rate or the
live order value. A delivered order keeps its own snapshot, so editing the order
later cannot move the split. The seller page uses the same rows, so the Admin
total and the seller statement always agree. A row with no ledger entry yet is
marked **Not in the ledger yet** and falls back to the order value; the seller
finance load posts the missing rows through the backfill.

## Courier cost audit

Every courier-cost save writes an `AdminAuditLog` row: `COURIER_COST_SET` for the
first value and `COURIER_COST_CHANGED` after that, with `targetType
COURIER_COST`, the seller order id, the shipment id, the old value and the new
value. The money split page lists the newest five changes per row, so a wrong or
overwritten charge can be traced without touching the database. Admin can correct
a saved cost with **Change** in the row.

## Seller view

`GET /api/v1/sellers/me/finance/splits` returns the same delivered rows for the
signed-in seller: customer paid, their gross share, ANAN commission and the
delivery fee. Courier cost and platform net stay Admin-only. The Seller finance
page shows these under **Delivered order split**, with Dhaka times.

## Boundaries

- This is reporting, not settlement. Seller money still moves through the
  existing ledger and manual payout flow; the courier is paid by its own
  contract.
- ANAN net per row is the delivery-time figure. When an order is refunded, the
  seller's part of the commission comes back (the REFUND ledger row already
  nets it), but the ledger keeps no separate reversed-commission row, so this
  page does not subtract it from ANAN net yet. Treat a refunded row's ANAN net
  as an upper bound.
- Courier cost is unknown until a real booking stores it. The page shows
  "Not recorded" and counts those rows.
- Online payment capture is still SSLCommerz sandbox only. Mobile-money paths
  store attempts; no live gateway refund exists.
- Currency is paisa in the API and taka in the UI.

## Checks recorded

- API `tsc --noEmit` and Jest 258/258 pass; web `tsc`, ESLint and `next build`
  pass.
- Live check: the endpoint returned one delivered row and its totals, with the
  explanatory notes; an anonymous request got `401`.
- Live check, 8/8: courier cost saved as 12,000 paisa and the split used it;
  a negative cost got `400`; seller splits returned one row with base 74,900,
  commission 5,992 and payout 68,908; no session got `401`.
- Browser check of the page: customer paid ৳74,900, sellers get ৳68,908, ANAN
  commission ৳5,992, courier cost 0 (1 unknown), ANAN net ৳5,922, with the
  editable courier-cost cell. The seller page showed **Delivered order split**
  with the same numbers in Dhaka time. No page errors.
- Not checked: a real courier booking with a stored charge, a multi-seller order,
  production data.
