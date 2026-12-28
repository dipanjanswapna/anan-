# Cloudflare integration — audit and implementation plan

Date: 2026-12-18. Scope: audit only; no runtime code was changed in this step.
Status: plan ready; implementation is blocked on domain/DNS ownership, a valid
Cloudflare API credential with Zone + R2 + Turnstile scopes, and enabling R2 in
the Cloudflare account.

## 1. Target architecture

```text
User / Browser / Payment & courier webhooks
              |
        Cloudflare edge
 DNS · TLS · CDN · WAF · Rate limits · Turnstile · Web Analytics
              |
   +----------+-----------+--------------------+
   |                      |                    |
Vercel (web)        Render (API + workers)   Cloudflare R2
Next.js storefront  NestJS API               Public media bucket
+ same-origin proxy Postgres via Supabase     Private files bucket
```

- Supabase PostgreSQL stays the source of truth (live, 98/98 migrations).
- Vercel runs the Next.js storefront and same-origin `/api/*` proxies.
- Render runs the NestJS API and background workers.
- Cloudflare sits in front for DNS/TLS/CDN/WAF/rate limiting/Turnstile and
  beside the API for object storage (R2) and media delivery.
- Workers, Queues, KV, Zero Trust, Images and Stream are deliberately deferred
  (see section 9).

## 2. Current repository state (audit evidence)

| Area | Current state | Gap for Cloudflare-first production |
|---|---|---|
| DNS / domain | No custom domain in repo; public URLs are `https://anan-web.vercel.app` and `https://anan-api.onrender.com` | Own domain + Cloudflare zone required; DNS records and env URLs must move together |
| TLS / proxy | Vercel/Render certificates on their default hosts | Cloudflare proxied records + SSL/TLS **Full (strict)** after custom domains verify |
| CDN / cache | Next.js sends CSP/HSTS/nosniff/frame/referrer headers; hashed `/_next/static` assets | No Cloudflare cache rules; must cache only immutable assets and bypass HTML/API/account/admin/checkout/payment/social |
| WAF / DDoS / rate limit | API has in-memory general limit + PostgreSQL auth limits; health probes bypass limiter | No Cloudflare managed ruleset, custom WAF rule, bot protection or edge rate limit |
| Turnstile | No frontend widget, no backend siteverify service, no env keys; CSP has no Cloudflare challenge origins | Widget + server-side verification + CSP update + tests required |
| Cloudflare account | Account `Rodiprangon@gmail.com's Account` exists (`0f11c6cb74e2aaace38effc92b909735`); Turnstile list works (0 widgets) | Zone API returned `403 9109 Invalid access token`; R2 returned `10042 Please enable R2 through the Cloudflare Dashboard` |
| R2 — social media | `SocialMediaStorageService` supports `S3_ENDPOINT_URL`, region `auto`, path-style bucket paths for upload/complete | Worker has no `endpoint_url`; API preview validator only accepts `.amazonaws.com`, so R2 presigned preview fails |
| R2 — product images | `ProductImagesService` hardcodes `https://<bucket>.s3.<region>.amazonaws.com` in signed upload, HEAD verify and fallback public URL; ignores `S3_ENDPOINT_URL` | Signed product uploads break on R2; admin product creator/editor always calls `/images/direct/stream` which writes to local disk, so admin uploads break when R2 is configured |
| R2 — seller store media | `SellerStoreService.uploadMedia` refuses upload unless local media mode is active | Seller logo/banner upload unusable with R2; must use signed upload or server-side R2 put |
| R2 — CMS media | `CmsMediaStorageService` writes only under `MEDIA_LOCAL_DIR`; public route streams bytes from local disk | On Render (no persistent disk) CMS images/videos/PDFs are lost on deploy/restart |
| R2 — chat attachments | `ChatService` writes only under `MEDIA_LOCAL_DIR` and streams through the API | Lost on Render restart; private files need R2 private bucket + guarded download |
| R2 — orphan sweep | `MediaSweepService` supports `S3_ENDPOINT_URL`, region `auto`, path-style list/delete | Needs R2 token with ListBucket/DeleteObject; must run dry-run first; missing CMS/chat bucket if split |
| Storage layout | Single bucket via `AWS_S3_BUCKET`; keys: `products/`, `stores/`, `social/quarantine/`, `social/approved/`, `cms/`, `chat/` | A public R2 custom domain exposes the whole bucket. Split public and private buckets (or add a Worker) before exposing media publicly |
| Deployment env | Render has `DATABASE_URL`, `DIRECT_URL`, Sentry, email, origin URLs; no R2/S3 credentials, no worker URL/token | R2 and worker env vars must be added on Render (and worker host), then deploy |

