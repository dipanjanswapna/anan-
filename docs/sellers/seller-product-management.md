# Seller Product Studio & Admin Product Approval

> Full product-creation system: Seller Product Studio → Admin review → public catalogue. All endpoints live under the existing `/api/v1` prefix.

## Ownership and permissions

- Seller endpoints require an approved seller session (`role = SELLER`, `sellerProfile.status = APPROVED`). The seller is derived from the session token; a client-supplied seller id is never trusted.
- Every read and write is scoped by `sellerId`, so a seller cannot view or modify another store's product.
- Admin endpoints require `role = ADMIN`, or `STAFF` with the `PRODUCT_REVIEW` permission row in `AdminPermission`.
- Product review actions write an `AdminAuditLog` row; product decisions are also mirrored into `ProductChangeLog`.
- Unapproved products never appear in public APIs: catalogue queries require `status = APPROVED`, `visibility = PUBLIC`, an approved seller and an active category.

## Lifecycle

```
(create) → DRAFT → submit → PENDING_APPROVAL → Admin approve → APPROVED (public)
                                  ↘ Admin request changes → CHANGES_REQUESTED → edit → submit …
                                  ↘ Admin reject → REJECTED → edit → DRAFT → submit …
DRAFT | APPROVED | CHANGES_REQUESTED | REJECTED → archive → ARCHIVED → restore → DRAFT
APPROVED → Admin suspend → SUSPENDED → Admin restore → APPROVED
APPROVED → seller edits shopper-facing content → PENDING_APPROVAL (listing paused)
```

Rules enforced in `seller-products.service.ts`:

- Submitting requires at least one product image. Pictures are live at once and never reviewed one by one.
- Only `DRAFT`, `CHANGES_REQUESTED` and `REJECTED` products can be submitted; Admin may review `PENDING_APPROVAL` (and publish its own `DRAFT`).
- `REQUEST_CHANGES` requires a written note. It moves a pending listing to `CHANGES_REQUESTED` without rejecting it; the seller can edit in place and resubmit. `REJECT` also requires a reason and is reserved for listings that should not return without a substantive correction.
- Editing an `APPROVED` product's content (name, description, price, category, media, variants, specs, SEO) moves it back to `PENDING_APPROVAL`, clears `publishedAt` and pauses the public page until re-approval. This is the "no change without approval" rule.
- Stock, low-stock alert, inventory tracking and warehouse are operational fields: editing them keeps the listing live and is only appended to the change log.
- Archived products cannot be edited until restored.
- Price must be at least ৳1 (100 paisa). A compare-at price must be strictly higher than the price or omitted.
- Categories must exist and be active.
- The slug is generated once from the English name and stays stable, so public URLs do not break when copy changes.

## Automation

Per product (server-generated, never trusted from the client):

- `productCode` — 8-digit customer-facing reference, retried on collision.
- Variant `sku` — `ANAN-<productCode>-<COL3>-<SIZE>`; duplicate SKUs are rejected.
- Variant `barcode` — deterministic 13-digit EAN-style value derived from the SKU.
- QR code — generated server-side on the product page per variant and deep-linked to `?colour=&size=`.
- Per-variant price and stock; the product-level stock is kept in sync with the variant sum when variants exist.

