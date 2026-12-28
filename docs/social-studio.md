# ANAN Social Studio — Initial Implementation

## Scope in this increment
- Creator profile creation/update for authenticated CUSTOMER and SELLER accounts.
- Public creator profile and storefront route at `/social/creators/[handle]`.
- Single IMAGE or VIDEO post drafts through controlled direct-to-S3 uploads; external media URLs are disabled.
- Explicit creator submission to moderation; drafts and rejected/pending posts are private to their creator/Admin.
- Admin/Staff moderation queue. ADMIN is allowed; STAFF requires `SOCIAL_MODERATION` permission.
- Public feed returns only PUBLISHED posts.
- Audit log entry for each Admin moderation decision.

## API
- `GET/POST /api/v1/creators/me/profile`
- `GET /api/v1/creators/:handle`
- `GET/POST /api/v1/creators/me/posts`
- `POST /api/v1/creators/me/posts/:id/submit`
- `GET /api/v1/social/posts`
- `GET /api/v1/admin/social/posts`
- `PATCH /api/v1/admin/social/posts/:id/review`

Web proxy routes are under `/api/social` and use the existing HttpOnly `anan_session` cookie pattern. Raw session tokens are not exposed to browser JavaScript.

## Data model
- `CreatorProfile`: one profile per User; unique public handle.
- `SocialPost`: exactly one media type (IMAGE or VIDEO), one HTTPS URL, optional caption, and moderation state.
- Post status transitions: DRAFT → PENDING_REVIEW → PUBLISHED or REJECTED. Public feed/profile queries select PUBLISHED only.
- Migration: `20261128100000_social_studio_creator_foundation`.

## Product constraints
- No carousel, DMs, live commerce or paid sponsored placement.
- No 18+ publishing until genuine age assurance is implemented and reviewed.
- Moderation approval is mandatory for public visibility.

## Explicit limitations / next work
- Media URL only: this increment does not upload media, scan/re-encode files, verify media ownership, or enforce image/video codec and duration limits.
- No likes, comments, reports, block/mute, appeal flow, age assurance, moderation SLA queue, escalation/evidence retention, creator analytics or performance highlights yet.
- Social moderation is a first-pass admin review flow, not a complete Trust & Safety operation.
- No production deployment, migration execution or provider configuration is claimed.


## Trust & Safety increment — implementation in progress
- Users can report a published post once per post; report reasons include spam, harassment, hate, violence, sexual content, misinformation, copyright and other.
- Users can block/unblock a creator. Authenticated feed queries exclude blocked creators.
- Admin/Staff with Social Moderation permission can inspect open reports, dismiss a report, or hide the reported post. Report status changes and Admin audit entries are committed in one database transaction.
- Public feed sends the existing HttpOnly session cookie through the server proxy when present; raw session tokens remain server-side.
- New migration: `20261128113000_social_trust_safety`.
- API additions: `POST /api/v1/social/posts/:id/report`, `POST /api/v1/creators/:handle/block`, `POST /api/v1/creators/:handle/unblock`, `GET /api/v1/admin/social/reports`, `PATCH /api/v1/admin/social/reports/:id/review`.

## Remaining safety and media work
- Report/block controls are a first increment, not a staffed moderation operation. Appeals, evidence retention, escalation, abuse/rate limits and response SLAs remain.
- Blocking currently filters the authenticated public feed; it does not yet hide the creator profile if a user opens its URL directly.
- Controlled upload, file decode/re-encode, malware scan, content classification, media ownership verification and quota enforcement remain.
- Age assurance remains a hard prerequisite before any 18+ content or creator feature is enabled.
- Migration application, database integration tests, UI/browser verification and production rollout have not been claimed.


