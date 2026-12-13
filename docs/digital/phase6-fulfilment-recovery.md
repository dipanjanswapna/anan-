# Digital fulfilment: stuck orders and recovery

A paid digital order must always move on its own. Three places could stop it,
and each one now has a defined path forward.

## 1. Item stuck in PROCESSING

A worker claims an item with one atomic `UPDATE` that writes `claimOwner` (a
random token) and `claimExpiresAt = now() + lease`. The lease is
`DIGITAL_CLAIM_LEASE_MS` (default 120 s, clamped 10 s – 15 min).

If the process dies during the supplier call, the item stays PROCESSING. Every
worker tick starts with `recoverExpiredClaims()`:

| Delivery mode | Action when the claim expired |
|---|---|
| PROVIDER_API | `MANUAL_REVIEW`, `lastError` starts with `SUPPLIER_MAY_HAVE_DELIVERED:` |
| CODE_POOL, INSTANT_DOWNLOAD, manual | back to `QUEUED`, then delivered again |
| order no longer fulfilable (cancelled, refunded, unpaid) | `CANCELLED` |

A provider item never goes back to the supplier automatically, because the
supplier may have delivered it before the worker died. An Admin sees the
reason, checks with the supplier, then retries.

**Retry guard.** `POST /admin/digital/orders/:id/retry` refuses such an item
with `409` unless the body contains `{ "confirmSupplierChecked": true }`. The
Admin console asks the operator the same question before it sends that flag, so
one payment cannot produce two licences through a blind retry.

**Manual delivery guard.** `deliverManually` refuses an item whose provider
claim is still live (`claimExpiresAt` in the future), because the supplier call
in flight may finish at any moment and deliver the same item twice.

## 2. Item stuck in QUEUED

A crash between `markPaid` and the first `processOrder`, or an exception in one
item of a multi-line order, left the other items QUEUED forever. Before this
change no sweep looked at QUEUED items at all.

`processStalledQueuedOrders()` now picks orders whose items have been QUEUED
for more than 5 minutes and whose order status is still fulfilable
(`PAID`, `QUEUED`, `PROCESSING`, `PARTIALLY_DELIVERED`), and calls
`processOrder` again. A failed sweep does not stop the loop; the next tick
tries again. The 5-minute threshold keeps an order that was just paid out of
the sweep.

## 3. Worker never runs

`DigitalRetryWorker` runs once at start and then every
`DIGITAL_RETRY_INTERVAL_MS` (default 60 s, minimum 5 s). Each tick:

1. recovers expired claims (section 1);
2. drains stalled QUEUED orders (section 2);
3. retries FAILED provider items that still have attempts left;
4. stops at `DIGITAL_PROVIDER_MAX_ATTEMPTS`, then the item is `MANUAL_REVIEW`.

`DIGITAL_RETRY_ENABLED=false` turns off **only** step 3. Steps 1 and 2 are
safety recovery for a paid order, not a re-send of a supplier rejection, so
they always run. `DIGITAL_RETRY_ENABLED=disabled` stops the whole worker (for
example a replica that must not sweep).

No process-wide advisory lock is used. Prisma may unlock on a different pooled
connection than the one that took a session lock, which would freeze every
later sweep — this was seen during testing. Instead, every item is claimed by
one atomic `UPDATE` with a claim token, so an extra replica only loses the race
and calls no supplier.

## External side effects are idempotent

- Supplier: one claim token per attempt; `recordProviderResult` writes only if
  the token still owns the item.
- Delivery row: `digitalDelivery` is created once per `itemId` and type, inside
  the same transaction as `SUCCEEDED`.
- Ledger: `dedupeKey` `SALE:<orderId>` and `REFUND:<orderId>` are unique.
- Outbox: unique `dedupeKey`; handlers must be idempotent because delivery is
  at-least-once.

## Outbox on real PostgreSQL

`apps/api/test/outbox-postgres.mjs` runs the dispatcher's own SQL against a
migrated database:

- one row for a repeated dedupe key;
- two workers claiming 10 events get 9 and 1, never the same row twice;
- an expired lease returns a crashed worker's event to PENDING;
- a stale `lockedBy` cannot acknowledge;
- a DEAD_LETTER row is never claimed again.

Run it with `DATABASE_URL=... node apps/api/test/outbox-postgres.mjs`
(exit 2 = no database). CI runs it in the `digital-fulfilment` job after
migrate and seed.

## What CI runs

`.github/workflows/ci.yml` job `digital-fulfilment`:

1. migrate from empty and seed the demo catalog and digital products;
2. build and start the API with `DIGITAL_PROVIDER_MOCK_URL`;
3. `digital-advanced.e2e.mjs` (29 checks: provider adapters, retry, timeout,
   attempt budget, subscriptions, refund ledger, RBAC);
4. `digital-recovery.e2e.mjs` (18 checks: crashed claims, concurrency, retry
   guard);
5. `outbox-postgres.mjs` (9 checks).

All three were run locally against a freshly migrated and seeded PostgreSQL
before this job was added. A real supplier is not contacted; without real
provider credentials the supplier API itself stays unproven.
