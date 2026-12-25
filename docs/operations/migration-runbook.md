# Migration runbook (staging and production)

## Preflight
1. Read `apps/api/prisma/migrations/` and list every pending folder.
2. Confirm the target URL is the right database. Never run against a shared dev
   database.
3. Take a provider snapshot or logical backup first.
4. Run `pnpm --dir apps/api exec prisma migrate status` and save the output.

## Staging order (current pending set)
1. `20270102000000_paperfly_p4_p12`
2. `20270103000000_customer_address_audit`
3. `20270104000000_pathao_location_cache`
4. `20270105000000_pickup_batch_status`
5. `20270106000000_quote_snapshot`
6. `20270107000000_sms_sending_claim`

The order is the folder timestamp order; Prisma applies it that way. Do not edit
an applied migration.

## Apply
```
cd apps/api
DATABASE_URL=... DIRECT_URL=... pnpm exec prisma migrate deploy
pnpm exec prisma migrate status
```
Then verify:
- `ShipmentStatus` has `PICKUP_REQUESTED`.
- `CustomerNotificationStatus` has `SENDING`.
- tables `PaperflyRemittance`, `CustomerAddressAudit`, `PathaoLocationCache`,
  `PickupBatch` exist.
- `CourierShipment` has `pickupBatchId`, `quoteSnapshot`, `quoteSnapshotAt`.

## Rollback
Prisma migrations here are forward-only. If a step fails, stop, keep the
database at the last successful migration, fix the SQL in a new migration, and
redeploy. Do not edit or delete a migration that already ran. Restore the
preflight backup only as a last resort.

## After apply
- Restart the API and run one smoke booking per enabled courier.
- Check Admin delivery pages and one seller delivery page.
- Watch worker logs: Paperfly tracking, Pathao tracking, SMS dispatcher.

## Not done in this VM
No PostgreSQL server, `psql` or Docker is available and sudo is blocked, so the
commands above were not run here. This runbook is the exact next step on
staging.
