# Migration Test and Production Deploy Notes — 2026-12-10

## 1. What was tested

### Migration test (fresh database)

- A new, empty PostgreSQL database was created on a test server (port 5433).
- All 61 migrations in `apps/api/prisma/migrations` were applied with
  `prisma migrate deploy`.
- Result: **all 61 migrations applied successfully**, including:
  - `20261210120000_hybrid_delivery_free_rules` (free-delivery rules, subsidies, weight fee, snapshot fields)
  - `20261210160000_rider_delivery_network` (riders, delivery assignments, subsidy reversals)
- `prisma migrate status` reported "Database schema is up to date".
- `prisma validate` reported the schema is valid.

This proves the two new migrations run cleanly on an empty database. They
create new tables and add nullable or defaulted columns, so they do not
delete or break existing production data.

### Seller ledger debit test (refund with seller-funded subsidy)

Test setup:

- A product-based free-delivery rule with **SELLER funding** was created for
  the demo product.
- An order of ৳2,000 (200000 paisa) was placed. Delivery base fee ৳120,
  subsidy ৳120, seller share ৳120, platform share ৳0.
- The order was confirmed, accepted, shipped, and delivered.
- The customer returned the item. Admin marked it received and recorded a
  full refund of ৳2,000.

Seller ledger after the refund:

| Kind | Amount (paisa) | Meaning |
|---|---|---|
| SALE | +200000 | Delivered order value |
| COMMISSION | 0 | Demo seller commission is 0% |
| REFUND | −200000 | Full item refund |
| ADJUSTMENT | −12000 | Seller share of the reversed delivery subsidy |

- Subsidy reversal record: ৳120 total, seller share ৳120, platform share ৳0.
- Net seller balance for this order: −৳120. This is correct: after a full
  refund the seller keeps ৳0 from the sale, and the ৳120 delivery fee the
  seller funded is clawed back, so the seller balance goes ৳120 negative.

One finding and fix:

- Before this test, the reversal record was saved but the seller share was
  **not debited** from the seller ledger. The seller payout balance would
  have been wrong.
- Fix added: when a refund creates a subsidy reversal with a seller share,
  the seller ledger now posts one `ADJUSTMENT` debit of the seller share
  (kind `ADJUSTMENT`, because `REFUND` is already used by the item refund
  and the ledger allows only one entry per kind per seller order).
- The fix is idempotent: a second refund attempt on the same return is
  rejected before posting, and the reversal row is unique per return
  request.
- The earlier test case (PLATFORM-funded subsidy, seller share ৳0) is
  unchanged: no seller debit is posted, which is correct.

## 2. Production deploy steps

Run these steps in order on the production server.

1. **Back up the production database** before any migration.
2. **Pull the new code** and install dependencies:
   `pnpm install --frozen-lockfile`
3. **Apply migrations**:
   `pnpm --filter @anan/api exec prisma migrate deploy`
   This applies `20261210120000_hybrid_delivery_free_rules` and
   `20261210160000_rider_delivery_network` if they are not applied yet.
   The test above proves both apply cleanly on an empty database.
4. **Do not use `prisma migrate reset`** on production. It deletes data.
5. **Build and restart**:
   `pnpm --filter @anan/api build` then restart the API service,
   and rebuild/restart the web app.
6. **Check the API health endpoint**: `/api/v1/health` must return
   `{"status":"ok"}`.
7. **Set demo login** (only if the demo card must show):
   `ANAN_DEMO_LOGIN=true` in the API environment.
8. **Courier keys**: each courier needs its real API key in server
   environment variables. Without a key, the Admin toggle cannot be
   turned on. No courier key is stored in the database or in code.
9. **Rollback**: if a migration is applied but the app fails, the new
   tables (`Rider`, `DeliveryAssignment`, `DeliverySubsidyReversal`,
   `DeliveryFreeRule`) and columns are additive only. The previous app
   version can keep running against the new schema. No data rollback
   script is needed for a code rollback. Keep the database backup from
   step 1 for a full restore if needed.

## 3. Risks and notes

- `prisma migrate dev` cannot create a shadow database with the local dev
  user (permission denied). The two new migration SQL files were written
  by hand and are now proven by the fresh-database test above.
- Existing orders have no subsidy snapshot fields (they are null). Reports
  treat null as ৳0, so old orders do not break the finance report.
- The seller ledger `ADJUSTMENT` debit for a subsidy reversal increases
  the seller's negative balance by design. Finance should expect a small
  negative balance for a seller after a full refund of a seller-funded
  free-delivery order.

## Update 2026-12-10 — hybrid delivery completion (62 migrations)

- New migration `20261210170000_hybrid_delivery_completion`: additive only
  (`DiscountCampaign.maxShippingDiscountPaisa`, `DeliveryFreeRule.status` +
  `requiresApproval`, rider COD/proof/attempt columns on
  `DeliveryAssignment`). Verified on a fresh database: `prisma migrate
  deploy` applies all 62 migrations; `prisma migrate status` = up to date.
- Production: back up, pull, `prisma migrate deploy`, build, restart.
  Old code keeps working on the new schema (every new column is nullable
  or has a default), so rollback is code-only.
- Seller product free-delivery offers now start `PENDING_APPROVAL` and do
  not price at checkout until an Admin approves them in
  Admin → Delivery → Product-based.
