# Pathao follow-ups — 2026-12-26

## Done in this branch
- Cached city/zone/area picker (seller) and Admin cache counts + sync.
- Immutable `quoteSnapshot` on every booking (create and update path).
- Bulk booking route with per-order result rows.
- `PathaoTrackingWorker` with env controls and 3 unit tests.
- Shipment SMS dispatcher for customer status rows.

## Still open
1. **Reverse pickup** — needs the provider's reverse-order endpoint and its
   required fields. Do not invent them. Ask Pathao, then add a pure payload
   builder with a mocked test before wiring.
2. **Picker → store form** — no seller Pathao store form exists yet. Build the
   form on top of the picker, submit through the existing store route.
3. **Seller bulk booking screen** — route exists; UI does not.
4. **Admin worker health** — last tick, checked/updated/failed counts.
5. **Live provider run** — no Pathao credentials in this VM.
6. **Staging migration apply** — no staging database access.

## Code review notes
- Bulk booking books each order separately; ownership is checked before any
  call, and an already-booked order is reported `skipped`, never booked twice.
- Worker uses the booking account of each parcel and the shared
  `applyStatusUpdate` path; one failure is counted and skipped.
- SMS dispatcher touches only `shipment:` rows; a failed state update is logged
  and does not stop the batch.

## 7. Courier pickup API
Blocked: no verified pickup endpoint for Steadfast or Pathao (see KI-107).
The batch records request and handover only. Add the provider call only after
the official document gives the endpoint, headers and body.

## 8. Bulk booking screen
Shipped: `seller-bulk-booking.tsx` lists ready parcels, one courier choice,
20-parcel cap, per-parcel result table. Browser not viewed.

## 9. Tracking worker test
Done: `pathao-tracking.worker.spec.ts` (3 tests) and
`customer-sms-dispatcher.spec.ts` (4 tests) pass.

## 10. Dispatcher review (2026-12-26)
- Sends only `shipment:` rows, bounded batch, one run at a time, shutdown waits.
- Duplicate risk recorded as KI-108: no claim step, and a failed state update
  leaves the row PENDING. Next fix: SENDING claim + lease, or attempts column.
- New follow-ups: Admin notification queue with masked phone, Bangla template,
  retry cap, provider balance/health metric, opt-out per event.

## 11. Picker to form (2026-12-26)
Done: the picker now saves `pathaoStoreId`, `pathaoCityId`, `pathaoZoneId`
and `pathaoAreaId` through the seller identifiers route. Saved values prefill
the form. Still open: a full Pathao store create request from the seller side
(needs a seller store route with its own approval rule).

## 12. Admin worker health (2026-12-26)
Done: `admin-worker-health.tsx` on Admin → Delivery; `GET /admin/delivery/worker-health`;
in-memory metrics on both workers; proxy allow-list updated. Browser not viewed.
