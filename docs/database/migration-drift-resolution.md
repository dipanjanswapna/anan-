# Prisma schema / migration drift resolution

**Status: closed on a disposable PostgreSQL 16.16. Migration history now reproduces
`prisma/schema.prisma` exactly (`prisma migrate diff --from-migrations … ` prints
"No difference detected"). Nothing has been applied to a shared, staging or
production database.**

## 1. Symptom

`prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel
prisma/schema.prisma` reported differences even after every committed migration had
replayed cleanly. A database built with `prisma migrate deploy` therefore did not
match the Prisma client the API is compiled against, and `prisma db push` was the
only command that produced a matching database.

## 2. Root cause

Three separate behaviours stacked up:

1. **Models were edited directly in `schema.prisma` without `prisma migrate dev`**
   during the CMS centralisation (2026-11-30), the digital-commerce increment and the
   pricing/promotion engine. The schema moved ahead of the append-only history.
2. **Two shortcuts were used to keep the app running in development**: `db push` in
   the local Compose profile, and columns/types adjusted only in the live dev
   database. Neither writes a migration file, so the history never learned about
   them.
3. **A half-finished CMS hero redesign lived only in the schema.** `CmsHeroSlide`
   was rewritten to hang off a new `CmsHero` parent, the `CmsStatus` enum was
   given `PENDING_REVIEW`/`REJECTED`, and `approvedByUserId` was renamed to
   `approvedById` — while the CMS service, the storefront and the database kept the
   shipped shapes (`desktopImageUrl`, `title`, `autoplayMs`, `REVIEW`, `ARCHIVED`).
   That is why the drift report contained destructive `DROP COLUMN` statements: an
   unreleased design was being compared against the shipped one.

## 3. Audit method

- `apps/api/prisma/schema.prisma` read in full (3125 lines) and every mismatching
  model inspected.
- All 45 migration directories and their `migration.sql` reviewed, plus
  `migration_lock.toml` (`postgresql`). `baseline.schema.prisma` is a historical
  snapshot of the foundation baseline and is not used by the CLI.
- A disposable PostgreSQL 16.16 cluster was created (`initdb`, port 55432) and all
  44 pre-existing migrations applied with `prisma migrate deploy`.
- The live schema was introspected (`information_schema.columns`,
  `pg_indexes`, `pg_constraint`, `pg_enum`) instead of trusting either side.
- Every mismatched field was traced to its **writers and readers** in
  `apps/api/src` and `apps/web/src` to decide which side is authoritative. The
  rule used throughout: *the schema must describe the database the code actually
  reads and writes*.

## 4. Discrepancies and how each was resolved

"Schema side" = `prisma/schema.prisma` was corrected to match the shipped
database/code. "Migration side" = a migration change was required.