Existing S3-compatible code already covers most R2 mechanics in the social
module, media sweep and worker. The main work is to make every upload path use
one shared R2-aware storage layer and to separate public from private buckets.

## 3. R2 layout and environment design

Recommended buckets:

| Bucket | Access | Contents |
|---|---|---|
| `anan-public-media` | Public through `media.<domain>` custom domain only | Product images (`products/`), approved social media (`social/approved/`), public CMS media (`cms/public/`), store logos/banners (`stores/`) |
| `anan-private-files` | Private; no public custom domain; short-lived signed URLs or authenticated API stream only | Quarantine social uploads (`social/quarantine/`), chat attachments (`chat/`), private CMS documents (`cms/private/`), future seller/digital private files |
| `anan-backup-exports` | Private; separate least-privilege token | Backup/export copies (not written by the API today) |

Rules:

- Public bucket keys are server-generated UUIDs and immutable; set
  `Cache-Control: public, max-age=31536000, immutable` on put.
- Private bucket objects are never exposed through a public R2 domain or CDN.
- `MEDIA_PUBLIC_BASE_URL=https://media.<domain>` must point at the public
  bucket's R2 custom domain.
- R2 credentials: one API token per purpose (API runtime read/write on the
  buckets/prefixes it needs; sweep token with List/Delete; worker token for
  private quarantine/approved objects). Never commit them.
- Use `AWS_REGION=auto`, `S3_ENDPOINT_URL=https://<ACCOUNT_ID>.r2.cloudflarestorage.com`,
  path-style addressing (`https://<endpoint>/<bucket>/<key>`), SigV4.

Proposed env additions (names to confirm during implementation):

```text
S3_ENDPOINT_URL=https://<ACCOUNT_ID>.r2.cloudflarestorage.com
AWS_REGION=auto
AWS_ACCESS_KEY_ID=<api scoped token>
AWS_SECRET_ACCESS_KEY=<api scoped secret>
AWS_S3_BUCKET=anan-public-media
PRIVATE_S3_BUCKET=anan-private-files
MEDIA_PUBLIC_BASE_URL=https://media.<domain>
MEDIA_SWEEP_ENABLED=false        # enable only after dry-run review
MEDIA_SWEEP_APPLY=false
SOCIAL_MEDIA_WORKER_URL=https://<worker-host>
SOCIAL_MEDIA_WORKER_TOKEN=<random 32+ byte secret>
```

The worker needs `S3_ENDPOINT_URL`, `AWS_REGION=auto`, bucket names and its
own credentials, plus endpoint-aware boto3 `endpoint_url` and path-style
addressing config.

## 4. Implementation plan — Phase 1: R2 storage (code)

Keep one storage abstraction so every module signs, uploads, verifies, reads
and deletes the same way. Target modules and changes:

1. **Shared storage client (`apps/api/src/modules/media/...` or similar)**
   - central `putObject`, `headObject`, `getObjectRange`, `deleteObject`,
     `listObjects`, `createSignedPutUrl`, `createSignedGetUrl`;
   - supports AWS S3 and R2 (endpoint, region `auto`, path-style), no duplicate
     SigV4 code;
   - chooses public vs private bucket and object key prefix from one mapping.

2. **Product images (`ProductImagesService`, `ProductImageController`, web uploaders)**
   - use `S3_ENDPOINT_URL` + path-style in signed upload and HEAD verify;
   - `publicMediaUrl` must prefer `MEDIA_PUBLIC_BASE_URL` (and never fall back
     to an AWS host when an R2 endpoint is configured);
   - admin product creator/editor must use the same prepare → signed PUT (or
     streamed server-side put) → complete flow as sellers; remove the
     local-only assumption from admin upload;
   - tests for R2 path-style canonical request, `completeUpload` HEAD/range
     verification, admin and seller upload success/failure paths.

3. **Seller store media (`SellerStoreService`)**
   - allow logo/banner upload in R2 mode through the same prepare/complete or
     server-side put flow instead of throwing `Direct store image upload is
     available in local media mode`.