## Controlled Creator media upload — implementation increment
- Creator requests a short-lived (5-minute) S3 presigned PUT URL through `POST /api/v1/creators/me/posts/upload`; object keys are generated server-side under `social/quarantine/<creator-profile-id>/`.
- Creator browser uploads one file directly to S3, then calls `POST /api/v1/creators/me/posts/complete`. The API verifies the object with signed S3 HEAD and checks exact content type and byte length before creating a DRAFT post.
- Images: JPEG/PNG/WebP up to 10 MiB. Videos: MP4/WebM up to 100 MiB. One media file per post. External HTTPS media URLs are rejected by the legacy draft endpoint.
- Only Admin-approved PUBLISHED posts appear in public feed/storefront queries. Pending drafts remain private to their creator and moderation staff.
- Storage config reuses `AWS_REGION`, `AWS_S3_BUCKET`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, optional `AWS_SESSION_TOKEN`, and `MEDIA_PUBLIC_BASE_URL`. S3 CORS must allow the exact storefront origin and PUT/Content-Type.
- **Not yet implemented:** malware scanning, media decoding/re-encoding, EXIF removal, codec/duration inspection, video transcoding, content classification, orphan cleanup, quotas/rate limits and a private-origin/CloudFront signed delivery design. File extension/MIME/size and HEAD verification are not a malware or content-safety scan. Configure storage so quarantine objects cannot be browsed publicly; production release requires security review.


## Creator blocking persistence update
- Creator storefront now loads the signed-in viewer's persisted block status from the API and displays Block/Unblock correctly after reload.
- The unblock proxy and API now both use PATCH consistently; a dedicated authenticated block-status endpoint reports the current state.
- Signed-in viewers who have blocked a creator receive a not-found response for that creator storefront; public feed filtering remains in place.
- Anonymous visitors can still view public creator profiles. Block state is private to the viewer.


## Blocked creator management
- `GET /api/social/me/blocks` returns the signed-in viewer's blocked creators.
- The `/social/blocked-creators` page lets the viewer review and unblock creators without reopening their storefront.
- The page is linked from the Social Studio feed. This is a viewer-level content preference, not a platform-wide account ban.


## Backend engagement logic (added 2026-11-28)
- Follow/unfollow uses a unique follower/creator pair; self-follow is rejected. A follow notification is created only for a newly-created relationship.
- Like/unlike uses a unique user/post pair; only published posts from active creators can be liked.
- Comments are created as PENDING_REVIEW. Only PUBLISHED comments are returned publicly; Admin/authorized moderation staff can approve, hide or remove pending comments, with an audit record.
- Save/unsave uses a unique user/post pair. Saved-post retrieval filters out posts that are no longer public.
- Creator stats expose follower count, published post count, aggregate likes and the signed-in viewer's follow state.
- In-app notifications are private to the recipient; marking read is scoped to the authenticated recipient.
- Public creator stats and comments do not expose private account/session data.

### Engagement API routes
- POST /creators/:handle/follow
- PATCH /creators/:handle/unfollow
- GET /creators/:handle/stats
- POST /social/posts/:id/like
- GET /social/posts/:id/comments
- POST /social/posts/:id/comments
- POST /social/posts/:id/save
- GET /social/saved
- GET /social/notifications
- PATCH /social/notifications/:id/read
- GET /admin/social/comments
- PATCH /admin/social/comments/:id/review

### Remaining backend hardening
- Add automated unit/integration tests for concurrency, permissions, moderation transitions, notification privacy and cursor pagination.
- Add per-user/per-IP abuse rate limits and anti-spam controls for follows, likes, reports and comments.
- Add follow-feed ranking and pagination cursor; current feed is latest-first with a bounded page size.
- Add moderation appeals, evidence retention policy, escalation queue and staff workflow.
- Complete secure media quarantine scanning and promotion to private approved delivery storage before production.

## Feed pagination, following feed and abuse throttling (2026-11-28)
- Public feed now returns items and nextCursor and supports limit (1-50) plus post-ID cursor pagination.
- GET /social/feed/following returns only approved posts from followed creators, also cursor-paginated.
- Block relationships are mutual for feed visibility: a viewer's blocked creators and creators who blocked the viewer are excluded.
- Database-backed fixed-minute action buckets throttle authenticated follows (20/min), likes (60/min), comments (8/min) and reports (5/min). Counters increment atomically in PostgreSQL; exceeded requests receive HTTP 429.
- Added SocialRateLimitBucket model and additive migration 20261128140000_social_rate_limits.

