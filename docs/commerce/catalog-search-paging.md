# Catalogue search and paging

## Endpoint

`GET /api/v1/catalog/products` returns the public catalogue.

| Parameter | Meaning |
|---|---|
| `search` | Words to match. Every token must match, and results are ranked in application code (name beats brand, brand beats description). |
| `category` | Category slug. Returns the category and every active child. |
| `sort` | `newest` (default), `popular`, `price_asc`, `price_desc`, `name_asc`, `rating`. |
| `page`, `limit` | Offset paging. `limit` is 1–48. Use this for page-number links, sitemaps and old URLs. |
| `cursor` | Keyset page position. Copy `pagination.nextCursor` from the previous page. |
| `minPrice`, `maxPrice`, `inStock`, `onSale`, `brand`, `availability`, `sellerRating`, `attrs`, `ids` | Filters. |

The response is `{ items, pagination: { page, limit, total, totalPages, nextCursor } }`.

## Paging: use the cursor

Offset paging (`page=2`) computes `skip = (page - 1) * limit`. If a product is
approved or removed between two requests, every later row moves one place: page
2 repeats the last card of page 1, or skips one.

A cursor fixes this. It holds the sort key of the last row the shopper saw, and
the next request asks for rows **strictly after** it:

1. First request: `?page=1&limit=24`. Read `pagination.nextCursor`.
2. Next request: `?limit=24&cursor=<nextCursor>`. Do not send `skip`.
3. Stop when `pagination.nextCursor` is `null`.

Rules that make this safe:

- `id` is the tie-break of every sort, so two products with the same price or
  name still have one fixed order.
- A cursor from a different sort is ignored. The page then starts from `page`.
- A cursor stays inside the filters of the request. It names one public row; it
  cannot reach a product the filters would not already return.
- The cursor is opaque, at most 300 characters, and rejected if malformed
  (`decodeCatalogCursor`), so a bad value never becomes a query filter.

The storefront product list sends the cursor on its Next link. Previous and
every filter change use offset paging, so shareable `?page=N` URLs keep working.

## Ranking windows

Relevance, typo fallback and popular sorting read a bounded window
(`SEARCH_CANDIDATE_LIMIT` 300, `FUZZY_CANDIDATE_LIMIT` 200, popular 400), rank
it in memory, and page inside the ranked list with the same cursor rule. A
result set larger than the window uses the stable newest-first database path.

## Not verified

- Real PostgreSQL query plans for the keyset `where` under a large catalogue.
- Behaviour during a long browsing session with heavy concurrent writes.
- Staging and Production.
