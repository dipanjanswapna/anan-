# Seller store profiles and storefronts

> Local increment, 2026-11-30. Not merged, not production-deployed. Browser interaction and visual review are not recorded.

Each approved seller has one branded storefront at `/stores/<store-slug>`. The seller profile is the store: `SellerProfile` was extended rather than duplicating a second `Store` entity. Products, digital products, orders, reviews and pricing stay in their existing modules.

## Data model

Migration `20261130094025_store_profile_system` adds branding and storefront fields to `SellerProfile`:

- identity: `tagline`, `description`, `logoUrl`, `bannerUrl`, `businessCategory`
- contact: `contactEmail`, `contactPhone`, `address`, `city`, `socialLinks` (JSON)
- presentation: `themeColor`, `productLayout` (`GRID` / `LIST`), `sections` (JSON array)
- trust and operations: `isPublished`, `featured`, `verifiedAt`, `commissionRateBps`
- verification notes: `verificationNotes` (Admin internal/decision note)

Supporting models: `StoreFollower`, `StorePolicy`, `StoreVerification`, `StoreSlugHistory`, `StoreCollection`, `StoreCollectionItem`, `StoreAnnouncement`, `StoreReviewReply`. `ProductReview.storeReply` exposes the seller reply; ratings are not copied into a separate review table. Migration `20261130094113_store_status_restricted_closed` adds `SellerStatus.RESTRICTED` and `CLOSED`.

## Public storefront

`GET /catalog/stores/:storeSlug` returns either `{ redirectTo }` for a renamed store or the storefront:

- store profile, rating average/count/distribution, follower count
- paginated approved physical products
- approved digital products with an active plan
- active collections with approved items
- active policies, unexpired published announcements
- latest published reviews with seller replies

Only stores with status `APPROVED` and `isPublished: true` are public. Suspension, restriction or closure sets `isPublished: false`. Approval does not automatically republish a hidden store.

`/stores` lists published approved stores with search, category, featured and verified filters.

The storefront page renders the saved banner, logo, accent colour, tagline, section set and product layout. Old slugs redirect through `StoreSlugHistory`; a slug can be reused only when it is not a current slug or recorded history entry.

## Seller controls

Controller prefix: `/sellers/me/store` (seller token required).

| Area | Endpoints |
| --- | --- |
| Profile | `GET`, `PATCH` |
| Media | `POST /media` (`logo` or `banner`, JPEG/PNG/WebP/AVIF base64) |
| Policies | `GET`, `PUT /policies` |
| Verification | `GET`, `POST /verification` |
| Collections | `GET`, `POST /collections`, `PATCH`/`DELETE /collections/:id` |
| Announcements | `GET`, `POST /announcements`, `PATCH`/`DELETE /announcements/:id` |
| Reviews | `GET /reviews`, `POST`/`DELETE /reviews/:reviewId/reply` |
| Followers | `GET /followers` |
| Analytics | `GET /analytics` |

Rules enforced server-side:

- Slug format is lowercase letters, numbers and single hyphens; reserved and in-use slugs are refused and old slugs are written to history.
- Branding media uses the shared local-media driver when configured. In S3 mode uploads return `503` and the seller must paste a public `https` URL; no browser-side S3 secret.
- Fourteen profile fields drive completion percentage and a missing-field list shown in the Seller Centre.
- Sellers can only reply to reviews of their own products. They cannot edit or delete a customer review or rating.
- Seller analytics cover the last 30 days, a 14-day delivered-revenue series and top products. Product-view tracking is not available (`productViewsAvailable: false`).

Web surfaces: `/seller/store` (the store studio) and `/seller/store` navigation in the Seller Centre.

## Customer follows

- `GET /customers/me/followed-stores`
- `POST` / `DELETE /customers/me/followed-stores/:sellerId`

Follow requires a published approved store. The public storefront’s Follow button uses the same-origin `/api/account/me/followed-stores` proxy and sends signed-out visitors to login. Notification frequency limits and unsubscribe are not implemented yet; following currently stores the relationship only.

## Verification and Admin management

Seller verification request: business name/type, optional document URL and note. Statuses are `PENDING`, `APPROVED`, `REJECTED`. A request cannot be submitted while one is pending. Only Admin approval sets `verifiedAt` and the public badge.

Admin endpoints, guarded by `ADMIN` or `STAFF` with `SELLER_APPLICATIONS_REVIEW` or `STORE_MANAGE`:

| Action | Endpoint |
| --- | --- |
| List/search/filter | `GET /admin/stores` |
| Detail | `GET /admin/stores/:id` |
| Status | `PATCH /admin/stores/:id/status` (`APPROVED`, `SUSPENDED`, `RESTRICTED`, `CLOSED`) |
| Verification decision | `POST /admin/stores/:id/verification` (`APPROVED` / `REJECTED` with note) |
| Feature | `POST /admin/stores/:id/feature` |
| Commission | `PATCH /admin/stores/:id/commission` (0–50%, basis points) |

Every mutation writes `AdminAuditLog`. Admin UI: `/admin/stores` under People & partners.

## Pricing boundary

Store profiles do not own a discount engine. Seller campaigns, platform campaigns and promo codes must continue through the central pricing engine. Seller store campaigns are not implemented; currently only Admin/authorized staff create campaigns.

## Deferred and known gaps

- Advanced drag-and-drop store builder, section ordering UI beyond enable/disable, scheduled promotional banners and custom domains.
- Seller-side digital product authoring. Approved digital products appear on the storefront but are still created in the Admin digital centre.
- Notification preferences, frequency caps, unsubscribe and follower notification delivery.
- Product view / conversion analytics.
- Store report/complaint queues and dedicated fraud workflow.
- Collection item ordering UI is not exposed; the API accepts `productIds` and `sortOrder`.
- The storefront reads with a 60-second revalidate window, so seller edits can take up to a minute to appear publicly.

## Evidence

- API typecheck, `nest build`, web typecheck pass.
- `apps/api/test/store-profile.e2e.mjs` passes 22/22 against the local API: profile save, policies, announcement, collection visibility, customer follow/unfollow, public storefront content, authorization boundaries, Admin search/detail/feature/commission.
- Old-slug redirect verified by temporarily renaming the demo store: the API returned `{ redirectTo }` and the web route answered `307` to the new slug. The demo slug was restored through Prisma and the history row removed.
- Local HTTP smoke: `/stores/anan-demo-store` renders saved tagline, announcement and policies; `/stores` lists the new card fields; `/seller/store` and `/admin/stores` return 200 for the respective roles; Admin store list/detail/feature and followed-store proxies respond.
- Not verified: browser click-through, visual review, production migration, custom-domain routing, S3 media upload, notification delivery.