### Feed API
- GET /social/posts?limit=20&cursor=postId
- GET /social/feed/following?limit=20&cursor=postId

### Known hardening still required
- Add automated unit/integration tests for rate-limit concurrency, authorization, moderation transitions, notification privacy and pagination.
- Add scheduled retention cleanup for old SocialRateLimitBucket rows.
- Rate limits are per authenticated user, not per IP/device; edge/WAF rate limiting is still required for anonymous traffic and distributed abuse.
- Feed currently uses newest-first chronological order, not recommendation ranking.
- Media remains in quarantine storage without malware scanning, decode/re-encode, EXIF stripping, video transcoding or approved-object promotion. Do not expose quarantine objects publicly.
- Add moderation appeals, evidence retention, escalation queues and operational staffing before launch.
## Publication safety gate (2026-11-28)
- Admin approval now fails closed when a post media URL still points to the `social/quarantine/` prefix. A post cannot be published from the quarantine area.
- This is a deliberate safety gate, not a complete media pipeline: the post remains pending until a future scanner/sanitizer/promotion workflow stores it in approved private media storage and updates its delivery URL.
- Feed viewer session parsing uses the same Bearer token format as the authenticated Social Studio endpoints.
- Public creator profile visibility also respects blocks in both directions for signed-in viewers.
## Creator analytics API (2026-11-28)
- GET /creators/me/analytics requires an active customer/seller session and an existing creator profile.
- Returns current follower count, new followers in the last 30 days, published/pending/rejected post counts, published-post likes and approved comments in the last 30 days, and the 10 most recent published posts with their current like/comment totals.
- Response explicitly states that reach and impressions are unavailable because view tracking has not been implemented. Do not present engagement counts as reach or impressions.
- This is an initial analytics summary, not a full time-series dashboard; historical daily snapshots and unique-view tracking remain future work.

## S3 presigned upload signature correction (2026-11-28)

- Corrected SigV4 canonical-request newline construction for both presigned PUT and server-side HEAD verification. Canonical header blocks no longer contain an extra trailing newline before the canonical-request separator.
- The PUT signature now includes the exact `Content-Type` header (`content-type;host`) so the browser must upload with the same declared media type used when requesting the URL.
- Removed the unused `publicUrl` field from the upload-preparation response; the Creator UI uploads to `uploadUrl` and does not consume this field.
- This fixes request-signing correctness and reduces header tampering, but it does **not** validate file magic bytes, decode media, scan malware, strip EXIF, inspect video codecs/duration, or make quarantine storage private. Keep quarantine objects inaccessible from public bucket/CDN policies and do not treat MIME metadata as content verification.
- Validation still required against a real private S3 bucket (PUT + HEAD, with and without temporary session credentials), plus automated tests. No AWS credentials or live bucket are available in this repository review, so live S3 verification is not claimed.


## Creator Commerce integration — 2026-11-29 (feature branch; pending CI/review)

- Added a relational `SocialPostProduct` join model so a creator post can reference up to five real ANAN products. Product IDs are validated against currently approved products, approved sellers and active categories when the uploaded media is completed.
- Creator Studio now searches the public approved catalogue and lets creators tag products when saving a media draft. The tag relationship is committed in the same database transaction as the draft post.
- Product details now expose only published creator posts linked to that exact product. A new “See this product in action” section links back to each creator storefront.
- Shop landing catalogue now features organic creator posts that have tagged products; each tag links to the canonical product details route. Social feed and creator storefront posts also link back to tagged product pages.
- Product tagging is descriptive/discovery metadata only: it does not claim a paid placement, affiliate attribution, seller commission or endorsement verification. Creator posts remain subject to the existing moderation gate; quarantined media cannot be published.
- Migration: `20261129120000_social_product_tagging`. It has not been applied to any live database. CI replay and schema-diff validation are required before merge.
- Remaining work: product-tag edit/unlink after draft creation, creator-owned product eligibility rules, media scanning/sanitization/promotion/private delivery, view/impression analytics, moderation appeals/operations, and end-to-end tests across creator → Shop → Product Details.