4. **Social media + worker**
   - keep API path-style signing; add R2 endpoint and path-style to the worker;
   - API preview URL validation must accept the configured R2 endpoint host
     (and reject any other host), not only `.amazonaws.com`;
   - test preview and process against an R2-compatible stub (MinIO or signed
     URL unit tests), including a 60-second expiry.

5. **CMS media (`CmsMediaStorageService` + CMS controller)**
   - store public CMS objects in the public bucket and private documents in
     the private bucket; return `MEDIA_PUBLIC_BASE_URL` URLs for public media;
   - keep authenticated admin upload/download and the existing SVG sanitizer,
     signature and size checks;
   - public media route may redirect to the R2 public URL or stream from R2
     with correct headers; ensure private documents never use the public base;
   - tests for upload, replace, delete, public read, private refusal.

6. **Chat attachments (`ChatService`)**
   - store bytes in the private bucket; download only through the existing
     authenticated attachment route (signed R2 GET or API stream);
   - enforce participant/permission checks before any signed URL is issued;
   - tests for allowed participant read and refused non-participant read.

7. **Media sweep (`MediaSweepService`)**
   - list/delete across both public and private buckets;
   - include all media tables and prefixes; keep grace window and dry-run
     defaults;
   - run dry-run against real R2, review orphan keys, then enable apply.

8. **Local development fallback**
   - keep local `.media` driver when no S3/R2 env is configured;
   - never let production start with local-only media storage (extend
     preflight/media-safety checks to fail when `NODE_ENV=production` and no
     R2/S3 config, instead of warning).
   - **Done with a deliberate deviation (2026-12-28, batch-6 slice 3):**
     hard boot refusal by default could crash the current Render service if
     its env legitimately lacks storage vars, so production local-only media
     logs a structured `media_storage_degraded` boot ERROR and
     `/health/ready` reports `degraded: true` (HTTP 200 preserved, it is the
     Render healthCheckPath); boot refusal is owner opt-in via
     `MEDIA_STORAGE_STRICT=true` once storage is configured and verified.
     `scripts/prod-preflight.mjs` hard-fails the same state before deploy.

9. **R2 bucket setup checklist**
   - enable R2 in Cloudflare dashboard;
   - create public + private buckets;
   - create scoped API tokens (runtime, worker, sweep, backup);
   - attach custom domain `media.<domain>` to the public bucket;
   - configure CORS on the public bucket for exact storefront origin(s), `PUT`,
     `GET`, `HEAD`, `Content-Type`, `Range`;
   - set lifecycle/retention if desired (quarantine cleanup, orphan backups);
   - add env vars to Render API and worker host, restart/deploy, then run:
     seller product upload, admin product upload, store logo, CMS upload,
     social image upload + worker process, chat attachment send/download,
     media sweep dry-run.

Acceptance for Phase 1: no production upload writes to local disk; all media
survives a Render deploy; private objects are unreachable without auth; public
images load from `media.<domain>` with immutable cache headers; existing local
tests and new R2 unit tests pass; live smoke against R2 succeeds.

**Phase 1 progress (2026-12-26):** items 1–3 are partly done. `media-url.ts`
exports `s3ObjectLocation` (path-style bucket paths for `S3_ENDPOINT_URL`,
virtual-hosted for AWS); `ProductImagesService` signed upload URL, HEAD
verification and public URLs use it, and `publicMediaUrl` prefers
`MEDIA_PUBLIC_BASE_URL`; `SellerStoreService.uploadMedia` writes through the
shared `MediaSweepService.putObject` driver instead of failing in R2 mode.
Tests: `media-url.spec.ts`, `product-images-r2.spec.ts`,
`seller-store-media.spec.ts`. Remaining: social worker/preview R2 endpoint,
CMS media, chat attachments, sweep across public and private buckets, live R2
smoke.

**Phase 1 progress (2026-12-28, batch-6 slice 1, local only):** CMS media and
chat attachments write/read/delete through the shared object driver
(batch 5), and the private-bucket split is implemented: confirmed env names
`PRIVATE_S3_BUCKET`, optional `PRIVATE_S3_ENDPOINT_URL` (defaults to
`S3_ENDPOINT_URL`), and `SUPABASE_PRIVATE_MEDIA_BUCKET` for the Supabase
driver; unset falls back to the shared public bucket so the current Render
env is unchanged. Chat/CMS/social-quarantine are private-visibility, public
paths unchanged, private reads fall back to pre-split public copies, private
deletes remove both copies, and the orphan sweep covers both buckets. The
social-media worker takes `S3_ENDPOINT_URL`/`PRIVATE_S3_ENDPOINT_URL` with
path-style addressing, reads quarantine from the private bucket and promotes
approved media to the public bucket; API preview validation accepts the
configured endpoint host for the exact quarantine key only. Remaining:
owner creates the private bucket (no public domain), sets the env names on
Render API + worker host, live R2 smoke, backfill decision for pre-split
objects, production local-media preflight (done in slice 3, see item 8 deviation).

