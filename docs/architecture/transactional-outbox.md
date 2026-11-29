# Durable event outbox

ANAN now has a PostgreSQL-backed transactional outbox foundation.

## Contract

- Domain code calls `OutboxService.enqueue(input, transaction)` from inside the same Prisma transaction as the domain write.
- The event row and domain mutation commit or roll back together.
- `dedupeKey` is unique; retries return the existing event rather than inserting duplicates.
- Payloads are JSON and must not contain passwords, session tokens, OTPs, payment credentials or unnecessary personal information.
- Events are ordered for dispatch by `availableAt` and `createdAt`; consumers must still be idempotent because delivery is at-least-once.

## Lifecycle

`PENDING -> PROCESSING -> PROCESSED`

Transient failures should return the event to PENDING with exponential backoff and a bounded attempt count. Exhausted events move to DEAD_LETTER for operator review/replay. A dispatcher must claim work atomically using PostgreSQL `FOR UPDATE SKIP LOCKED`, set a lease/lock owner and timestamp, and reclaim expired PROCESSING leases after worker crashes. A handler must acknowledge only after its side effect succeeds; external side effects need provider idempotency keys.

## Current scope

This change adds the schema, migration, shared enqueue service and unit tests. It deliberately does not start a dispatcher or move existing email/SMS/payment/social side effects to the outbox yet. The next implementation phase must add registered event handlers, leasing/retry/dead-letter controls and then migrate individual producers one at a time. Do not enqueue events in a separate transaction from the domain write.