| # | Object | Difference found | Resolution |
|---|--------|------------------|------------|
| 1 | `enum CmsStatus` | DB/API/UI: `DRAFT, REVIEW, APPROVED, SCHEDULED, PUBLISHED, ARCHIVED`. Schema: `PENDING_REVIEW`/`REJECTED` instead of `REVIEW`/`ARCHIVED`. | Schema side. The CMS service (`CMS_STATUSES`, submit/archive transitions) and the admin review UI use `REVIEW`/`ARCHIVED`; renaming enum values would have broken the workflow and rewritten data. |
| 2 | `CmsHeroSlide` | Schema had `heroId` (required), `titleEn/subtitleEn/imageUrl`, and a `userId` uploader relation; DB and code use `title`, `subtitle`, `desktopImageUrl`, `autoplayMs`, no parent. | Schema side: reverted to the shipped flat slide. The `CmsHero` parent model and its `User`/`Product` relations were removed. Nothing in the API or storefront creates heroes, so shipping the parent would have been a new feature, not a migration fix. |
| 3 | `CmsAnnouncement`, `CmsBanner`, `CmsBlogPost`, `CmsCampaign`, `CmsPage`, `CmsPageSection` | Column `approvedByUserId` in DB, `approvedById` + `User` relation in schema. | Migration side, as a **rename** so values survive. |
| 4 | `CmsAuditLog`, `CmsRevision` | Column `actorUserId` in DB, `actorId` in schema (the CMS service already writes `actorId`). | Migration side, rename + index rename. Before the fix, CMS audit writes failed at runtime against a migrated database. |
| 5 | `CmsBlogPost.tags`, `CmsCampaign.featuredCategoryIds`, `CmsCampaign.featuredProductIds` | DB `text[]`, schema `String` holding JSON. | Schema side → `String[]`. The CMS service assigns arrays (`list(...)`), filters with `{ has: tag }`, and the blog page renders `post.tags.map(...)`. JSON-in-text had already broken the public blog tag filter. |
| 6 | `Product.tags` (the reported "list versus text" item) | DB `text[]`, schema `String @default("[]")`; `seller-products.service.ts` wrote `JSON.stringify(...)`. | Schema side → `String[]`, plus a **two-line application fix** (`seller-products.service.ts` now writes the array). Catalogue, storefront product builder and seller studio all treat tags as a list; the JSON writer was the only place that disagreed, and it was failing against the migrated column. |
| 7 | `DigitalCode.updatedAt`, `DigitalOrderItem.updatedAt` | Missing in DB, `@updatedAt` in schema. | Migration side: add nullable, backfill from `createdAt`, then `SET NOT NULL`. |
| 8 | `DigitalLedgerEntry.userId`, `DigitalRenewal.digitalOrderId` | Missing in DB. | Migration side: nullable columns + `ON DELETE SET NULL` FKs. |
| 9 | `DigitalOrder.promoCode` | Column in DB, absent from schema. | Schema side: kept and documented. Dropping it would have destroyed the only record of the code a customer typed; the applied discount itself still lives in `OrderDiscount`/`PromoRedemption`. |
| 10 | `DigitalOrder.status`, `paymentMethod` | DB defaults present, schema without defaults. | Schema side: `@default(PENDING_PAYMENT)` / `@default(MANUAL)` restored, matching both the DB and the explicit values the service always sends. |
| 11 | `DigitalOrder.idempotencyKey` | Schema had `@unique` (global) **and** `@@unique([userId, idempotencyKey])`; DB only has the composite. | Schema side: global `@unique` removed. The service looks orders up by `userId_idempotencyKey`; a global constraint would have rejected a second customer's identical client-generated key. |
| 12 | `DiscountCampaign.loyaltyTiers` | DB default `ARRAY[]::"LoyaltyTier"[]`, schema without default. | Schema side: `@default([])`. |
| 13 | `DiscountAuditLog.actorUserId` | DB nullable, schema required **and** `onDelete: SetNull` (the long-standing Prisma warning). | Schema side: `String?`. A required column with `SET NULL` cannot survive deleting the operator; the audit row would abort the user deletion. |
| 14 | `PlatformPolicy` | Model in schema, table never created by any migration. | Migration side: create table + unique `key` + `[area, key]` index. No code reads it yet; the table is empty and safe. |
| 15 | `DigitalSupplier.key` | `@@index([key])` in schema, missing in DB. | Migration side: create index. |
| 16 | `OrderDiscount` | `@unique(orderKey)` in schema, absent in DB. | Schema side: removed. `promotions.service.ts` writes **several** `OrderDiscount` rows per `orderKey` (one per stacked campaign, incrementing `sequence`); the real identity is `@@unique([orderKey, sequence])`, which the DB already has. Adding the reported unique index would have broken stacked discounts. |
| 17 | `StoreCollection` | `slug @unique` in schema, absent in DB (DB has `@@unique([sellerId, slug])`). | Schema side: removed. Collections are seller-scoped; a global slug unique would stop two sellers using the same collection name. |
| 18 | `OrderDiscount`, `PromoRedemption`, `PromoCode`, `DiscountCampaign`, `DiscountAuditLog`, `StoreVerification`, `ChatAuditLog`, `DigitalCode`, `DigitalLedgerEntry`, `DigitalRenewal`, `Cms*.approvedById`, `CmsRevision.actorId`, `CmsAuditLog.actorId` | Foreign keys declared in schema, missing in DB. | Migration side: `ADD CONSTRAINT` with the declared `ON DELETE` behaviour. Every one of these columns is nullable, so no row needed a value. |

