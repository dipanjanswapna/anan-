# Catalogue category hierarchy

The shop uses a three-level tree: **mother category → category → subcategory**,
for example `Fashion → Men → Punjabi`. Products are attached only to subcategories
(level 3); a listing always includes descendants when filtering by a mother or
mid-level category.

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
- Products are stored only on subcategories (level 3). `productCount` aggregates
  approved products in the node **and all descendants** so a mother category
  never reads "0 items" while its leaves hold stock.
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

## Category data

The demo category seed was removed with the demo data cleanup (`8ba7798`).
Create and organise the three-level tree in Admin (`/admin/categories`); the
storefront reads it from `/api/v1/catalog/categories`.

## Rules for future work

- Do not create a second category source (hard-coded nav lists, separate tag
  tables). Extend this tree.
- Keep slugs stable once products reference them; rename by adding a node and
  moving products, not by changing an existing slug.
- A new level must be reflected in `level`-aware UI (indentation, breadcrumb,
  mega-menu column count); the current design supports three levels.
- Category delete is guarded by `onDelete: Restrict`; deactivate (`isActive`)
  instead of deleting nodes that hold products.

## Admin category management

Admin endpoints under `/admin/categories`:

| Endpoint | Purpose |
|---|---|
| `GET /admin/categories` | list, stats, impact preview data |
| `POST /admin/categories` | create (parent/level rules enforced) |
| `PATCH /admin/categories/:id` | update name, names, slug, parent, sort order, visibility |
| `PATCH /admin/categories/reorder` | bulk reorder: body `{ "ids": ["<id>", …] }`; `sortOrder` is rewritten within each parent group (selected ids follow the given order, the rest keep their relative order) |
| `PATCH /admin/categories/:id/move` | reorder up/down |
| `POST /admin/categories/bulk` | bulk activate/deactivate/archive (selected ids plus their descendants) |
| `POST /admin/categories/:id/archive`, `:id/restore` | archive / restore |
| `DELETE /admin/categories/:id` | dependency-checked delete |
| `GET /admin/categories/:id/versions` | version history (newest first): version, action, actor, changed fields, snapshot |
| `POST /admin/categories/:id/versions/:version/restore` | restore a category to a stored version snapshot (re-validates hierarchy, depth, slug/name uniqueness and redirects) |

Every mutation (create, update, activate/deactivate, archive, restore, bulk
actions, reorder/move, version restore) stores a `CategoryVersion` snapshot row
(`categoryId`, `version`, `action`, `actorUserId`, `snapshot`, `changed`,
`createdAt`). Version numbers start at 1 per category and are unique per
category; the writer locks the category row (`SELECT … FOR UPDATE`) so
concurrent mutations cannot allocate the same number. The Admin UI shows a
History modal per category with the version list and a Restore button.

Restore safety rules (`CategoriesService.restoreVersion`):

- version must be a positive integer that belongs to the category;
- parent must exist, must not be archived, must not be the category or one of
  its descendants, and the moved subtree must stay within 3 levels;
- name and slug must stay unique; a changed slug rewrites `CategoryRedirect`;
- snapshot text fields are trimmed and length-checked, a bad archive date is
  refused, a non-numeric `sortOrder` becomes 0;
- an archived snapshot is restored inactive and archives its descendants; an
  inactive snapshot deactivates its descendants; descendant versions are
  recorded too;
- the restore writes a `VERSION_RESTORED` audit row and a new `RESTORED`
  version.

The Admin list UI (`apps/web/src/components/admin-categories.tsx`) adds search
by English name, Bangla name or slug; filters by parent, level and status
(active/inactive/archived); sorting by name, product count or sort order with
direction; 20-row pagination; and a Reorder button in the bulk toolbar that
sends the selected ids in display order.

## Not implemented

- Drag & Drop reorder, Category Templates, Clone, Smart Category Intelligence,
  Advanced Attribute Builder and other P1/P2 features.
- Per-category merchandising (featured image, banner, custom order in nav beyond
  `sortOrder`) and colour/size facets — the catalogue has no variant data.
