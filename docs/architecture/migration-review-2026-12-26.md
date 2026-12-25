# Migration review — 2026-12-26

Static review only. No database was available in this VM (no PostgreSQL, `psql`
or Docker, and sudo is blocked), so no migration was replayed.

| Migration | SQL objects | Schema match |
|---|---|---|
| `20270102000000_paperfly_p4_p12` | `CourierWebhookEvent` + `CodSettlement` columns, `PaperflyRemittance` table, unique `paymentReference`, `(accountType, paidAt)` index | yes |
| `20270103000000_customer_address_audit` | `CustomerAddressAudit` table, `(addressId, createdAt)` and `(customerId, createdAt)` indexes | yes |
| `20270104000000_pathao_location_cache` | `PathaoLocationCache` table, unique `(kind, providerId)`, `(kind, parentId)` index | yes |
| `20270105000000_pickup_batch_status` | `PICKUP_REQUESTED` enum value, `CourierShipment.pickupBatchId`, `PickupBatch` table and FKs | yes |
| `20270106000000_quote_snapshot` | `CourierShipment.quoteSnapshot` JSONB, `quoteSnapshotAt` | yes |
| `20270107000000_sms_sending_claim` | `CustomerNotificationStatus` value `SENDING` | yes |

Checks run: `prisma validate` 0, `prisma migrate diff --from-empty
--to-schema-datamodel` 0, object names compared against `schema.prisma` by hand,
migration folders confirmed append-only (no edited historical migration).

Not run: `prisma migrate deploy`, replay on an empty database, row-level index
use. A staging run must do those before release.

Re-check after the pickup batch UI: `20270105000000_pickup_batch_status` still
matches `schema.prisma` (`PickupBatch` fields, `pickupBatchId` column, both
indexes, three FKs). No migration was edited or added for the UI/DTO work.
