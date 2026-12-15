# Seller finance and settlements

Status: local increment, uncommitted. Delivered-order earnings, commission snapshots, refund adjustments, Seller payout requests and Admin settlement review are implemented against the existing commerce models. The commission base includes platform-funded discounts, which the platform pays for through the commission it forgoes. No automated bank/bKash transfer or payment gateway exists.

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
  - `SALE`: delivered-order value the commission is charged on (seller subtotal
    plus any platform-funded discount), positive.
  - `COMMISSION`: platform commission, negative.
  - `REFUND`: seller-funded refund reversal, negative.
  - `ADJUSTMENT`: reserved for manual reconciliation; no UI yet.
  - Unique `(sellerOrderId, kind, reference)` prevents duplicate posting. SALE
    and COMMISSION use the fixed reference `delivery`; each refund or subsidy
    reversal carries its own return reference, so several partial refunds for
    one order all post instead of being silently skipped.
  - `availableAt` carries the settlement hold; `payoutId` reserves an entry for a request.
- `SellerPayout` — `REQUESTED → APPROVED → PAID`, or `REJECTED`. Rejection releases ledger entries back to available. `payoutReference` is the external transfer reference recorded by Admin.
- `SellerOrder.commissionRateBps` — percentage basis points copied from the store at checkout, so later commission changes do not rewrite historical earnings. Admin sets the platform default and store rates at `/admin/commission`; see `commission-settings.md`.
- `SellerOrder.platformFundedDiscountPaisa` — the part of the order discount funded by platform campaigns (seller profile null) or loyalty points, snapshotted at checkout. A seller-funded coupon reduces the subtotal already, so the two never overlap.
- `SellerProfile.ledgerEntries` / `payouts` — owner relations.
- Admin actions write `AdminAuditLog` entries `SELLER_PAYOUT_APPROVE`, `SELLER_PAYOUT_REJECT` and `SELLER_PAYOUT_PAID`.

Migrations: `20261130103213_seller_finance_settlement` creates the tables and snapshot column; `20261130104310_seller_finance_commission_backfill` copies each store's current commission into pre-snapshot seller orders so historical deliveries are not settled at 0%; `20261211210000_seller_ledger_reference` makes the ledger unique per reference; `20261211220000_seller_order_platform_funded_discount` adds the platform-funded snapshot column.

## Calculation policy

For each delivered seller order:

```
gross sale          = SellerOrder.subtotalPaisa (after seller-funded discounts)
                      + SellerOrder.platformFundedDiscountPaisa
commission          = round(gross sale × commissionRateBps / 10000)
net earning         = gross sale − commission
refund net debit    = refund amount − round(refund amount × charged commission / delivered sale)
lifetime net        = SALE + COMMISSION + REFUND + ADJUSTMENT
```

- Commission base is the delivered order value after seller-funded discounts, with platform-funded discounts added back, excluding delivery fee. Decided policy: a seller coupon lowers the seller's revenue and the commission on it; a platform campaign or loyalty redemption does not, because the platform funds it. Checkout splits the total discount across sellers by largest remainder (`platform-funding.ts`) and stores each share; the finance service never recalculates it from the current campaign.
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
- Both figures use the payout-eligible rows only (`payoutEligibleEntryWhere` in `apps/api/src/modules/finance/seller-balance.ts`). Cash-on-delivery earnings are paid by the COD settlement, so the SALE and COMMISSION rows of a `CASH_ON_DELIVERY` order are not withdrawable here. REFUND and ADJUSTMENT rows always count, so a refund debited after a COD payout still reduces what the seller is owed.
- **COD settled**: SALE/COMMISSION rows of orders whose COD record is `SETTLED`, reported as `codSettledPaisa` in the summary. It stays apart from payout “paid” so the two never add up twice. The seller finance page does not show this figure yet.
- **In review**: entries assigned to a `REQUESTED` or `APPROVED` payout.
- **Paid**: entries assigned to a `PAID` payout.
- A seller may have at most one `REQUESTED`/`APPROVED` payout at a time.
- A request sweeps every currently available **payout-eligible** entry. A negative balance (for example a refund after a completed payout) reduces future availability rather than creating a negative payout.
- A refund or reversal debit that posts while a request is still open is not paid out: settling (PAID) requires the payout to be covered by the seller's whole un-withdrawn balance (the entries it holds plus unassigned entries past their hold). When it is not, the settle fails with a 409 and the Admin rejects the payout, so the seller requests the lower amount.

## API

Seller (Bearer session, approved store):

- `GET /api/v1/sellers/me/finance` — summary, ledger, payouts, six-month totals, hold days.
- `POST /api/v1/sellers/me/finance/payouts` — body `{ method, accountReference, note? }`; methods `BKASH`, `NAGAD`, `ROCKET`, `BANK_TRANSFER`.

