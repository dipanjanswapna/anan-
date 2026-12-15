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
| `POST` | `/admin/products/:productId/images/direct/stream` | Admin streamed image upload |
| `GET` | `/products/:productId/reviews` | Published reviews + rating summary |
| `GET` | `/products/:productId/reviews/eligibility` | Why the viewer can/cannot review (`SIGN_IN`, `NOT_PURCHASED`, `ALREADY_REVIEWED`, `ELIGIBLE`) |
| `POST` | `/products/:productId/reviews` | Verified-buyer review (one per customer per product) |
| `GET` | `/admin/product-reviews?status=` | Review moderation queue |
| `PATCH` | `/admin/product-reviews/:id` | `{ action: "HIDE" \| "PUBLISH", note? }` |

`PATCH` accepts any subset. Send `compareAtPricePaisa: null` to clear a markdown; send an empty string for optional text to clear it. Keep `variants` out of a PATCH to leave variants untouched; send an empty array to remove them all.

## Form sections (Product Builder)

`apps/web/src/components/product-builder.tsx` is shared by seller create/edit and Admin create:

- **A. Basic information** — English/Bangla name, brand, category, short + long description, tags, search keywords.
- **B. Media** — picture upload sits inside the same form: match each photo to a colour/SKU. The first photo is the default. Product video URL lives here too.
- **C. Pricing** — regular price, sale price, cost price, live discount readout (all integer paisa).
- **D. Inventory** — SKU base, barcode, stock, low-stock alert, tracking toggle, warehouse.
- **E. Variants** — colour picker: tap a palette colour, or add a custom name and shade, then a size list builds the grid. Per-variant SKU/price/stock and the size chart editor sit here too.
- **F. Shipping & specifications** — weight, dimensions, shipping class, manufacturer, country of origin, warranty, return window + eligibility, attribute rows.
- **G. SEO & publishing** — SEO title, meta description, slug preview, visibility, product type.

Product types: `SIMPLE`, `VARIABLE`, `DIGITAL`, `PHYSICAL`, `BUNDLE`, `GROUPED`. Bundle/grouped are metadata only; there is no bundle pricing engine or grouped parent/child resolution yet. Schedule publication is not implemented (no schema field).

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
- `/seller/products/[productId]` — studio edit, listing status/lifecycle panel, Admin change-request/rejection notes, revision history from `ProductChangeLog`, inline picture uploader by colour, public link.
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
- No bulk upload/CSV import.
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