### Social Studio UI completion increment — 2026-11-29

- Public feed now renders persisted like/save state and counts, approved comments, comment submission (pending moderation), reporting, creator links and product tags.
- Creator storefront now displays live follower/post/like counts and a follow/unfollow control.
- Creator Studio now displays the available 30-day engagement summary from the analytics API. It explicitly does not label likes/comments as reach or impressions.
- Added saved-post and notifications pages; notification read state is updated through the authenticated server proxy.
- Expanded the Next.js catch-all proxy for analytics, engagement, saved posts, notifications and Admin comment moderation. The proxy uses the existing HttpOnly session cookie and does not expose session tokens to browser code.
- This UI/API integration still requires full browser E2E and a real configured storage environment; the branch must not be treated as production-ready based on compile/migration CI alone.


### Upload content-signature check — 2026-11-29

- Creator upload completion now verifies the first 16 bytes using a signed S3 byte-range GET after the existing signed HEAD metadata check.
- JPEG, PNG, WebP, MP4 and WebM magic-byte signatures must match the declared media type. Unit tests cover valid, mismatched, truncated and unsupported signatures.
- This blocks common extension/MIME spoofing but is **not** image decoding/re-encoding, EXIF stripping, malware scanning, video codec/duration validation, content moderation or safe transcoding. The quarantine prefix must remain private and the media promotion/delivery pipeline remains a launch blocker.
- Live S3 range GET behavior has not yet been tested against a configured bucket.


### Feed and moderation UX follow-up — 2026-11-29

- Social feed now has Discover and Following tabs, cursor-based “Load more” behavior, and consistent like/save/comment counts and viewer state in both feeds.
- Shop has a dedicated backend query for product-tagged creator highlights, so newer untagged posts cannot hide older eligible creator discoveries.
- Admin Social moderation now includes pending comment approval/hide/remove alongside post review and report disposition. The UI explains why posts still in quarantine cannot be approved.
- Creator product search now queries the approved catalogue as the creator types rather than searching only the first local page.


## Private media safety worker (2026-11-29)
- Added an isolated Python worker at `services/social-media-worker`, available through the optional Compose `media` profile.
- Admin moderation can request processing for a PENDING_REVIEW post through `POST /api/v1/admin/social/posts/:id/process-media`. The API authenticates the admin, calls the worker with a server-only shared token, validates the processing receipt, then atomically replaces the quarantine media URL while leaving the post pending moderation.
- The worker downloads only creator quarantine keys from the configured private S3 bucket, checks actual bytes, runs ClamAV, fully decodes/re-encodes images (normalizing orientation and discarding EXIF), and validates/transcodes video with ffprobe/FFmpeg (maximum 120 seconds) to H.264/AAC MP4.
- Processed objects are written under `social/approved/` without public ACLs. The worker verifies the output object metadata before returning a SHA-256 receipt. Successful processing is separately written to the admin audit log; it never auto-publishes a post.
- Moderation queue previews for quarantine media now use worker-issued 60-second S3 presigned URLs. Do not expose quarantine keys through a public CDN route.
- Worker uses boto3's AWS default credential chain; use task roles/IRSA in production. Configure `AWS_REGION`, `AWS_S3_BUCKET`, `SOCIAL_MEDIA_WORKER_TOKEN`, `SOCIAL_MEDIA_WORKER_URL`, and `MEDIA_PUBLIC_BASE_URL`. Keep S3 Block Public Access enabled and configure CloudFront OAC (or equivalent private origin access) to serve only approved objects.
- Start the optional worker with `docker compose --profile media up --build`. Without valid AWS configuration and a ClamAV signature database the worker must remain unavailable; processing and publication stay blocked.
- Current worker limitations: no scheduled signature refresh after container startup, no asynchronous queue/retry/dead-letter workflow, no explicit source-object deletion/retention job, and no live AWS/CloudFront verification. Human moderation, copyright review, appeals, age assurance and abuse escalation remain separate requirements.

