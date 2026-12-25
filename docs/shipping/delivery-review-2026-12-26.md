# Delivery review — 2026-12-26 (short)

## What is solid
- One status path `applyStatusUpdate` for webhook, worker and manual updates:
  no backward move, one timeline event, duplicate guard.
- Money and COD stay separate from delivery: delivered never marks COD paid.
- Credentials: seller account first, central account second, AES-256-GCM at
  rest, no value in a reply, export or log.
- Workers are bounded, one run at a time, and survive one shipment failing.
- SMS rows are claimed before send, so two API instances cannot double-send.

## Risks left, in order
1. Courier pickup API not wired (KI-107). Blocked on official endpoint and
   panel ids.
2. Reverse pickup not built; provider endpoint unverified.
3. Staging migrations not applied. Six pending.
4. No browser proof for any new screen.
5. Bulk booking is sequential; a large batch can take a while. Cap is 20.

## Not changed on purpose
- No new provider field was guessed. No fake fallback address, phone or area.
- No new microservice, queue or cache layer for this scope.