## API contract

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/sellers/me/products?status=&search=&page=&limit=` | List own products with status counts and pagination |
| `POST` | `/sellers/me/products` | Create a `DRAFT` product with variants, specs, size chart, SEO |
| `GET` | `/sellers/me/products/export` | Bulk CSV export of own products (bounded, see "Bulk CSV") |
| `POST` | `/sellers/me/products/import` | Bulk CSV import `{ csv }` creating `DRAFT`s only, per-row results |
| `GET` | `/sellers/me/products/:productId` | Read own product with images and variants |
| `GET` | `/sellers/me/products/:productId/changelog` | Price/stock/content change history |
| `PATCH` | `/sellers/me/products/:productId` | Update own product (content edit re-enters review) |
| `POST` | `/sellers/me/products/:productId/submit` | Submit a draft, changes-requested or rejected product for review |
| `POST` | `/sellers/me/products/:productId/archive` | Archive a product (delists it) |
| `POST` | `/sellers/me/products/:productId/restore` | Restore an archived product as a draft |
| `DELETE` | `/sellers/me/products/:productId` | Delete a listing, its colours, sizes and pictures. Refused when the product has customer orders or is waiting for review; archive it instead |
| `POST` | `/sellers/me/products/:productId/images/direct/stream` | Local media driver: streamed image upload (raw bytes in the body; alt text / colour as query) |
| `GET` | `/sellers/me/products/:productId/images` | Own image library, grouped by colour |
| `GET` | `/admin/products?status=&search=&page=&limit=` | Review queue with per-status counts; defaults to `PENDING_APPROVAL` |
| `GET` | `/admin/products/sellers` | Approved sellers the Admin can author listings for |
| `POST` | `/admin/products` | Admin creates a product on a seller's behalf (`sellerId`, optional `publishNow`) |
| `PATCH` | `/admin/products/:productId/review` | `{ action: "APPROVE" \| "REQUEST_CHANGES" \| "REJECT" \| "SUSPEND" \| "RESTORE", notes? }`; `REQUEST_CHANGES` and `REJECT` require notes |
| `GET` | `/sellers/me/products/:productId/versions` | Saved content versions, newest first, with actor and changed fields |
| `POST` | `/sellers/me/products/:productId/versions/:version/restore` | Restore the listing details from a saved version (seller ownership required) |
| `GET` | `/admin/products/:productId/versions` | Admin read of any listing's saved versions (`CATALOG_MANAGE`) |
| `POST` | `/admin/products/:productId/versions/:version/restore` | Admin restore of any listing; status stays unchanged |
| `POST` | `/admin/products/:productId/images/direct/stream` | Admin streamed image upload |
| `GET` | `/products/:productId/reviews` | Published reviews + rating summary |
| `GET` | `/products/:productId/reviews/eligibility` | Why the viewer can/cannot review (`SIGN_IN`, `NOT_PURCHASED`, `ALREADY_REVIEWED`, `ELIGIBLE`) |
| `POST` | `/products/:productId/reviews` | Verified-buyer review (one per customer per product) |
| `GET` | `/admin/product-reviews?status=` | Review moderation queue |
| `PATCH` | `/admin/product-reviews/:id` | `{ action: "HIDE" \| "PUBLISH", note? }` |

`PATCH` accepts any subset. Send `compareAtPricePaisa: null` to clear a markdown; send an empty string for optional text to clear it. Keep `variants` out of a PATCH to leave variants untouched; send an empty array to remove them all.

## Form sections (Product Studio)

`apps/web/src/components/product-builder.tsx` is shared by seller create/edit and Admin create/edit. It follows the brand v2 system (white canvas, pink/magenta accent, charcoal text, 4px controls, uppercase bold primary action) and presents eight steps instead of one long form. Every screen uses one row of small numbered step buttons (01–08) that wraps the sections in a horizontally scrollable strip; each button is clickable and shows a check when its section is ready. From `lg` up the live public card preview, listing readiness and deterministic smart checks sit beside the editor; below `lg` the same panels sit in a collapsible drawer under it. A product-name duplicate check warns when the same seller already has a non-archived product with that name (case-insensitive).

- **01 Basic information** — English/Bangla name, brand, product type, short + long descriptions, tags, search keywords, character counters, duplicate-product warning.
- **02 Category & attributes** — cascading Mother Category → Category → Subcategory picker, then the dynamic fields loaded from `/api/catalog/category-attributes`; required-field counter. If no categories exist yet, the page says Admin must add them in Admin → Categories (it no longer blames a stopped API).
- **03 Variants** — colour palette or custom colour name/shade, size list, colour × size grid with per-variant SKU, barcode, price and stock. Duplicate/blank combinations and invalid stock or price block the local save.
- **04 Media Studio** — shared `media-studio.tsx` with Main & Gallery, Colour Images and Video tabs. Upload by drag-and-drop or Browse straight from the form (no draft save first; pre-draft pictures stage under a workspace token and move onto the draft when it is saved). The first valid picture is the default; each thumbnail offers Set as Default, Alt text, move earlier/later, colour gallery, Replace, Rotate 90° and Delete. Up to 20 pictures per product; the Video tab stores the optional video URL.
- **05 Pricing** — selling price, regular price, cost price, live discount readout and a private margin estimate (selling price minus cost, before marketplace charges; all integer paisa).
- **06 Inventory** — stock, low-stock alert, warehouse, tracking toggle. Variant stock is summed and read-only while variants exist.
- **07 Shipping & policies** — weight, dimensions, shipping class, manufacturer, country of origin, warranty, return window + eligibility, size chart editor and manual specification rows.
- **08 SEO & publishing** — SEO title (70 chars), meta description (320 chars), search snippet preview, visibility, product code and URL slug.

The progress header shows section completion and product code. `apps/web/src/lib/product-studio.ts` holds pure helpers for slug generation, variant-row validation, readiness scoring and smart checks; `product-studio.test.ts` covers them (10 tests). Readiness is advisory only — the existing server validation and approval workflow remain the source of truth. Product types: `SIMPLE`, `VARIABLE`, `DIGITAL`, `PHYSICAL`, `BUNDLE`, `GROUPED`. Bundle/grouped are metadata only; there is no bundle pricing engine or grouped parent/child resolution yet. Schedule publication is not implemented (no schema field). AI content generation, background removal and duplicate-image detection are not built (KI-095); bulk CSV import/export was added later (see "Bulk CSV import/export").

## Version history

Every listing save records one immutable `ProductVersion` row: version number, action (`CREATED`, `UPDATED`, `RESUBMITTED`, `SUBMITTED`, `ARCHIVED`, `RESTORED`, `PUBLISHED`, `ADMIN_APPROVE`/`ADMIN_REJECT`/…, `VERSION_RESTORED`), actor, role, createdAt, a JSON snapshot and the changed fields. The product row is locked (`SELECT … FOR UPDATE`) before the next version number is allocated, so concurrent saves cannot collide on `(productId, version)`. Version rows cascade-delete with the product. Migration: `20261221000000_product_version_history`.

The snapshot holds the listing content: names, descriptions, category, brand, tags, search keywords, product type, visibility, prices, weight/dimensions, shipping facts, warranty/return terms, video, SEO fields, specification rows, size chart, category attribute values and the colour × size variant table. Stock figures are stored for the history view only.

Restore rules (`apps/api/src/modules/sellers/product-versions.ts` validates the stored snapshot first):

- The stored category must still be an active subcategory with an active parent chain; prices, category attribute values (required fields included) and variants are re-validated with the same rules as a normal save.
- **Stock is not rolled back.** A colour/size combination that still exists keeps its current stock; only a re-created combination takes the old snapshot number.
- Variants referenced by customer orders cannot be removed by a restore (same refusal as a normal save). SKU/barcode clashes with another product refuse the restore.
- **Status and approval:** a seller restore on a live (`APPROVED`) listing moves it to `PENDING_APPROVAL` and pauses the public page, like any other content edit. An Admin restore leaves the status unchanged. Seller restore is refused on archived or suspended listings.
- Pictures, product code, slug and publication dates are not part of a restore. A restore writes a `ProductChangeLog` entry (`VERSION_RESTORED`), an Admin audit row (`PRODUCT_VERSION_RESTORED`) for Admin restores, and a new `RESTORED` version.
- A corrupted snapshot (wrong types, oversized text, invalid price/variant) is refused without touching the listing.

UI: `apps/web/src/components/product-versions.tsx` renders the "Saved versions" panel in the Seller Centre editor (`/api/seller/products/:id/versions`) and the Admin editor (`/api/admin/products/:id/versions`). Each row shows version, action, time, actor, changed fields and a Restore button with a confirm prompt. The older `ProductChangeLog` timeline stays as "Revision history". Tests: `apps/api/src/modules/sellers/product-version.spec.ts` (8 tests).

## Bulk CSV import/export (batch 7, KI-095)

Seller-only, credential-free, no schema change. Pure parsing/validation/serialisation lives in `apps/api/src/modules/sellers/product-bulk-csv.ts`; the service methods are `SellerProductsService.exportCsv` / `importCsv`; the UI panel is `apps/web/src/components/seller-products-bulk.tsx` on `/seller/products` (export, template download, import, per-row results), proxied through the seller catch-all allowlist (`products/export` GET, `products/import` POST).

- **Export** returns the session seller's own products only (never another store's), most recently updated first, capped at 1,000 rows with `count`/`total`/`truncated` stated. Columns: `productCode,status,slug,nameEn,nameBn,brand,categoryId,categorySlug,pricePaisa,compareAtPricePaisa,costPricePaisa,stockOnHand,shortDescriptionEn,shortDescriptionBn,descriptionEn,descriptionBn,tags,searchKeywords,weightGrams,warehouse,manufacturer,countryOfOrigin,warrantyDays,returnDays`. Money is integer paisa; tags are semicolon-separated; cells starting with `= + - @` are apostrophe-escaped so a spreadsheet opens them as text, not formulas (and the import un-escapes them, so export → import round-trips).
- **Import** accepts the same columns in any order, at most 100 rows and 256 KB per file (whole-file refusal above that, unknown/duplicate/missing-required headers, or an unterminated quote). Required per row: `nameEn` (3–160), `pricePaisa` (integer, 100–1,000,000,000), and `categorySlug` (resolved to an active category, then the normal subcategory-chain check) or `categoryId`. Optional fields mirror the create DTO bounds; compare-at must exceed price. `sellerId`, `status`, `productCode`, `slug` and `id` columns are read and **ignored** with a per-row warning — the seller always comes from the session and every created row is a private `DRAFT`.
- Each valid row is created through the existing `createOnBehalfOf` path, so category, pricing, duplicate-warning, change-log, version-history and the in-transaction `lockSellerSessionForWrite` guard are identical to a single Product Studio save. Rows are independent: a bad row fails itself with its errors, earlier drafts stay, and the response reports `created`/`failed` plus one result per row (row number counting the header as row 1, draft product code, warnings, duplicate warning). Duplicate names inside the file warn but still import. A session revoked mid-import aborts before any further write with 401 carrying the results so far.
- Nothing is submitted, approved or published by import: the seller still adds pictures and submits each draft for Admin review. Variants, pictures, category attribute values, specs and size charts are **not** in the CSV; they are added per product in Product Studio. There is no bulk price/stock edit of existing listings yet (price is content that re-enters review, stock is operational — that split needs its own slice), and no AI description/SEO generation (no provider is configured; see KI-095).
- Tests: `product-bulk-csv.spec.ts` (13) — parser/serialiser round-trip, formula escaping, per-row errors, header/bounds refusals, ignored server-owned columns, draft-only creation for the session seller, oversize refusal, revoked-session abort, export ownership scoping, missing-session refusal.

## Customer product experience

- PDP shows approved images, colour/size selection with per-variant SKU + QR, size chart, specification table, product code, seller, rating summary, verified-review form and related products.
- Trust badges read the platform capability ledger: "100% Original Products" only when `catalogue.product_approval` is LIVE, COD badge from `payment.cod`, and the seller-selected `returnDays` window ("7 days returns and exchanges") when eligible.
- Reviews are **verified-purchase only**: an `OrderItem` whose `SellerOrder.status = DELIVERED`. The API enforces this; the UI only explains it. Reviews are never seeded or invented.
- Reviews can be hidden by Admin (`HIDDEN`) without deleting the row.

## Media

- No S3 credentials are configured, so the local driver is active: the browser downscales photos, posts base64 to the API, magic bytes are checked, bytes are written under `MEDIA_LOCAL_DIR` (default `apps/api/.media`), and `GET /media/*` serves them.
- The storefront proxies `/api/media/*` so preview hostnames work without exposing the API port.
- With S3 configured, the existing presigned-upload + complete flow is used instead.

## Web surface

- `/seller/products` — status counts, filters, search, submit, archive, restore, delete, Admin change-request and rejection notes.
- `/seller/products/new` — full Product Studio, saves a private draft, then opens the colour picture uploader inline.
- `/seller/products/[productId]` — studio edit, listing status/lifecycle panel, Admin change-request/rejection notes, revision history from `ProductChangeLog`, saved versions with restore, inline picture uploader by colour, public link.
- `/admin/products/[productId]` — Admin editor: full studio, Product pictures panel (set default / remove / upload), listing summary and saved versions with restore.
- `/admin/products` — review queue with tabs (awaiting/changes requested/live/suspended/rejected/drafts/archived), approve, request-changes-with-note, reject-with-reason, suspend, restore, publish draft.
- `/admin/products/new` — Admin authoring: seller picker, full studio, image upload by colour (live at once), approve & publish after reading the listing summary.

## Database

`apps/api/prisma/migrations/20261130090000_product_studio_reviews/migration.sql` adds:

- Product studio fields: `productCode`, `brand`, `shortDescriptionEn/Bn`, `tags`, `searchKeywords`, `productType`, `visibility`, `costPricePaisa`, dimensions/shipping, `manufacturer`, `countryOfOrigin`, `warrantyDays`, `returnDays`, `returnEligible`, `videoUrl`, `seoTitle`, `seoDescription`, `attributes`, `sizeChart`, `publishedAt`.
- `ProductVariant.pricePaisa`.
- `ProductReview` (rating, title, body, `verifiedPurchaseAt`, order/seller-order references, unique `productId + userId`, `HIDDEN`/`PUBLISHED` status, `adminNote`).
- `ProductChangeLog` (field, previous/new value, actor, reason).
- New enums `ProductType`, `ProductVisibility`, `ReviewStatus` and `ProductStatus.SUSPENDED`. Migration `20261130104919_product_changes_requested` adds `ProductStatus.CHANGES_REQUESTED`.

The migration is append-only and was applied locally (`prisma migrate deploy`, 27 migrations) with `prisma generate` in this session. It has not been applied to staging/production.

## Security rules covered

1. Sellers only read/write their own products (session-derived seller id).
2. Approval/suspension only for ADMIN or STAFF with `PRODUCT_REVIEW`.
3. Price and stock changes are recorded in `ProductChangeLog`.
4. Media type is verified by magic bytes; image approval is separate from product approval (Admin uploads are self-approved).
5. Duplicate SKUs and invalid variant inputs are rejected by the API/DTO.
6. Submission requires an approved image; pricing/category/required fields are validated.
7. Product review runs in a `Serializable` transaction and re-reads status, so an update cannot race an approval into publishing unapproved content.
8. Unapproved/suspended/hidden products are filtered out of catalogue list, PDP and search.

## Known limitations

- Hard delete is available only for listings with no customer orders and no review in progress; everything else is archived.
- Bulk CSV covers simple draft creation and own-product export only: no variants/pictures/attributes in CSV, no bulk edit of existing listings, no scheduled or async import job (100 rows per request).
- Cart still keys on product, not variant; variant-level checkout is outstanding.
- Bundle/grouped product pricing/fulfilment logic and scheduled publication are not implemented.
- Admin cannot edit an existing seller listing in place from the console (review/suspend/restore + Admin-created listings only).
- Image malware scanning, EXIF stripping and production CDN remain outstanding (see `known_issues.md`).

## Verification status

- `prisma migrate deploy` + `prisma generate` — passed locally (27 migrations).
- `pnpm --filter @anan/api typecheck` — passed.
- `nest build` — passed.
- `pnpm --filter @anan/web typecheck` — passed.
- `next build` — passed.
- End-to-end HTTP run against local PostgreSQL + API: seller draft → image → submit → Admin image approve → product approve → public PDP (code, size chart, variants, rating) → non-buyer review refused → content edit re-enters review and delists → re-approve → stock-only edit stays live → suspend/restore → Admin-created product with auto-approved image published. All checks passed.
- `CHANGES_REQUESTED` HTTP flow: seller create → image → submit → Admin request changes with note → seller sees note and status → seller edits → resubmit → Admin approve. Product and both audit rows were removed after the test.
- Browser click-through of the new studio screens was **not** recorded.