## Reels, Explore ranking and Instagram-style UI (2026-11-29, uncommitted)

- PostgreSQL was provisioned from scratch for local verification (user-space cluster on port 5433, database `anan_dev`) and the full append-only migration chain was replayed from an empty database; `prisma migrate diff --exit-code` reported no drift. This proves the migrations apply cleanly, not that any production database has been migrated.
- New migration `20261129170000_social_reels_metrics` adds `SocialPost.viewCount` and `SocialPost.shareCount` (non-negative CHECK constraints) plus `(status, viewCount, createdAt)` for the trending window.
- `GET /api/v1/social/reels` — published VIDEO posts only, cursor paged (`limit` 1-20, `cursor` post id), same block filtering as the feed.
- `GET /api/v1/social/explore` — ranks the most recent 120 published posts from the last 30 days in application code: `likes*3 + approvedComments*2 + shares*2 + floor(views/25) + saves`. No paid placement; the window and weights are documented in the response.
- `GET /api/v1/social/posts/:id` — public post detail with up to 100 approved comments and creator bio; still excludes quarantined/private media fields.
- `POST /api/v1/social/posts/:id/view` and `/share` — atomic counter increments. Views count plays, **not** unique reach: no viewer identity is stored. Authenticated calls are rate limited (240 views/hour, 30 shares/hour); anonymous plays are allowed because the endpoint reveals nothing private.
- Feed, following, shop-highlight, profile and detail selects now include counters so the web app can show plays/shares without extra requests. Creator analytics gains `content.totalViews` and `content.totalShares`, still explicitly not "reach" or "impressions".
- Web: `/social` is an Instagram-style home (story/creator rail, For you / Following tabs, double-tap like, save/share, comment sheet, infinite scroll, desktop right rail), `/social/reels` is a vertical snap player with autoplay on visibility, play/pause, mute, keyboard navigation, per-play view counting and an action rail, `/social/explore` is a ranked grid, `/social/p/[id]` is a checkout of the post with creator/product context and reporting, and `/social/creators/[handle]` is a profile with stats, reels strip and post grid. Mobile uses a bottom tab bar; every surface is responsive down to 360px.
- The Next.js catch-all proxy was extended for reels, explore, detail, view, share, block-status and follow/unfollow so session tokens never reach browser code.

### Limits of this increment
- Trending ranking is computed per request over a bounded candidate window; it is not a precomputed, personalized recommendation model.
- View counts are per play and can be inflated by reloads; unique-view deduplication needs a privacy-reviewed design.
- Reels use whatever media URL the moderation pipeline approved; S3/CloudFront are still unconfigured in this environment, so demo media uses external sample URLs.
- Verified locally: API typecheck, Jest (8 suites / 38 tests), web typecheck, 45 API end-to-end checks against the local PostgreSQL instance, and HTTP 200 for the new routes. No browser interaction or visual review was performed, and no production deployment or migration is claimed.

## Shoppable composer, mandatory product tags and the device shell (2026-12-08)

This increment makes Social shoppable by default and gives it one navigation
shell for phone, tablet and laptop. The full specification lives in
[`docs/social/ui-ux-guideline.md`](social/ui-ux-guideline.md).

### Product tagging is required
- A post or reel must carry at least one approved ANAN product. The rule is
  enforced in three places so no client can bypass it:
  1. `POST /api/v1/creators/me/posts/compose` rejects an empty `productIds`
     with `Tag at least one ANAN product so shoppers can buy this look.`
  2. `POST /api/v1/creators/me/posts/:id/submit` rejects drafts whose
     `SocialPostProduct` count is zero (this also covers the video
     upload/complete path, which creates a draft without products).
  3. The web composer keeps **Share** disabled until a product is selected.
- Products are validated against the live catalogue: `status = APPROVED`,
  seller `APPROVED`, category active, at most five per post. Stories accept one
  optional `productId`; product tags stay optional for stories by design.
