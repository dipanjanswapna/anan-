# ANAN — Order Lifecycle Test Matrix

## Current automated coverage

- `parent-order-status.spec.ts`: parent status aggregation (5 tests).
- `order-cancel-payment-race.spec.ts`: cancel vs payment claim (4 + 3 tests).
- `seller-cancel-restore-race.spec.ts`: stock restore race (2 tests).
- `courier-webhook-replay.spec.ts`: late and repeated delivery events (4 tests).

## Still required

- Single seller prepaid order.
- Single seller COD order.
- Multi-seller prepaid order.
- Multi-seller COD order.
- One seller rejects while others continue.
- Partial cancellation.
- Mixed delivery states.
- Item-level return.
- Partial refund.
- Full refund.
- Repeated payment callback.
- Repeated refund request.
- Courier booking timeout.
- Duplicate courier webhook.
- COD delivered but not remitted.
- Return rejected after inspection.
- Seller cross-tenant access.
- Customer ineligible cancellation.
- Concurrent stock reservation.
- Failed refund reconciliation.
