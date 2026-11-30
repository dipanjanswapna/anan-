# Catalogue category hierarchy

The shop uses a three-level tree: **mother category → category → subcategory**,
for example `Fashion → Men → Punjabi`. Products can sit on any level; a listing
always includes descendants.

## Data model

`Prisma.Category` (`apps/api/prisma/schema.prisma`):

| Field | Purpose |
|---|---|
| `parentId` | `null` for a mother category, otherwise the parent node |
| `sortOrder` | deterministic display order among siblings (set by the seed) |
| `slug` | globally unique URL handle (`fashion`, `men`, `men-panjabi`) |
| `isActive` | inactive nodes and their products are hidden from the storefront |

Migration `20261129200000_category_hierarchy` adds `sortOrder` and the
`(parentId, sortOrder)` index. Migrations are append-only.

## API contract

`GET /api/v1/catalog/categories` returns the **active tree flattened in
depth-first display order**:

```json
{
  "id": "…", "nameEn": "Men", "nameBn": "পুরুষ", "slug": "men",
  "parentId": "…", "sortOrder": 0, "level": 2,
  "productCount": 12, "ownProductCount": 0
}
```

- `level` is 1-based; children always follow their parent.
- `productCount` aggregates approved products in the node **and all descendants**
  so a mother category never reads "0 items" while its leaves hold stock.
- `ownProductCount` counts only products attached directly to the node.
- Inactive categories are omitted; products of an inactive category are excluded.

`GET /api/v1/catalog/products?category=<slug>` resolves the slug to itself plus
every active descendant before querying, so `category=fashion`, `category=men`
and `category=men-panjabi` all return a Punjabi in `men-panjabi`.

`GET /api/v1/catalog/products/<productSlug>` returns the product's own category;
clients rebuild the breadcrumb trail from the tree.

## Frontend usage

`apps/web/src/lib/category-tree.ts` (server) fetches the tree and provides
`buildCategoryTree`, `categoryBreadcrumb`, `childCategories` and
`categoryLabel`. Consumers:

| Surface | Behaviour |
|---|---|
| `components/site-header.tsx` + `site-header-shell.tsx` | mother categories sit in the single browse strip beside New in / Deals / Stores / Social / All categories; mega menu columns from categories and their subcategories; mobile accordion drawer. Falls back to a static list if the API is unreachable. |
| `app/page.tsx` | square mother-category tiles with their category names as a hint |
| `app/categories/page.tsx` | mother categories only, each card listing its children |
| `app/categories/[slug]/page.tsx` | hierarchy breadcrumb, child chips, products (incl. descendants) |
| `app/products/page.tsx` + `components/product-filter-bar.tsx` | `components/category-cascade.tsx`: mother category → category → subcategory dropdowns in the desktop sidebar and the mobile filter sheet; the deepest selected slug is submitted as `category`. Aggregated counts stay in the API response. |
| `app/products/[slug]/page.tsx` | mother → category → subcategory breadcrumb for the PDP |
| `components/seller-product-form.tsx` | indented category picker so sellers choose the leaf |
| `app/sitemap.ts` | every active node |

## Seeded tree

`apps/api/prisma/seed.ts` upserts the tree idempotently (slug-keyed, parents
before children, `sortOrder` by index): 6 mother categories, 47 nodes in total —
Fashion (Men/Women/Kids with leaves such as Punjabi, Shirts, Saree), Electronics,
Beauty, Home & Living, Grocery and Books. Run it with
`corepack pnpm --filter @anan/api exec prisma db seed` (or `tsx prisma/seed.ts`)
after `prisma migrate deploy`.

## Rules for future work

- Do not create a second category source (hard-coded nav lists, separate tag
  tables). Extend this tree.
- Keep slugs stable once products reference them; rename by adding a node and
  moving products, not by changing an existing slug.
- A new level must be reflected in `level`-aware UI (indentation, breadcrumb,
  mega-menu column count); the current design supports three levels.
- Category delete is guarded by `onDelete: Restrict`; deactivate (`isActive`)
  instead of deleting nodes that hold products.

## Not implemented

- Admin CRUD UI for categories (the API exposes read + filter only; changes go
  through the seed or a reviewed SQL/Prisma task).
- Per-category merchandising (featured image, banner, custom order in nav beyond
  `sortOrder`) and colour/size facets — the catalogue has no variant data.