- Tagged products already rendered on feed cards (`ProductChips`) and reels;
  tapping one records `SocialProductClick` and opens `/products/<slug>`.
  Order-level attribution is recorded since batch-6 slice 2 (see below);
  creator earnings remain unimplemented.

### New composer — `/social/create`
- Three explicit steps: media → details → share. Post (up to 10 photos or one
  video), Reel (one vertical video) and Story (24-hour photo/video).
- Drag & drop on desktop, camera capture on phones, browser-side image resize
  to 1600px, alt text per photo, audience/language/location, caption counter.
- `ProductTagger` searches `/api/social/products` (proxied to
  `GET /catalog/products`) with a debounced query, shows thumbnail, store and
  price, caps at five and previews the "Buy this look" card.
- Publishing creates the post through `compose` and immediately calls
  `submit`, then reports the moderation status. Stories publish directly.
- Signed-out visitors and users without a creator profile get a clear gate
  instead of a failing form.

### Responsive shell — one component, three layouts
- `SocialShell` now renders a phone top bar + five-tab bottom bar
  (Home, Explore, Create, Reels, Profile), a fixed icon rail from 768px and a
  labelled fixed sidebar from 1024px (Home, Explore, Reels, Create, Search,
  Notifications, Saved, Creator Studio, Shop, Appearance, Account).
- Feed content is offset by the rail width; the right rail (account, trending
  creators, shop picks) returns at `lg`. The feed's sticky tab strip now pins
  to the viewport top on tablet/desktop where the header is gone.
- Creator Studio's inline composer marks product tags required and disables
  saving a draft without one, matching the API rule.

### Verification
- Web `tsc --noEmit`, ESLint, `next build` and the production-build Playwright
  suite (`social.spec.ts`) are re-run for this increment; the shell tests were
  rewritten for the rail/phone-tab layouts and a desktop sidebar test plus a
  composer gate test were added.
- Not built: in-browser camera recording, filters, video trimming/timeline,
  scheduling, DMs and Close Friends. No production deployment is claimed.

## Creator Studio removed — every account is a creator (2026-12-08)

There is no separate Creator Studio and no "become a creator" step.

- **Provisioning:** `creator-profile.ts` mints a creator identity the first
  time an account needs one. Handles are derived from the account name, e-mail
  local part or phone suffix (`nusrat_jahan`, `anan_0105`, …), slugified to
  `[a-z0-9_]`, 3–24 characters and made unique with `_2`, `_3` suffixes.
  Provisioning is idempotent and race-safe (unique violation → re-read, then
  next candidate).
- **Sign-up and demo login** call the same helper for CUSTOMER and SELLER
  accounts; a provisioning failure logs a warning and never blocks sign-in,
  because the first social write (`creatorContext`) or `GET /creators/me/profile`
  retries it.
- **`GET /creators/me/profile`** provisions on read, so opening `/social/me`
  is enough to claim an identity. `creatorContext` no longer throws
  "Create your Creator Profile before publishing".
- **Web:** `/social/creator` (the old 492-line studio) is deleted and replaced
  by a redirect to `/social/me`. `/social/me` is now the owner's profile with a
  cover/avatar header, inline editor (handle, display name, bio, avatar, cover),
  posts/drafts/archive grid with submit and delete, 30-day analytics, shop
  clicks, story archive, saved/blocked/activity shortcuts and a Create CTA.
- **Navigation:** the rail's "Creator Studio" entry is gone; "Profile" points to
  `/social/me`, matching the phone tab bar. Feed story tray links to the same
  page. Reels/empty states link to `/social/create` instead of the studio.
- **API additions:** `creator-profile.ts` + `creator-profile.spec.ts` (5 unit
  tests for handle derivation, fallbacks, length constraints and candidates).
  No new route was needed.
- **Kept out of scope:** collections and collaboration management lost their UI
  with the studio. The APIs (`/social/collections`, `/social/collaborations`)
  still exist; they are candidates for the profile page in a later pass.

## Caption assistant wired to the Social Intelligence service (2026-12-13)

Until now `services/social-ai` was a standalone FastAPI service with no caller:
the NestJS API never contacted it, so "AI integration" was a repository folder,
not a feature. One endpoint is now wired end to end.