## 5. Implementation plan — Phase 2: DNS, TLS, CDN, WAF, rate limits

Prerequisites: own domain (for example `anan.<tld>`), Cloudflare account
reconnected with a token that can read/edit the zone.

### DNS records

| Host | Type | Target | Proxy |
|---|---|---|---|
| `<domain>` | CNAME/A per Vercel | Vercel | Proxied |
| `www.<domain>` | CNAME per Vercel | Vercel | Proxied |
| `api.<domain>` | CNAME per Render | Render (`anan-api.onrender.com`) | Proxied |
| `media.<domain>` | R2 custom domain | `anan-public-media` public bucket | R2 managed |

Update Render env (`ANAN_PUBLIC_API_URL`, `ANAN_PUBLIC_WEB_URL`,
`ANAN_APP_ORIGIN`, `ANAN_TRUSTED_ORIGINS`, `CORS_ORIGINS`) and Vercel env
(`NEXT_PUBLIC_*`, web origin/API URL) together with the custom domains. Verify
webhooks/payment callbacks use the new `api.<domain>` URL before switching.

TLS: Cloudflare SSL/TLS mode **Full (strict)**. Keep HSTS on the web response.
Verify both origins present valid certificates before enabling proxied records.

### Cache rules (minimum safe set)

Cache:
- `/_next/static/*` (hashed, immutable)
- public static files (`/favicon.ico`, `/robots.txt`, `/sitemap.xml` only if
  dynamic origin headers allow)
- `media.<domain>/*` (R2 public bucket; immutable object keys)

Bypass cache (never cache):
- all `/api/v1/*` except explicitly reviewed public GETs later
- `/api/v1/auth/*`, `/api/v1/customers/*`, `/api/v1/seller/*`,
  `/api/v1/admin/*`, `/api/v1/chat/*`, `/api/v1/social/*`
- `/api/v1/payments/*`, `/api/v1/delivery/webhooks/*`
- HTML pages (`/`, `/products/*`, `/cart`, `/checkout`, `/account`, `/admin/*`,
  `/seller/*`, `/social/*`, `/login`) until a page is explicitly verified as
  non-personalized
- `/api/v1/cms/public/events` (analytics writes) and any `Set-Cookie` response

Also verify API responses for personalized endpoints set
`Cache-Control: private, no-store` (today only some routes do; add a global
guard or middleware for `/auth`, `/customers`, `/seller`, `/admin`, `/chat`,
`/payments`, `/social`, `/checkout`, `/cart`).

### WAF and security rules

- Enable managed ruleset (Cloudflare Free/Trial availability to be confirmed
  in the zone) and start in log/simulate mode for 24–48 hours before blocking.
- Custom WAF rules:
  - block obvious path probes/known bad user agents at the edge;
  - block non-GET methods to `/_next/static/*`;
  - challenge or rate-limit `/login`, `/register`, `/password/*`, `/otp/*`
    and API auth endpoints;
  - allow payment/courier webhook paths without browser challenges/bot
    challenges (Cloudflare WAF skips or allow rules) — application signature
    verification remains the authority;
  - protect `/admin/*` with application auth (Cloudflare Access only for
    internal tools/staging, never as a replacement for customer-facing Admin
    login).
- Edge rate limits (pick the most important endpoints if the plan limits the
  number of rules): OTP request/verify, password login/reset, admin login,
  search, public API GETs. Keep the API's own limits as the second layer.
- Turn off Browser Integrity/Bot Fight Mode challenges on API webhook paths;
  verify legitimate gateway callbacks during a staging test.
- DDoS protection is automatic; no custom rule required initially.

### Webhooks to exempt from challenges (verify exact paths before applying)

- `POST /api/v1/payments/ipn` (SSLCommerz)
- `GET /api/v1/payments/callback` (gateway redirect, if applicable)
- `POST /api/v1/payments/mfs/webhook` (mobile money provider)
- `POST /api/v1/delivery/webhooks/:provider` (courier callbacks)

