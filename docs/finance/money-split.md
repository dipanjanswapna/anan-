# Order money split (who gets what)

Status: implemented increment. A read-only Admin report for delivered seller
orders, plus a courier payable summary, CSV export and a ledger repair tool.
It does not move money and does not open a new payment path.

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
| ANAN commission | The COMMISSION ledger amount from delivery, so the row matches the seller statement. `commissionReversedPaisa` (from the journal `COMMISSION_REVERSED` rows) and `netCommissionPaisa` show the amount given back with refunds |
| Delivery fee | `CourierShipment.customerDeliveryChargePaisa`, falling back to the seller order delivery fee |
| Courier gets | `CourierShipment.actualCourierChargePaisa` from the booking; when the courier returns no charge, Admin types it in the row and saves (`PATCH /admin/settlements/money-split/:sellerOrderId/courier-cost`, 0–৳100,000). The source (booking or Admin) and the edit history show under the value |
| ANAN funded | Platform-funded discount (campaigns + loyalty) and platform delivery subsidy |
| ANAN net | commission − reversed commission + customer delivery fee − courier cost − platform-funded discount − platform subsidy |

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
- Reversed commission is tracked per row and in totals. It is the amount ANAN
  handed back with refunds, read from the payment proof journal
  (`COMMISSION_REVERSED` rows, EARNINGS → PLATFORM). The seller ledger REFUND
  row nets the same share, and `readProofs` solves it back to prove the two
  agree; a missing or partial journal row shows as drift. `netCommissionPaisa`
  (commission − reversed) is what ANAN actually kept, and ANAN net uses it,
  so a refunded row's net is exact, not an upper bound.
- Courier cost is unknown until a real booking stores it. The page shows
  "Not recorded" and counts those rows.
- Online payment capture is still SSLCommerz sandbox only. Mobile-money paths
  store attempts; no live gateway refund exists.
- Currency is paisa in the API and taka in the UI.

## Courier payable, export and repair

- `GET /api/v1/admin/settlements/courier-payable?limit=` — courier payable
  ledger (report only, no new model and no payment path). Known payable is the
  sum of `actualCourierChargePaisa` grouped by provider + courier name;
  journal payable is what the payment proof froze in the COURIER account.
  Shipments whose known charge has no matching journal row count as drifted.
  Unknown-charge shipments are counted separately and never added to payable.
- `GET /api/v1/admin/settlements/money-split/export?limit=` — CSV of the same
  money-split rows (paisa integers, Admin only). Delivered from the web money
  split page with the **Download CSV** button.
- `POST /api/v1/admin/settlements/ledger-repair` — Admin-only repair tool.
  Default is dry-run (`{}`): it reports scanned, missing ledger, missing proof
  and drifted orders without writing. `{ apply: true }` posts only missing
  rows — ledger backfill via `recordDelivered`, delivery proof via
  `ensureDeliveryProofs`, refund proof (including `COMMISSION_REVERSED`) via
  `ensureRefundProofs`, and late courier-cost proof via `postCourierCostLate`.
  Frozen journal rows are never edited; every apply writes an
  `  AdminAuditLog` row `LEDGER_REPAIR_APPLIED`. Optional `sellerOrderId` and
  `limit` (1–200) scope the scan. The page has **Scan** and **Apply repair**
  buttons next to the courier payable table. Late courier-cost posting is
  guarded so an order that already has any COURIER journal row never gets a
  second one — frozen rows are never edited either way.

## Checks recorded

- API `tsc --noEmit` and Jest 279/279 pass; web `tsc --noEmit` passes.
- New Jest coverage: `readProofs` tracks reversed commission from the journal
  and flags a missing `COMMISSION_REVERSED` row as drift; seller splits expose
  `commissionReversedPaisa`.
- Previous recorded checks remain: endpoint returned one delivered row with
  totals (anonymous `401`); courier cost saved as 12,000 paisa and used by the
  split (negative cost `400`); seller splits returned base 74,900, commission
  5,992, payout 68,908; browser check showed customer paid ৳74,900, sellers get
  ৳68,908, ANAN commission ৳5,992, courier cost 0 (1 unknown), ANAN net ৳5,922,
  seller page with the same numbers in Dhaka time.
- Not checked: a real courier booking with a stored charge, a multi-seller order,
  production data, live gateway refund (credentials unavailable).
