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

## Not implemented

- XLSX template fill (CSV only).
- Handover sheet PDF.
- Cost calculator, COD reconciliation, return management.
- Branch directory UI, tracking import UI.
- Reverse pickup wiring (no verified endpoint).
- Migration apply, browser check, live test.

## Related

- KI-107 courier pickup API not wired.
- KI-109 Sundarban Phase 1 unverified.