## 6. Implementation plan — Phase 3: Turnstile

Backend:
- new env `TURNSTILE_SECRET_KEY` (Render) and
  `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (Vercel);
- server-side `TurnstileService` calling
  `https://challenges.cloudflare.com/turnstile/v0/siteverify` with timeout,
  remote IP from the trusted proxy policy, and action/cdata checks;
- fail closed on missing token, failed verification, reused/invalid token or
  network error for protected endpoints;
- apply to OTP request, password login/signup/reset, admin login at risk,
  seller application and public contact/event forms where abuse is possible;
- never apply to payment/courier webhooks or other server-to-server callbacks;
- unit/integration tests: allowed token, refused token, missing config/refused
  request, provider timeout, replayed token; live test with Cloudflare test
  keys before production keys.

Frontend:
- add widget on `/login`, `/register`, `/forgot-password`/reset, seller
  application and contact forms; load script from
  `https://challenges.cloudflare.com/turnstile/v0/api.js` and send token with
  the form;
- update CSP in `apps/web/next.config.ts`: allow
  `https://challenges.cloudflare.com` in `script-src` and `frame-src`
  (Turnstile needs both); verify no CSP violation in browser;
- show clear retry state when challenge fails; do not disable the server check
  if the widget fails to load.

Cloudflare: create widget for production domains only, enable managed mode,
store keys in Render/Vercel secrets, document rotation.

## 7. Implementation plan — Phase 4: Cloudflare Web Analytics

- Enable Cloudflare Web Analytics (free) for the web zone; add the beacon
  script only if the cookie-consent policy allows it (analytics consent),
  otherwise keep Cloudflare analytics limited to edge request/security metrics;
- use edge analytics for traffic/security/cache dashboards; keep in-house
  storefront analytics as the business/Core Web Vitals source;
- define a small review checklist: blocked requests, challenge solve rate,
  cache hit ratio, 5xx rate, R2 errors.

## 8. Security and cache policy checklist

- Never cache account, cart, order, checkout, payment, session, admin, seller
  private data or personalized Social feeds at Cloudflare.
- Never expose private R2 bucket through a public custom domain; use
  short-lived signed URLs (60 s previews) or authenticated API streams.
- Validate upload content type, decoded signature, size and ownership before
  writing to R2; keep keys server-generated.
- Keep payment/courier signature verification in the API; Cloudflare rules
  must not block legitimate callbacks and must not replace app verification.
- Keep secrets in Render/Vercel/Cloudflare dashboards only, never in repo.
- Run production preflight/media-safety checks before cutover; they should
  fail (not warn) for local-only media in production.

## 9. Deferred items

- Workers: optional later (redirects, lightweight gateway, edge validation);
  do not replace NestJS.
- Queues: keep PostgreSQL transactional outbox/workers first.
- KV: not needed; Supabase remains source of truth.
- Zero Trust Access: useful for internal tools/staging panels only; not a
  replacement for Admin application login.
- Cloudflare Images: defer until image traffic/resizing need is measured;
  R2 + app-side processing first.
- Cloudflare Stream: defer until video features launch.

## 10. External blockers and next actions

1. Own a domain and add it to Cloudflare (or reconnect Cloudflare OAuth/API
   token with Zone read/write; current token returns `403 9109`).
2. Enable R2 in the Cloudflare dashboard (`10042` today) and create the
   buckets/tokens/custom domain.
3. Create Turnstile widget and collect site/secret keys.
4. Approve DNS cutover window for Vercel/Render custom domains and env update
   (because auth/cookie origins, CORS, callbacks and CSP all move together).
5. After credentials exist, implement Phase 1 code in one PR with tests, then
   Phase 2/3 config and live smoke.

## 11. Implementation order (summary)

| Priority | Work | Status |
|---|---|---|
| P0 | R2 storage refactor: product/admin/store/CMS/chat/worker + sweep + public/private buckets | Planned, code not started |
| P0 | DNS + TLS Full strict + Vercel/Render custom domains + env cutover | Blocked on domain/Cloudflare auth |
| P0 | Cache bypass rules + WAF managed/custom rules + edge rate limits | Blocked on zone access |
| P1 | Turnstile frontend + server verify + CSP | Code not started; blocked on widget keys |
| P1 | Cloudflare Web Analytics + review checklist | Blocked on zone access |
| P2/P3 | Workers, Zero Trust, KV, Queues, Images, Stream | Deferred |