- **Route:** `POST /api/v1/creators/me/assistant/caption`, signed-in
  CUSTOMER/SELLER only. Body: `topic` (3–120 characters), optional `tone`
  (`friendly` | `short`), `language` (`en` | `bn`), up to three `categories`.
- **Config:** `SOCIAL_AI_URL` (for example `http://social-ai:8090`) and optional
  `SOCIAL_AI_TOKEN`, which is sent as `Bearer`. Both are passed through in
  `docker-compose.prod.yml`.
- **Advisory only.** The response is `{ language, captions, hashtags, advisory }`.
  Nothing is saved, no draft is created, no moderation state changes, and the
  reply says so. A caption from this route is text the creator still edits.
- **Fails soft and closed:** unconfigured deployment → `503` "not configured";
  unreachable, slow (4 s budget) or malformed service → `503` "did not answer".
  A bad upstream can never produce a half-useful caption.
- **Abuse control:** the existing PostgreSQL minute buckets cap it at 10 calls
  per user per minute (`ASSISTANT_CAPTION`), answering `429` after that.
- **Verified live in this environment:** uvicorn on `:8090` plus the built API
  on `:4000`. Real Bangla suggestions returned; unauth `401`; unconfigured
  deployment `503`; `429` once the minute budget was used; `400` for a short
  topic. `services/social-ai` unit tests 11/11, API Jest for the module 21/21.
- **Fixed in the same change:** the `short` tone appended `.` after a Bangla
  `।`, producing `।.`. It now yields one clean sentence, with a test.
- **Composer button (web):** `/social/create` now has a "Suggest caption"
  panel that calls `POST /api/v1/creators/me/assistant/caption` through the
  same-origin proxy, shows up to the returned captions and hashtags, and
  applies one with a click. Topic, tone and the page language are sent; the
  response stays advisory and nothing is posted automatically.
- **Moderation score wired (advisory, human in control):** `POST /api/v1/admin/social/posts/:id/moderation-score`
  calls `services/social-ai /v1/moderation/score` and returns `{ risk, labels,
  recommendedAction, humanReviewRequired, note, advisory }`. The route requires
  an ADMIN or Staff with `SOCIAL_MODERATION`; it never changes the post status
  or media, and writes an `AdminAuditLog` entry (`SOCIAL_MODERATION_SCORE`).
  Unconfigured deployment → `503` "not configured"; unreachable/slow/malformed
  service → `503` "did not answer". The admin Social moderation page shows an
  advisory risk badge and label list per pending post; the final approve/reject
  decision stays with the human moderator.
- **Still not built:** the remaining `/v1/*` endpoints of the service (feed
  ranking, analytics, relevance, attribution, media plan) still have no caller.
  Creator earnings remain unimplemented (attribution recording: see below).

## Social sale attribution, commission OFF (2026-12-28, batch-6 slice 2, KI-042)

- A tagged-product click (`POST /social/posts/:id/products/:productId/click`)
  now also mints a single-use attribution token (`sat_…`, only its SHA-256
  hash stored in `SocialAttributionToken`, TTL `SOCIAL_ATTRIBUTION_TOKEN_TTL_DAYS`,
  default 7). The web app keeps the latest token in localStorage
  (`anan:social-attribution`, last click wins) and sends it as the optional
  `attributionToken` checkout field; it is cleared after a placed order.
- Inside the order transaction the token is validated server-side: exists,
  not expired/revoked/consumed, post still `PUBLISHED`, product still tagged,
  the order contains that product, and the buyer is not the creator. Only
  then is one `SocialSaleAttribution` row written (creator, post, product,
  order, paisa snapshots; attributed amount = net tagged-line total after
  promo discount, delivery/loyalty not allocated). The token is consumed
  atomically and `orderId`/`tokenId` are unique, so a duplicate checkout
  cannot double-record. An absent/invalid/mismatched token records nothing
  and never blocks the purchase.
