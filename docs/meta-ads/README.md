# ANAN Meta Ads Center

One advertising module, three identities. Money never mixes: a campaign always
pushes with the token of the account that owns it, so Meta charges that
account.

| Identity | Who manages it | Token source | Billing |
| --- | --- | --- | --- |
| Seller Ads | Seller, in Seller Centre → Meta Ads Center | Seller pastes their own Meta token, or Facebook Login | Seller's own ad account |
| ANAN Company Ads | Admin, in Admin console → Meta Ads Center | Admin pastes the token, or server env `META_COMPANY_*` | ANAN's company ad account |
| Admin management | Admin review queue | — | Approval, pause, monitoring |

## How a campaign flows

1. Seller creates a campaign for one of their approved products (or a general
   store campaign). The local row is `DRAFT` + `PENDING` approval.
2. Anan pushes campaign → ad set → creative → ad to Meta with the seller's
   token. Everything is created **PAUSED** at Meta, so nothing spends money.
3. Admin approves or rejects in the review queue (`/admin/meta-ads`).
4. The seller activates an approved campaign. Only then does Meta start
   spending, from the seller's own ad account.
5. Insights (impressions, clicks, spend, purchases) sync on demand into
   `MetaAdInsightSnapshot` for the admin monitoring table.

Company campaigns skip the approval step (the admin created them) but still
start paused and need an explicit Activate.

## Connecting Meta

Two paths, both store the token AES-256-GCM encrypted
(`META_CREDENTIAL_SECRET`, falling back to `OTP_HASH_SECRET`) and never return
it:

- **Facebook Login (OAuth)** — needs a Meta Developer App with the Marketing
  API product. Set `META_APP_ID`, `META_APP_SECRET` and
  `META_OAUTH_REDIRECT_URI` (`https://your-domain/api/v1/meta-ads/oauth/callback`).
  The app needs `ads_management`, `ads_read`, `pages_show_list`,
  `pages_read_engagement`, `business_management`, `catalog_management`.
  Until Meta completes App Review, only app-role users can log in.
- **Pasted token** — in Meta Business Suite / Graph Explorer, create a system
  user or user token with `ads_management` + `ads_read` on the ad account and
  paste it in the seller panel. The "Find my accounts & Pages" button reads
  `/me/adaccounts` and `/me/accounts` with that token.

A Facebook Page is required for the ad creative (`object_story_spec.page_id`).
The panel lists the token's Pages; pick the store/product Page.

## Server environment variables

See `.env.production.example` under "Meta Ads Center". All optional: empty
values keep Meta off and the public status endpoint reports it honestly.

- `META_PIXEL_ID` / `NEXT_PUBLIC_META_PIXEL_ID` — browser pixel dataset.
- `META_COMPANY_ACCESS_TOKEN`, `META_COMPANY_AD_ACCOUNT_ID`,
  `META_COMPANY_PAGE_ID`, `META_COMPANY_PAGE_ACCESS_TOKEN`,
  `META_COMPANY_CATALOG_ID` — ANAN company's own identity (env fallback; the
  admin panel can also save tokens, which then live in the encrypted DB blob).
- `META_TEST_EVENT_CODE` — shows events in Events Manager → Test Events.
- `META_CONVERSIONS_WORKER=false` — turns off the background sender.

## Conversions API (server events)

When a seller order is delivered, `DeliveryService.recordDeliveredEffects`
queues a `Purchase` row in `MetaConversionEvent` inside the same transaction
(best-effort: a Meta failure never rolls back delivery or money). The worker
polls every minute, sends the event to the pixel dataset with hashed
`user_data` (email/phone SHA-256, BD phone normalised to `880…`) and a stable
`event_id` (`purchase-<sellerOrderId>`), so the browser pixel and the server
deduplicate instead of double-counting. Retries back off exponentially, max 8
attempts, then the row stays `FAILED` for admin inspection.

## Catalog sync

Each account can carry a Commerce Catalog ID. "Sync catalog" (seller panel or
admin panel) upserts approved products into that catalog with retailer id =
product code, price in BDT, stock availability, image and product URL. Every
run writes a `MetaCatalogSyncLog` row.

## Data model

Migration `20261212140000_meta_ads`:

- `MetaAdAccount` — SELLER or COMPANY identity, encrypted token blob,
  discovered Pages, connection status.
- `MetaAdCampaign` — local source of truth: budget (paisa), creative fields,
  approval status, Meta ids, status.
- `MetaAdInsightSnapshot` — cached Insights per 30-day period.
- `MetaConversionEvent` — queued/sent/failed server events.
- `MetaOAuthState` — hashed, single-use, 10-minute login state.
- `MetaCatalogSyncLog` — catalog sync audit.

## Privacy and safety

- Tokens are never returned by the API, logged, or put in a URL the browser
  sees (the OAuth callback redirects with only `?meta=connected`).
- A seller can only advertise their own approved products and can only touch
  their own campaigns. Admin review is required before a seller campaign
  activates.
- The public commerce-policy endpoint reports only booleans
  (`pixelConfigured`, `oauthConfigured`, `companyAccountConfigured`,
  `activeCampaignCount`). No token, pixel id or account id is exposed.

## What still needs real Meta credentials

No live Meta call was made while building this module: there is no developer
app, token or ad account in this environment. Set the env values above (and
complete Meta App Review for public login) and the same code paths run live.
Until then, campaigns save locally as drafts with the Meta error recorded, and
the panel says so plainly.