Net effect on the reported list: **`OrderDiscount`, `PromoCode`, `PromoRedemption`,
`StoreVerification`, `ChatAuditLog` and `PlatformPolicy` gained their missing
constraints; `StoreCollection` and `OrderDiscount` did *not* get the reported unique
indexes because the schema itself was wrong about them; `Product.tags` was resolved
as a real PostgreSQL `text[]` list on both sides.**

## 5. Data-integrity investigation

Every constraint added by the migration is validated by PostgreSQL, so a violating
row makes the migration **fail loudly** instead of deleting or rewriting customer
rows. Run these read-only pre-flight queries against the target database first; any
non-zero count is an orphan to repair by hand before deploying.

```sql
-- Repeat for each table/incoming column pair in the migration.
SELECT count(*) FROM "OrderDiscount" t
 WHERE t."orderId" IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM "Order" u WHERE u.id = t."orderId");
```

The full set used for this run (all returned `0` on the replayed disposable database,
which contains no customer rows):

| Check | Result |
|---|---|
| `CmsPage.approvedById` → `User` | 0 |
| `CmsAuditLog.actorId` → `User` | 0 |
| `CmsRevision.actorId` → `User` | 0 |
| `OrderDiscount.orderId` → `Order` | 0 |
| `OrderDiscount.digitalOrderId` → `DigitalOrder` | 0 |
| `PromoRedemption.orderId` → `Order` | 0 |
| `PromoRedemption.digitalOrderId` → `DigitalOrder` | 0 |
| `PromoCode.createdByUserId` → `User` | 0 |
| `DiscountCampaign.createdByUserId` → `User` | 0 |
| `DiscountAuditLog.actorUserId` → `User` | 0 |
| `StoreVerification.reviewedByUserId` → `User` | 0 |
| `ChatAuditLog.conversationId` → `Conversation` | 0 |
| `DigitalCode.orderItemId` → `DigitalOrderItem` | 0 |
| `DigitalLedgerEntry.refundId` → `DigitalRefund` | 0 |
| `DigitalRenewal.digitalOrderId` → `DigitalOrder` | 0 |

Other integrity properties checked:

- **No duplicate values for a constraint added here.** The only unique objects added
  are `PlatformPolicy.key` (new, empty table). The two unique indexes the drift
  report asked for were rejected as incorrect (rows 16, 17 above), so no existing
  data can collide with them.
- **No nulls in a column made `NOT NULL`.** `DigitalCode.updatedAt` and
  `DigitalOrderItem.updatedAt` are backfilled from `createdAt` before the
  `SET NOT NULL`, and `createdAt` is `NOT NULL` in both tables.
- **No data transformation of tags.** Because the list representation won on both
  sides, `Product.tags`, `CmsBlogPost.tags` and the campaign id arrays keep every
  stored element; there is no `text[]` ↔ JSON conversion and therefore no
  conversion to reverse.
- **No column is dropped.** The two schema-side removals (`CmsHero` model, global
  uniques) never existed in the database. The dropped tables/columns from the
  original drift report (`CmsHeroSlide.title`, `desktopImageUrl`, `autoplayMs`,
  `DigitalOrder.promoCode`, `CmsAuditLog.actorUserId`, …) are no longer in the diff
  because the schema was corrected or the change became a rename.

## 6. The corrective migration

`apps/api/prisma/migrations/20261201140000_schema_drift_alignment/migration.sql` —
one additive, deterministic migration. No already-applied migration file was edited.

1. `RENAME COLUMN` on 8 CMS columns (6 × `approvedByUserId → approvedById`,
   2 × `actorUserId → actorId`) and `ALTER INDEX … RENAME` for
   `CmsAuditLog_actorId_createdAt_idx`. Values are preserved.