Admin (Admin session or `STORE_MANAGE` permission via `StoreAuth`):

- `GET /api/v1/admin/settlements?status=&search=&page=&limit=`
- `GET /api/v1/admin/settlements/revenue` — platform commission, gross
  merchandise value, refund and adjustment totals, six-month monthly rows and
  the top five stores by commission.
- `GET /api/v1/admin/settlements/money-split?limit=` — per-order split with
  `commissionReversedPaisa`, `netCommissionPaisa` and `platformNetPaisa`
  (net = commission − reversed commission + delivery fee − courier cost −
  platform-funded discount − platform subsidy).
- `GET /api/v1/admin/settlements/money-split/export?limit=` — the same split as
  CSV (paisa integers).
- `GET /api/v1/admin/settlements/courier-payable?limit=` — known courier
  charges grouped by courier/provider, compared with the journal COURIER
  account; report only.
- `POST /api/v1/admin/settlements/ledger-repair` — dry-run by default; with
  `{ apply: true }` posts only missing ledger/proof rows (including refund
  `COMMISSION_REVERSED` proof) and writes an audit row. See
  `money-split.md`.
- `PATCH /api/v1/admin/settlements/:id` — body `{ action: "APPROVE" | "REJECT" | "PAID", note?, rejectionReason?, payoutReference? }`.

Web same-origin proxies:

- `GET/POST /api/seller/finance…`
- `GET /api/admin/settlements`, `PATCH /api/admin/settlements/:id`,
  `GET /api/admin/settlements/revenue`
- `GET /api/admin/money-split`, `GET /api/admin/money-split/export`,
  `PATCH /api/admin/money-split/:sellerOrderId/courier-cost`,
  `GET /api/admin/courier-payable`, `POST /api/admin/ledger-repair`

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
- Every writer of a seller balance takes one seller-scoped PostgreSQL advisory lock first (`pg_advisory_xact_lock` in `apps/api/src/modules/finance/seller-balance.ts`): the payout request, the refund debit, the delivery-subsidy reversal debit and the payout settle. The writers for one seller therefore run one after the other, and the second one sees the first one's rows. The lock is transaction scoped, so a failed request cannot leave a seller blocked.
- Payout creation rechecks open requests and sweeps unassigned entries inside a Serializable retried transaction, behind that seller lock.
- Settling (PAID) checks the held entries and then the whole un-withdrawn coverage (`payoutCoveragePaisa`), so a refund that landed after the sweep blocks the payment instead of paying it twice. Proof: `apps/api/src/modules/finance/seller-payout-refund-race.spec.ts`.
- Admin status transitions enforce current state, so repeated callbacks cannot double-approve or double-pay a request.

## Verification recorded

- Prisma migrations `20261130103213_seller_finance_settlement` and `20261130104310_seller_finance_commission_backfill` applied locally; Prisma Client generated.
- API `tsc --noEmit` and `nest build` pass.
- Web `tsc --noEmit` passes; `/seller/finance` and `/admin/settlements` return HTTP 200 from the local Next dev server.
- Local HTTP flow: COD checkout (৳1,798, 2% commission) → seller accept → shipment → delivered → ledger `SALE 179800` + `COMMISSION -3596` → hold released in test data → Seller payout `176204` → Admin approve → mark paid with reference → Seller summary reports `paidPaisa 176204`.
- Commission live test 2026-12-11 (local API + local PostgreSQL): 10% auto-applied platform campaign on a ৳1,000 item → quote `discountPaisa 10000` → seller order `subtotalPaisa 90000`, `platformFundedDiscountPaisa 10000` → delivered → Seller finance `grossSalesPaisa 100000`, `commissionPaisa 10000`, `netEarningsPaisa 90000`; Admin revenue commission rose by exactly `10000`. 11/11 checks passed, test data removed.
- Seller and Admin web proxies returned the same balances.

Not recorded: browser click-through, Playwright, concurrent/duplicate-request stress, production migration or real money movement.

## Remaining finance work

Implemented in this increment: reversed-commission tracking (journal
`COMMISSION_REVERSED` per row and in totals, subtracted from ANAN net), the
courier payable report, money-split CSV export, and the Admin ledger repair
tool (dry-run scan + audited apply that only posts missing rows). Still open:

1. Add automatic payout provider integration (bKash disbursement or bank API) with signed callbacks, reconciliation and idempotency keys.
3. Add negative-balance handling and a dispute hold policy.
4. Add Admin adjustment UI and exportable settlement statements.
5. Add tests for duplicate delivery/refund and concurrent payout requests.
