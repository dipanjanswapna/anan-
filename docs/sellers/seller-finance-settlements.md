# Seller finance and settlements

Status: local increment, uncommitted. Delivered-order earnings, commission snapshots, refund adjustments, Seller payout requests and Admin settlement review are implemented against the existing commerce models. No automated bank/bKash transfer, payment gateway or platform-funded-discount reimbursement exists.

## Scope

| Capability | State |
|---|---|
| Earn on delivery | Implemented, idempotent ledger posting in the same transaction as `DELIVERED` |
| Commission snapshot | Implemented on `SellerOrder.commissionRateBps` at checkout |
| Refund adjustment | Implemented when Admin records an external refund |
| Settlement hold | Implemented via `SELLER_SETTLEMENT_HOLD_DAYS` (default 7, 0–90) |
| Seller balance and ledger | Implemented at `/seller/finance` |
| Payout request | Implemented; one open request per seller |
| Admin approve/reject/mark paid | Implemented at `/admin/settlements` with audit log |
| Automated money transfer | Not implemented; Admin records an external transfer reference |
| Platform-funded discount reimbursement | Not implemented |
| Multi-seller payment split | Not implemented |

## Data model

- `SellerLedgerEntry` — immutable, signed paisa entries:
  - `SALE`: delivered seller-order subtotal, positive.
  - `COMMISSION`: platform commission, negative.
  - `REFUND`: seller-funded refund reversal, negative.
  - `ADJUSTMENT`: reserved for manual reconciliation; no UI yet.
  - Unique `(sellerOrderId, kind, reference)` prevents duplicate posting. SALE
    and COMMISSION use the fixed reference `delivery`; each refund or subsidy
    reversal carries its own return reference, so several partial refunds for
    one order all post instead of being silently skipped.
  - `availableAt` carries the settlement hold; `payoutId` reserves an entry for a request.
- `SellerPayout` — `REQUESTED → APPROVED → PAID`, or `REJECTED`. Rejection releases ledger entries back to available. `payoutReference` is the external transfer reference recorded by Admin.
- `SellerOrder.commissionRateBps` — percentage basis points copied from the store at checkout, so later commission changes do not rewrite historical earnings.
- `SellerProfile.ledgerEntries` / `payouts` — owner relations.
- Admin actions write `AdminAuditLog` entries `SELLER_PAYOUT_APPROVE`, `SELLER_PAYOUT_REJECT` and `SELLER_PAYOUT_PAID`.

Migrations: `20261130103213_seller_finance_settlement` creates the tables and snapshot column; `20261130104310_seller_finance_commission_backfill` copies each store's current commission into pre-snapshot seller orders so historical deliveries are not settled at 0%.

## Calculation policy

For each delivered seller order:

```
gross sale          = SellerOrder.subtotalPaisa (after seller-funded discounts)
commission          = round(gross sale × commissionRateBps / 10000)
net earning         = gross sale − commission
refund net debit    = refund amount − round(refund amount × charged commission / delivered sale)
lifetime net        = SALE + COMMISSION + REFUND + ADJUSTMENT
```

- Commission base is the delivered seller-order merchandise subtotal, excluding delivery fee and platform-funded campaign discounts already removed from the subtotal. This must be confirmed against the final platform policy before production.
- A refund reverses the seller's net share, including the proportional
  commission share. The share comes from the ledger rows written on delivery,
  not the store's current rate, so an Admin commission change after delivery
  never changes a past refund. This is a policy choice, not an automatic
  gateway refund.
- `deliveryFeePaisa` is not seller revenue and is never posted to the ledger.
- Legacy delivered orders with no ledger are backfilled lazily on the Seller finance read, capped at 500 per read.

## Balances

- **Pending**: unassigned entries with `availableAt` in the future.
- **Available**: unassigned entries with `availableAt <= now`.
- **In review**: entries assigned to a `REQUESTED` or `APPROVED` payout.
- **Paid**: entries assigned to a `PAID` payout.
- A seller may have at most one `REQUESTED`/`APPROVED` payout at a time.
- A request sweeps every currently available entry. A negative balance (for example a refund after payout) reduces future availability rather than creating a negative payout.

## API

Seller (Bearer session, approved store):

- `GET /api/v1/sellers/me/finance` — summary, ledger, payouts, six-month totals, hold days.
- `POST /api/v1/sellers/me/finance/payouts` — body `{ method, accountReference, note? }`; methods `BKASH`, `NAGAD`, `ROCKET`, `BANK_TRANSFER`.

Admin (Admin session or `STORE_MANAGE` permission via `StoreAuth`):

- `GET /api/v1/admin/settlements?status=&search=&page=&limit=`
- `GET /api/v1/admin/settlements/revenue` — platform commission, gross
  merchandise value, refund and adjustment totals, six-month monthly rows and
  the top five stores by commission.
- `PATCH /api/v1/admin/settlements/:id` — body `{ action: "APPROVE" | "REJECT" | "PAID", note?, rejectionReason?, payoutReference? }`.

Web same-origin proxies:

- `GET/POST /api/seller/finance…`
- `GET /api/admin/settlements`, `PATCH /api/admin/settlements/:id`,
  `GET /api/admin/settlements/revenue`

## UI

- `/seller/finance` — gross sales, commission, net earnings, available balance, pending/in-review/paid, request form, payout history and signed ledger.
- `/admin/settlements` — platform commission and payout summary cards, status
  summary, search/status filter, request review, approve, reject with reason,
  mark paid with required external reference. The dialog labels the store rate
  as current and states that past orders keep their saved rate.

Navigation adds **Finance & payouts** under Seller “Money” and **Seller settlements** under Admin “People & partners”.

## Idempotency and concurrency

- Delivery ledger writes run inside the existing Serializable delivery transaction and use `createMany({ skipDuplicates: true })` plus a pre-check.
- Refund posting is unique per (seller order, reference) and runs inside the
  Admin refund transaction, so a replayed reference is a no-op and a second
  partial refund with a new reference posts.
- Payout creation rechecks open requests and sweeps unassigned entries inside a Serializable retried transaction.
- Admin status transitions enforce current state, so repeated callbacks cannot double-approve or double-pay a request.

## Verification recorded

- Prisma migrations `20261130103213_seller_finance_settlement` and `20261130104310_seller_finance_commission_backfill` applied locally; Prisma Client generated.
- API `tsc --noEmit` and `nest build` pass.
- Web `tsc --noEmit` passes; `/seller/finance` and `/admin/settlements` return HTTP 200 from the local Next dev server.
- Local HTTP flow: COD checkout (৳1,798, 2% commission) → seller accept → shipment → delivered → ledger `SALE 179800` + `COMMISSION -3596` → hold released in test data → Seller payout `176204` → Admin approve → mark paid with reference → Seller summary reports `paidPaisa 176204`.
- Seller and Admin web proxies returned the same balances.

Not recorded: browser click-through, Playwright, concurrent/duplicate-request stress, production migration or real money movement.

## Remaining finance work

1. Decide and encode the final commission base and platform-funded discount reimbursement.
2. Add automatic payout provider integration (bKash disbursement or bank API) with signed callbacks, reconciliation and idempotency keys.
3. Add negative-balance handling and a dispute hold policy.
4. Add Admin adjustment UI and exportable settlement statements.
5. Add tests for duplicate delivery/refund and concurrent payout requests.