2. `DigitalCode.updatedAt` / `DigitalOrderItem.updatedAt`: add nullable →
   `UPDATE … = "createdAt"` → `SET NOT NULL` (no long-lived `DEFAULT`, so the
   column still matches Prisma's `@updatedAt` shape).
3. `DigitalLedgerEntry.userId`, `DigitalRenewal.digitalOrderId`: nullable columns.
4. `CREATE TABLE "PlatformPolicy"` + `PlatformPolicy_key_key` +
   `PlatformPolicy_area_key_idx`.
5. `CREATE INDEX "DigitalSupplier_key_idx"`.
6. 21 `ADD CONSTRAINT` foreign keys: `Cms*`/`Digital*`/promotion audit links with
   `ON DELETE SET NULL`, `DigitalCode_orderItemId_fkey` with `ON DELETE CASCADE`
   (as declared on the model).

Manual cleanup that would be unavoidable on a dirty database: orphaned `*Id` values
in any table listed in §5. The migration is designed to stop rather than guess.

## 7. Replay evidence (disposable PostgreSQL 16.16)

```
$ prisma migrate deploy                 # empty database "anan_replay"
All migrations have been successfully applied.

$ prisma migrate status
45 migrations found in prisma/migrations
Database schema is up to date!

$ prisma migrate diff --from-url "$DATABASE_URL" \
      --to-schema-datamodel prisma/schema.prisma --exit-code
No difference detected.                       # exit 0

$ prisma migrate diff --from-migrations prisma/migrations \
      --to-schema-datamodel prisma/schema.prisma --shadow-database-url … --exit-code
No difference detected.
```

### Data-preservation rehearsal

The 44-migration database was seeded with fixture rows before the new migration was
applied, then re-read afterwards:

| Fixture | Before | After |
|---|---|---|
| `CmsPage` row with `approvedByUserId = 'u_test'` | `approvedByUserId = 'u_test'`, title `Kept title` | `approvedById = 'u_test'`, title `Kept title` |
| `DigitalCode` created 2 days ago | no `updatedAt` column | `updatedAt == createdAt` |
| `DigitalOrderItem` created 5 days ago | no `updatedAt` column | `updatedAt == createdAt` |
| `PlatformPolicy` | table absent | table present, 2 indexes |
| `CmsAuditLog_actorId_createdAt_idx` | named `…actorUserId…` | renamed |

`prisma migrate status` then reported up to date and the diff was empty again.

## 8. Regression results

Performed against `anan_test`, an empty database built with all 45 migrations:

| Check | Result |
|---|---|
| `node --test test/demo-auth.cjs` | 9/9 pass |
| `NODE_ENV=test tsx --test test/auth-hardening.test.ts test/client-ip.test.ts` | 17/17 pass |
| `NODE_ENV=test tsx --test test/auth-rate-limit.integration.test.ts` (PostgreSQL) | 9/9 pass |
| `NODE_ENV=test tsx --test test/auth-regression.integration.test.ts` (PostgreSQL) | 11/11 pass |
| `npx jest` (API unit suites) | 9 suites / 46 tests pass |
| `tsc --noEmit -p tsconfig.build.json` (API) | exit 0 |
| `nest build` | exit 0 |
| `next build` (web) | exit 0 |
| `prisma validate` | valid |

`prisma generate` was re-run after the schema changes, so the API is typechecked
against the corrected client (this is what proves the renamed CMS fields and the
`tags` change did not break a reader/writer).

Not run: API ESLint (the package still has no `eslint.config.*` and no local eslint
binary — pre-existing, tracked in `known_issues.md`), catalogue/order HTTP E2E,
browser click-through.

## 9. Remaining risks

1. **The corrective migration has not been applied to any shared database.** A
   production cut needs a verified backup, the §5 pre-flight queries on a restored
   copy, and a maintenance window.
2. **`DigitalOrder.promoCode` is written again (2026-12-01 follow-up).** The digital
   checkout now stores the applied code (`quote.promoCode`) and `orderView` returns
   it, matching the physical checkout. Before that follow-up the column existed in
   both schemas but only the physical `Order` writer populated it.
3. **Prisma `migrate diff` cannot prove *semantic* equivalence.** It compares tables,
   columns, types, defaults, indexes, uniques and FKs; check-constraints or triggers
   added outside Prisma would not appear. None are known in this database.
4. **`CmsHero` was removed from the schema.** If the hero-group redesign is still
   wanted, it must come back as a deliberate feature with its own migration, service
   code and storefront changes — not as schema-only drift.
5. **CI is now the durable guard.** `.github/workflows/ci.yml` replays the full chain
   on an empty PostgreSQL service and asserts an empty `migrate diff`, both from the
   replayed database and from `prisma/migrations` with a shadow database. `db push`
   is still used by the local Compose profile only; the workflow is documented in
   [migration-workflow.md](migration-workflow.md).

## 10. Post-commit review (2026-12-01)

A review of `7e92ae5` and a re-run of every check on a disposable PostgreSQL 16.16
found one real regression and two smaller gaps. All are fixed in the follow-up
commit.

| # | Severity | Finding | Resolution |
|---|----------|---------|------------|
| 1 | **P1** | `cms.service.ts` still wrote the pre-rename `approvedByUserId` for **all** CMS entities, and the update payload is passed as a dynamic record, so TypeScript could not catch it. After the rename, Admin approve/publish threw a Prisma "Unknown argument" error on pages, banners, sections, campaigns, blog posts and announcements. Conversely `CmsHeroSlide` never had its column renamed, so a blanket rename would have broken hero slides. | `publicationFields` now selects `approvedById` for the six renamed tables and `approvedByUserId` for hero slides; `cms.service.spec.ts` pins both columns and the navigation case. Verified through HTTP: page submit → approve → publish and hero approve, with DB rows showing `approvedById` and `approvedByUserId` respectively. |
| 2 | P3 | `DigitalOrder.promoCode` existed in both schemas but no writer populated it for digital orders, so the schema comment and support story were only true for physical orders. | Digital checkout now writes `quote.promoCode` and `orderView` returns it. `promotions.e2e.mjs` (24/24) confirms the stored code. |
| 3 | P2 | `prisma db seed` failed on a **fresh** database: `seed-all.ts` imports `seed.ts`, whose top-level `main()` ran a second, concurrent pass that raced the first on `CategoryAttributeOption(attributeId, value)`. | `seed.ts` only self-runs when it is the entry point (`require.main === module`); the full seed now succeeds on an empty database. |
| 4 | P3 | The CMS models have no index on the new `approvedById` columns, so `ON DELETE SET NULL` and joins scan the table. | Left as an observation: CMS tables are small and Prisma would report a schema change; add `@@index([approvedById])` only if content volume grows. |
| 5 | P3 | `ADD CONSTRAINT` takes `ACCESS EXCLUSIVE` and validates every row, and Prisma has no automatic rollback. | Documented in [migration-workflow.md](migration-workflow.md) §5–§7 with the `NOT VALID`/`CONCURRENTLY` guidance. |

## 11. Reproduction commands

```bash
# disposable cluster
initdb -D data -U postgres --auth=trust
pg_ctl -D data -o "-p 55432 -k /tmp" -l pg.log start

# empty replay + diff
DATABASE_URL=postgresql://postgres@127.0.0.1:55432/anan_replay \
  npx prisma migrate deploy
DATABASE_URL=… npx prisma migrate status
DATABASE_URL=… npx prisma migrate diff --from-url "$DATABASE_URL" \
  --to-schema-datamodel prisma/schema.prisma --exit-code
```

## Appendix A — `CmsHero` removal audit (2026-12-01)

Searched the whole repository: API modules, web routes/components, Admin and Seller
pages, seed scripts, tests, migrations and docs.

| Question | Evidence |
|---|---|
| Any active code using a `CmsHero` model? | No. The only `CmsHero` identifiers left are a React component name and a local response type in `apps/web/src/components/cms/cms-hero.tsx`, which call `/api/cms/public/home` and read its `heroSlides` array. |
| What does the CMS use instead? | `CmsHeroSlide` alone. `cms.service.ts` maps the `hero` entity to `prisma.cmsHeroSlide` (`model()`, admin CRUD, analytics) and `publicHome` queries `cmsHeroSlide` with status/window/device filters. |
| Does any CMS feature depend on hero-group fields (`slug`, `type`, `productId`, `slides`)? | No. Slides carry `title`, `subtitle`, `desktopImageUrl`, `mobileImageUrl`, `backgroundVideoUrl`, CTA, device/locale/audience, schedule and counters; nothing reads a parent hero. |
| Did a migration ever create a `CmsHero` table? | No. `grep -rn 'CREATE TABLE "CmsHero"' prisma/migrations` returns nothing; `20261130200249_cms_central` creates `CmsHeroSlide` with the flat columns. |
| Does any API contract, seed, worker or deployment step expect it? | No. No DTO, seed, worker or workflow references it. |

**Conclusion:** removal was correct. `CmsHero` existed only in `schema.prisma` as an
unreleased redesign, so it never had a table or data to preserve. If hero grouping is
wanted later it must ship as a feature (migration + service + storefront), not as
schema-only drift. No table or row was deleted.

## Appendix B — `DigitalOrder.promoCode` evidence

| Layer | Evidence |
|---|---|
| Prisma model | `DigitalOrder.promoCode String?` — nullable, no default, no `@unique`. |
| Migration-derived schema | Added by `20261130120000_pricing_promotion_engine`: `ALTER TABLE "DigitalOrder" ADD COLUMN "promoCode" TEXT;` (same statement adds `discountPaisa`). No later migration alters or drops it; the corrective migration does not touch it. |
| PostgreSQL after replay | `information_schema.columns`: `data_type = text`, `is_nullable = YES`, `column_default = null`. |
| Drift | `migrate diff` empty both from the replayed database and from the migration directory, so both schemas agree on the field. |
| Writers | Physical checkout: `customer-commerce.service.ts` writes `quote.promoCode`. Digital checkout: `digital-catalog.service.ts` now also writes `quote.promoCode` (added 2026-12-01; before that only `OrderDiscount`/`PromoRedemption` recorded the code). |
| Readers | `orderView` in `digital-shared.ts` returns it (customer and Admin views); promotions audit and support read `OrderDiscount`/`PromoRedemption` for the amounts. |
| Stored values | After `promotions.e2e.mjs` (24/24), `DigitalOrder` rows hold e.g. `AI20…` with `discountPaisa = 42000`, matching the quoted discount. |

**Conclusion:** the field exists in both schemas and is preserved rather than dropped.
It is an informational snapshot; the authoritative discount data remains
`OrderDiscount` + `PromoRedemption`.

## Appendix C — `User.mfa*` columns + undeclared Meta index (2026-12-13)

Signature: `prisma migrate diff --from-url $DATABASE_URL --to-schema-datamodel
prisma/schema.prisma --exit-code` failed after `migrate deploy`. The reviewed
generated diff had exactly two statements:

1. `ALTER TABLE "User" ADD COLUMN "mfaEnabled" BOOLEAN NOT NULL DEFAULT false,
   ADD COLUMN "mfaSecret" TEXT;` — `schema.prisma` declared both columns but no
   migration ever created them. This was the seed failure root cause:
   `apps/api/prisma/seed.ts` upserts a `User`, and Prisma threw `P2022: The
   column mfaEnabled does not exist in the current database`, so the fresh-DB
   seed died before any catalogue/social data existed.
2. `DROP INDEX "MetaAdAccount_sellerId_adAccountRef_key";` — an undeclared
   unique index that exists in migrated databases but not in the datamodel.
   Code looks up Meta ad accounts with `findFirst` and never relies on the
   index, so dropping it is safe.

Fix: new migration `20261213100000_schema_reconciliation` contains only those
two statements, taken from the reviewed diff. No old migration was edited.
Afterwards a fresh empty database passed `migrate deploy` + `seed-all.ts`
(exit 0), and `migrate diff --exit-code` returns 0 ("No difference detected").

The follow-up TOTP columns (`User.mfaEnrolledAt`, `User.mfaRecoveryCodes`,
`AdminMfaChallenge.method`/`failedAttempts`, `MfaRecoveryUsage`) shipped the
same way in `20261213110000_admin_totp_mfa`, also generated from a reviewed
diff, with diff 0 afterwards.