- Creator commission is **not decided by the owner** and is OFF by default:
  `SOCIAL_CREATOR_COMMISSION_ENABLED` (default `false`) and
  `SOCIAL_CREATOR_COMMISSION_RATE_BPS` (default `0`, valid 1–5000 when
  enabled; malformed values resolve to off). When enabled, the computed
  amount is recorded only, with status `RECORDED_NOT_PAYABLE` — no wallet
  credit, payout or money movement exists, and no surface may claim
  creators earn money yet (`social.commerce` capability stays PARTIAL).
- Admin visibility: `GET /admin/social/attributions` (SOCIAL_MODERATION)
  and the Attributions tab on `/admin/social`, read-only.
- Migration `20270116000000_social_sale_attribution` (two new tables,
  append-only; SQL verified byte-equal to the Prisma schema diff, replay
  on a real database not yet run). Owner decisions still needed before any
  creator earning is promised: commission rate and eligibility rules
  (returns/cancellations, self-purchase already excluded, attribution
  window), and the payout route.

## Trust & Safety ops code (2026-12-28, batch-7 slice 3, local only)

- **Queue triage:** post/comment/user report queues and the appeals queue
  accept `status` (and `reason` for reports) filters, are sorted by a
  deterministic priority (reason severity, waiting time, open reports on the
  same target — `social-moderation-queue.ts`), and each row carries
  `queue: { ageHours, priorityLevel, priorityScore, slaTargetHours,
  slaBreached, openReportsForTarget }`. Internal first-review targets are
  4h (violence/sexual content), 12h (hate/harassment) and 48h (everything
  else); they are staffing goals, never a response-time promise to
  reporters. `GET /admin/social/overview` adds `queueHealth`
  (reports past target, oldest open report age) and `moderationAssistant`
  (`MANUAL` when `SOCIAL_AI_URL` is unset — reports wait for a human and
  nothing is auto-hidden/approved; `ADVISORY` when configured, scores only).
  The admin page no longer fires a doomed score request per post when the
  assistant is unconfigured.
- **Reason required:** dismiss, hide post/comment, warn, suspend, post
  reject, comment hide/remove and appeal reject all require a non-empty
  moderation reason, enforced in the service inside the session-guarded
  transaction (approve/reinstate stay optional). The admin UI disables
  those actions until a reason is written and now has the reason field on
  every tab.
- **Audit trail:** every moderation decision writes both a
  `SocialModerationAction` and an `AdminAuditLog` row in the same
  transaction (previously some paths wrote only one of the two). Action
  names are explicit (`REPORT_HIDE_POST`, `COMMENT_REPORT_DISMISS`,
  `USER_REPORT_WARN`, `APPEAL_REJECT`, …).
- **Notifications:** the reporter is told the outcome (dismiss vs action
  taken, without naming the enforcement), and the creator/author/reported
  user is told about a hide, warning, suspension, rejection or appeal
  outcome with the reason, as an in-app `MODERATION` notification written
  in the decision transaction. No email/SMS is sent by this flow; a
  suspended account cannot sign in to read its notice.
- **Suspend safety:** social moderation can only suspend CUSTOMER/SELLER
  accounts (ADMIN/STAFF targets are refused), and suspension now revokes
  the account's sessions behind the per-session locks.
- **Appeals:** intake only accepts the owner's own adverse decisions
  (REJECTED/HIDDEN post, HIDDEN/REMOVED comment, own account id), requires
  a non-empty explanation, is rate-limited (5/min) and serialises the
  one-open-appeal check under a per-target advisory lock. Appeal approval
  only restores adverse state. Hidden/rejected posts are now visible to
  their creator in `/social/me` Drafts with the moderation reason and an
  appeal form (previously hidden posts vanished from the profile).
- **Still operational, not code:** age assurance (18+ stays disabled),
  evidence-retention policy, escalation/staffing rota and SLA ownership,
  suspended-account appeal channel (a suspended user cannot sign in to
  appeal), and any external AI moderation provider (`SOCIAL_AI_URL` /
  `SOCIAL_AI_TOKEN` unset = manual queue). No schema change in this slice.
