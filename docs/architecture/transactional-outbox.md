# Durable event outbox

ANAN has a PostgreSQL-backed transactional outbox with a dispatcher, lease-based
claiming, bounded retries and dead-letter handling. Delivery is **at-least-once**;
no exactly-once claim is made.

## Components

| Concern | Location |
|---|---|
| Schema/migration | `apps/api/prisma/schema.prisma`, `prisma/migrations/20261129150000_transactional_outbox` |
| Enqueue API | `apps/api/src/database/outbox.service.ts` |
| Retry/backoff policy | `apps/api/src/database/outbox-policy.ts` |
| Dispatcher | `apps/api/src/modules/outbox/outbox-dispatcher.service.ts` |
| Handler registry | `apps/api/src/modules/outbox/outbox-handler.registry.ts` |
| Admin API | `apps/api/src/modules/outbox/outbox-admin.controller.ts` |
| Registered handlers | `apps/api/src/modules/outbox/order-placed.handler.ts`, `apps/api/src/modules/outbox/payment-confirmed.handler.ts` |

## Producer contract

- Domain code calls `OutboxService.enqueue(input, transaction)` **inside the same
  Prisma transaction as the domain write**. The event row and the domain mutation
  commit or roll back together. Never enqueue in a separate transaction.
- `dedupeKey` is unique; a repeated enqueue returns the existing row rather than
  inserting a duplicate. Concurrent retries are therefore safe.
- Payloads are JSON and must not contain passwords, session tokens, OTPs, payment
  credentials or unnecessary personal data.
- `OutboxService` is exported from the global `PrismaModule`, so any feature
  service can inject it without a module import.

Current producers:

- `ORDER_PLACED` — customer COD checkout (`customer-commerce.service.ts`).
- `PAYMENT_CONFIRMED` — SSLCommerz IPN validation and MFA/Admin payment review
  approval (`payments.service.ts`), enqueued in the same transaction that marks
  the order paid.

Additional producers must be migrated one event type at a time with a
regression test proving the atomic domain-write + enqueue behaviour.

## Lifecycle

`PENDING -> PROCESSING -> PROCESSED`, with `PROCESSING -> PENDING` (retry) and
`PROCESSING -> DEAD_LETTER` (exhausted, or no handler registered).

1. **Claim.** The dispatcher claims up to `OUTBOX_BATCH_SIZE` due rows in one
   statement using `FOR UPDATE SKIP LOCKED`, sets `status = PROCESSING`,
   `lockedAt`, `lockedBy` (a per-process worker id) and increments `attempts`.
   Concurrent replicas therefore never claim the same event.
2. **Deliver.** The registered handler for `eventType` runs. Handlers must be
   idempotent because a lease may expire after the side effect but before the
   acknowledgement.
3. **Acknowledge.** Only `status = PROCESSING AND lockedBy = this worker` is
   updated to `PROCESSED`. Losing the lease logs a warning and relies on
   redelivery rather than claiming success.
4. **Failure.** Before the attempt budget is exhausted, the row returns to
   `PENDING` with `availableAt = now + backoff` and the bounded `lastError`. At or
   after the budget the row becomes `DEAD_LETTER`.
5. **Crash recovery.** Every sweep first returns rows whose `lockedAt` is older
   than `OUTBOX_LEASE_MS` to `PENDING`, so a terminated worker cannot strand work.

Backoff is exponential from 5 seconds, capped at 15 minutes (see
`outbox-policy.ts`, unit-tested).

## Handlers

Handlers register themselves with `OutboxHandlerRegistry` **in their constructor**.
Nest constructs every provider before any `onModuleInit` hook, so the dispatcher
(which starts sweeping in `onModuleInit`) can never claim an event before its
handler exists. Registering later in `onModuleInit` would create that race and
dead-letter a valid event. Two handlers for the same event type is a startup
error, and an event type with no handler is dead-lettered immediately with an
explicit reason so it is visible to an operator instead of silently retried.

`ORDER_PLACED` writes an `AdminNotification` with the stable key
`order-placed:<orderId>`. `PAYMENT_CONFIRMED` writes one with the stable key
`payment-confirmed:<orderId>` and the paid amount plus gateway transaction id.
Both notification upserts make redelivery harmless, so a duplicate IPN or a
retried delivery cannot create a second alert.

To add a handler:

1. Create a provider in `modules/outbox`.
2. Register it with `registry.register(OUTBOX_EVENT_TYPES.X, handler)` in the constructor.
3. Validate the payload defensively; throw on malformed data so it dead-letters.
4. Make the side effect idempotent (unique/dedupe key, upsert or provider
   idempotency key).
5. Add the provider to `OutboxModule` and add a unit test.

## Admin operations API

All routes require an Administrator session; `STAFF` needs the `OUTBOX_MANAGE`
permission. Every Admin action is audited.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/v1/admin/outbox?status=&page=` | List events with lease/attempt/error detail. |
| `GET` | `/api/v1/admin/outbox/stats` | Per-status counts and the oldest pending event age. |
| `POST` | `/api/v1/admin/outbox/run` | Run one bounded sweep immediately. |
| `POST` | `/api/v1/admin/outbox/:id/replay` | Reset a `DEAD_LETTER` event to `PENDING` with attempts 0. |

Replaying a dead letter does not fix the underlying cause; correct the handler
or provider first, then replay.

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `OUTBOX_DISPATCHER_ENABLED` | `true` | Enables the in-process scheduler. |
| `OUTBOX_POLL_INTERVAL_MS` | `5000` | Sweep interval (1 s – 1 h). |
| `OUTBOX_BATCH_SIZE` | `25` | Maximum claims per sweep. |
| `OUTBOX_LEASE_MS` | `120000` | Claim lease before a row is reclaimed. |
| `OUTBOX_MAX_ATTEMPTS` | `8` | Attempts before `DEAD_LETTER`. |

The dispatcher is an in-process scheduler backed by database leases, so it is
safe with multiple API replicas. It is not a separate worker tier: an API replica
that is terminated mid-delivery loses only the lease, and the work is reclaimed.

## Operational guidance

- Alert on `DEAD_LETTER` count, oldest `PENDING` age and repeated sweep failures.
- Keep handler side effects short; move slow provider calls out of a claim lease
  or raise `OUTBOX_LEASE_MS` accordingly.
- A `PROCESSED` event proves ANAN's handler ran, not that an external provider
  durably accepted a request that has its own retry semantics.

## Verification status

API `tsc --noEmit` and the Jest suite (policy, dispatcher, enqueue, handler and
service tests) pass, including unit tests for both registered handlers. The raw
claim SQL is exercised by `apps/api/test/outbox-postgres.mjs` (dedupe, `FOR UPDATE
SKIP LOCKED`, lease reclaim, stale-owner acknowledgement, dead-letter, rollback
atomicity, backoff visibility, replay race, handler idempotency). A soak/load
check exists at `scripts/load/outbox-soak.mjs`; it inserts synthetic events and
measures drain time through `/admin/outbox/run`. No production deployment,
soak result or provider integration is verified; confirm
`GET /api/v1/admin/outbox/stats` shows no `DEAD_LETTER` growth on staging.
