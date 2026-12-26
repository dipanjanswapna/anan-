# Sundarban Courier Service — manual hybrid integration

Status: Phase 1 (backend) + partial Phase 2. Manual only. No provider API call.

## Endpoints

Seller (via web proxy `api/seller/[...path]`):

- `POST /sellers/me/delivery/sundarban/batches`
- `GET /sellers/me/delivery/sundarban/batches`
- `GET /sellers/me/delivery/sundarban/batches/:id`
- `POST /sellers/me/delivery/sundarban/batches/:id/export`
- `POST /sellers/me/delivery/sundarban/batches/:id/handover`
- `POST /sellers/me/delivery/sundarban/batches/:id/import-cn`
- `POST /sellers/me/delivery/sundarban/batches/:id/returns`
- `POST /sellers/me/delivery/sundarban/batches/:id/import-tracking`
- `POST /sellers/me/delivery/sundarban/batches/:id/reconcile-cod`
- `POST /sellers/me/delivery/sundarban/cost`
- `POST /sellers/me/delivery/sundarban/tracking`

Admin (via web proxy `api/admin/delivery/[...path]`):

- `GET /admin/delivery/sundarban/branches`
- `POST /admin/delivery/sundarban/branches`
- `PATCH /admin/delivery/sundarban/branches/:id`

## Export columns (exact order)

`Invoice No, Receiver, Receiver Phone, Receiver Address, Item Description, Weight (kg), COD Amount, Home Delivery, Note`

## Rules

- Max 200 parcels per batch.
- Weight per parcel: 0.2 kg to 15 kg. Default 500 g per ordered unit.
- COD amount is 0 for prepaid orders.
- Branch and agency are separate `branchType` values (`BRANCH` / `AGENCY`).
- Statuses are manual and need evidence (`handoverNote`, `cnNumber`).
- COD fee 1% is a provider rule; ANAN delivery pricing is not changed.

## Implemented in Phase 2 (this branch)

- Returns: `POST /sellers/me/delivery/sundarban/batches/:id/returns` sets item status to `RETURNED_TO_SELLER` with note/evidence. Accepts `itemIds`, `sellerOrderIds`, or `cnNumbers` (or any combination) to identify items to return.
- Tracking import: `POST .../import-tracking` accepts `cn,status` CSV lines and updates item status + shipment event.
- COD reconciliation: `POST .../reconcile-cod` compares settled amounts with `codAmountPaisa`; marks `COD_RECONCILED` on exact match for all items.
- Cost calculator: `POST /sellers/me/delivery/sundarban/cost` and pure `calculateSundarbanCost` (weight slabs, 1% COD fee, home delivery).
- Branch directory UI: admin screen exists.
- Tracking import UI: seller screen exists.

## Not implemented

- XLSX template fill (CSV only; no approved XLSX library).
- Handover sheet PDF (no PDF library).
- Reverse pickup wiring (no verified endpoint).
- Browser check, live test.
- Supabase Storage RLS policies (optional; service role bypasses RLS. Add via Supabase dashboard SQL editor if needed).

## Related

- KI-107 courier pickup API not wired.
- KI-109 Sundarban Phase 1+2: migration applied and verified on Supabase staging; browser/XLSX/PDF/upload still open.

## Brainstorm follow-ups

1. XLSX: keep CSV until an approved XLSX library is added; otherwise implement a
   documented manual template fill.
2. Cost calculator: add an admin-configurable rate table (weight slabs, COD 1%,
   home delivery flag) without changing ANAN delivery pricing.
3. COD reconciliation: import provider settlement rows and compare with
   `totalCodPaisa`; mark `COD_RECONCILED` only on exact match.
4. Returns: add `RETURNED_TO_SELLER` manual status with evidence and an audit row.
5. Tracking import: accept provider CSV/XLSX and update `SundarbanBatchItem.status`.
6. Reverse pickup: wait for an official endpoint; do not guess.
