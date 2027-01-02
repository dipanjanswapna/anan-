## KI-127 - Panel overhaul residuals (2026-12-29)

- Notes/tags/priority/assignee/stock movements/canned replies persist as AdminAuditLog rows (no new tables); queries are bounded but a dedicated table may be cleaner at scale.
- Duplicate product copies fields only (no photos/variants) and starts as hidden draft with zero stock, stated in UI.
- Broadcast is in-app only (seller notifications / admin inbox); no email/SMS. BN/EN toggle covers shell + navigation labels, not every page body. Dark mode is panel-scoped CSS overrides; some legacy page colours may stay light.
- Saved table views/density/columns/favourites/recents are per-browser localStorage, not synced per account.
- Next action: after merge + deploy, signed-in live check of admin dashboard/customers/staff/inventory and seller dashboard/products/finance/store with real accounts; then close.

## KI-126 - Delivery management system residuals (2026-12-28)

- No live courier booking proof: merchant credentials are not in this VM env; RedX/courier paths are mock-tested (RedX HTTP mocked, payload matrix, governance/fee/money specs). Live sandbox proof only if existing Render env credentials work after deploy.
- RedX webhook token rotation pending: a callback URL with the token visible was pasted in chat (not used/recorded). Owner must rotate `REDX_WEBHOOK_ACCESS_TOKEN` on Render + RedX panel; same for previously pasted Steadfast/Google secrets (KI-105).
- Courier logo tiles are local text wordmarks (no hotlink); replace with licensed logo files if ANAN obtains them.
- Courier actual cost shows "not recorded yet" until provider/webhook reports it; payout disbursement still manual record only.
- Next action: after merge + Render/Vercel deploy, verify live health, migrations applied, admin partners/fee centre, seller two-page split with switch on/off, and one real sandbox booking if credentials exist; then close.

## KI-125 - Delivery-charge governance: local Prisma generate blocked, live proof pending deploy (2026-12-28)

- Evidence: `prisma generate` in this VM fails downloading the query engine (ECONNRESET to Prisma CDN, retried), so local API `tsc` cannot see the two new models; CI/Render generate from the schema. Pure quote/governance Jest spec passes locally; web proof is mocked signed-in screenshots.
- Next action: after merge + Render deploy (migrate deploy applies `20270117000000`), verify live health, admin charge-policy save, seller charge-setting save, and a real checkout quote breakdown; then close.
- Per-product delivery override intentionally not built (product free-delivery rules cover it); remote-zone pricing not built (no remote district data; outside-Dhaka is one zone until Admin splits rates).

## KI-124 - E2E wallet smoke matched hidden duplicate copy (2026-12-28, fixed in code)

- Evidence: Storefront & Social E2E failed on every main push since the mocked-auth wallet smoke landed (batch 3, PR #131) while other checks passed: `getByText('Refund credit balance (not spendable yet)')` not visible (desktop + mobile).
- Root cause: account portal renders content twice (mobile `lg:hidden`, desktop `hidden lg:block`), so the text exists twice in the DOM, one copy `display:none`; bare `getByText` matches both. Reproduced locally against production build + live site: locator count 2, first copy zero-size/hidden, second visible.
- Fix: branch `fix/e2e-ci` - wallet assertions filter `{ visible: true }`. Assertion strength unchanged (visible honest copy still required).
- Residual: duplicate responsive rendering remains (a11y/SEO weight); not changed in this slice.

## KI-123 - Product form validation was a top banner, not field-level (2026-12-28, fixed in code)

- Evidence: seller submitting for review with a 14-character description got one big banner ("Description is only 14 characters... Fix the highlighted section, then save again") with nothing actually highlighted; Submit for review also sent the request and failed server-side instead of marking the field first.
- Fix: branch `fix/product-form-inline-validation` - `product-form-validation.ts` field errors (save vs review modes), red border + small fix-it note under each invalid field (name, category, required attributes, variants, images, price/compare-at/cost, size chart, short/full/SEO description, SEO title), live 14/70-style counters, one-line summary with scroll-to-first, pre-submit validation, server-message-to-field mapping. Draft save remains allowed with review-only problems.
- Residual: submit-for-review still acts on the saved listing, so unsaved edits must be saved first (button hint says so; a server refusal still maps inline). Admin product builder shares the inline validation but has no submit-for-review validation request wired.

## KI-122 — Locally stored product images 500 (dot-segment sendFile) + storage env incomplete (2026-12-28)

- Evidence: seller staged uploads (ProductMediaUpload rows, 2026-12-28) showed broken; `GET /api/v1/media/<key>` answered 500, Render log `NotFoundError` from express `send` in `serveLocalMedia`, although the file existed. Root cause: default local root `<cwd>/.media` contains a dot-segment and Express/send refuses dotfile paths unless `dotfiles: "allow"`. Reproduced locally with the repo's express/send versions (404 without, 200 with).
- Fix: `serveLocalMedia` passes `{ dotfiles: "allow" }` with a 404 error callback (key already validated safe/public/inside-root). Regression `product-images-serve.spec.ts` 2/2.
- Still open (owner env): production object storage is not configured (`mediaStorage: local_only_degraded`), so uploads live on Render local disk and are lost on redeploy/restart. Supabase bucket `anan-public-media` exists and is public but empty. Owner must set on Render anan-api: `SUPABASE_URL=https://hzexprsxswnzigbdskov.supabase.co`, `SUPABASE_MEDIA_BUCKET=anan-public-media`, `SUPABASE_SERVICE_ROLE_KEY` (from Supabase Dashboard → Project Settings → API keys, entered directly in Render, never chat), then save/deploy and re-upload images lost from local disk. After verifying bucket uploads, set `MEDIA_STORAGE_STRICT=true`.

## KI-121 — Workspace shell role leak (2026-12-28, fixed in code)

- A signed-in CUSTOMER opening `/admin` saw the admin console shell (menu/counts placeholders); API data was already refused server-side. Fixed on branch `fix/admin-role-guard`: shell gates on session role (admin ADMIN/STAFF, seller SELLER) and redirects wrong-role sessions to `/`. Residual: client-side gate only — server remains authoritative; other signed-in surfaces were not re-audited in this slice.

## KI-120 — Bug-fix batch 7 residuals (2026-12-28)

- Slice 1/4 done in code on branch `fix/incomplete-bugs-batch-7` (local, not pushed/deployed): seller bulk CSV export (own products, bounded 1,000) + draft-only CSV import (100 rows / 256 KB, per-row results, ignored server-owned columns, existing create path + session guard per row) with `/seller/products` panel; no schema change. Proof and limits in `feature_status.md` batch-7 slice 1 and KI-095.
- Still open from KI-095: AI description/SEO/attribute generation, background removal, image quality/duplicate-image detection, scheduled publishing, bulk price/stock edit of existing listings (price re-enters review, stock is operational — needs its own semantics), variants/pictures/attributes in CSV, async/large import jobs, Admin bulk import, approval-queue redesign. AI needs a provider decision + key first (no product-AI env names exist in the repo today; the only AI service wiring is social-studio's `SOCIAL_AI_URL`/`SOCIAL_AI_TOKEN`, which is not a product-content provider). Do not add fake AI output or bypass Admin review.
- Slice 2/4 done in code on the same branch (local, not pushed/deployed): courier hardening with mock providers only — persisted intermediate shipment statuses + terminal/stale/duplicate-failure monotonicity, pre-provider booking claim (concurrent duplicate refused, provider called once), retry-after-failure tracking persistence, rebook-after-cancel with COD-record guard, all-provider webhook claim lease, `COURIER_PROVIDER_TIMEOUT_MS` bound with `BOOKING_UNKNOWN` on booking timeout. No schema change. Proof and limits in `feature_status.md` batch-7 slice 2.
- Courier remaining, split honestly: **code** — an unprocessed `CourierWebhookEvent` whose provider never retries has no sweeper/replay worker yet (claim lease allows takeover on retry only); pickup batch still records request/handover only; **credential/provider-blocked** — live booking/tracking/webhook/COD proof per courier (KI-057) needs merchant accounts and env secrets (`STEADFAST_API_KEY`/`STEADFAST_API_SECRET`/`STEADFAST_WEBHOOK_SECRET`, `PATHAO_API_KEY`/`PATHAO_API_SECRET`/`PATHAO_USERNAME`/`PATHAO_PASSWORD`/`PATHAO_WEBHOOK_INTEGRATION_SECRET`, `REDX_API_KEY`/`REDX_ENVIRONMENT`/`REDX_WEBHOOK_ACCESS_TOKEN`, `CARRYBEE_CLIENT_ID`/`CARRYBEE_CLIENT_SECRET`/`CARRYBEE_CLIENT_CONTEXT`/`CARRYBEE_ENVIRONMENT`/`CARRYBEE_WEBHOOK_SECRET`, `PAPERFLY_USERNAME`/`PAPERFLY_PASSWORD`/`PAPERFLY_API_KEY`/`PAPERFLY_WEBHOOK_SECRET`, `ECOURIER_API_KEY`/`ECOURIER_API_SECRET`/`ECOURIER_USER_ID`/`ECOURIER_ENVIRONMENT`, plus `COURIER_CREDENTIAL_SECRET`); Steadfast leaked-key revocation (KI-105, owner); courier pickup-request + reverse-pickup endpoints (KI-107 — no verified endpoint, do not invent); Sundarban browser/XLSX/PDF/live-upload proof (KI-109).
- Slice 3/4 done in code on the same branch (local, not pushed/deployed): Social Trust & Safety ops (KI-029 code side) — priority/SLA queue triage + status/reason filters, reason-required adverse/dismiss decisions, dual `SocialModerationAction`+`AdminAuditLog` audit on every path, reporter/creator/warn/suspend/appeal in-app notifications, ADMIN/STAFF suspend refusal + session revocation, appeal intake restricted to own adverse decisions (rate-limited, advisory-locked duplicate check), creator-visible hidden posts with appeal form, manual-queue honesty when `SOCIAL_AI_URL` is unset. No schema change. Proof and limits in `feature_status.md` batch-7 slice 3.
- Trust & Safety remaining, split honestly: **code** — suspended-account appeal channel (suspended users cannot sign in, so ACCOUNT appeals are unreachable in-app today), evidence snapshot/retention job, escalation assignment/ownership fields, comment-author appeal UI (API exists, no web surface), queue pagination beyond the bounded 100 oldest rows; **operational/credential** — staffed moderation rota + SLA ownership, age-assurance provider before any 18+ content, evidence-retention/escalation policy sign-off, external AI moderation only if the owner deploys `services/social-ai` and sets `SOCIAL_AI_URL` (+ `SOCIAL_AI_TOKEN`) — unset stays manual human queue, which is the safe default.
- Slice 4/4 done in code on the same branch (local, not pushed/deployed): boot-smoke DI guard `app-boot.spec.ts` (full AppModule compile, Prisma stubbed; scratch removal of `@Inject(PrismaService)` reproduced the batch-5 boot crash as a test failure, restored green) + full verification (API Jest 113/667, web Vitest 72/72, tsc/ESLint/nest/next build 0). No further credential-free small bug was changed in slice 4 — remaining items below are feature/operational/credential work, not safe drive-by fixes.
- Correction (2026-12-28): KI-117/KI-118/KI-119 "not pushed/deployed" states are superseded for batches 4-6 — PR #133 merged (`99d8bc1`), Render + Vercel deployed and live-verified; their owner/provider residuals (private bucket env, commission decision, secret rotation, admin 2FA, live provider proof, capability seed on live DB) remain open as written.
- Final remaining split after batch 7: **code** — bulk price/stock edit + CSV variants/pictures + async import + Admin bulk (KI-095), webhook-event sweeper/replay worker, T&S suspended-account appeal channel/evidence retention/escalation fields/comment appeal UI/queue pagination, wallet top-up/spend + payout disbursement build (money movement, needs provider + owner rules), scheduled publishing; **owner/provider/credential** — courier merchant envs listed above + Steadfast/Google secret rotation (KI-105), RedX env (`REDX_API_KEY`/`REDX_ENVIRONMENT`/`REDX_WEBHOOK_ACCESS_TOKEN`/`ANAN_PUBLIC_API_URL`), private bucket (`PRIVATE_S3_BUCKET`/`PRIVATE_S3_ENDPOINT_URL` or `SUPABASE_PRIVATE_MEDIA_BUCKET`, then `MEDIA_STORAGE_STRICT=true`), payment/SMS/email live proof, admin 2FA enrolment, creator commission decision (`SOCIAL_CREATOR_COMMISSION_ENABLED`/`SOCIAL_CREATOR_COMMISSION_RATE_BPS` stay off/0), product-AI provider decision + key, `SOCIAL_AI_URL`/`SOCIAL_AI_TOKEN` if AI moderation wanted, staffed moderation rota/age assurance, capability seed run on live DB, GitHub Actions smoke run.
- State: Open until batch 7 is merged and deployed.

## KI-119 — Bug-fix batch 6 residuals (2026-12-28)

- Fixed in code on branch `fix/incomplete-bugs-batch-4` (local, not pushed/deployed): private-bucket split for chat/CMS/social-quarantine objects (`6871115`, KI-091; `PRIVATE_S3_BUCKET`/`PRIVATE_S3_ENDPOINT_URL`/`SUPABASE_PRIVATE_MEDIA_BUCKET`, safe fallback to the shared bucket when unset, dual-bucket sweep, worker private-read/public-promote); social sale attribution with creator commission OFF/not payable (`2706d5a`, KI-042; hashed single-use click token carried into checkout, persisted as `SocialSaleAttribution`, admin Attributions tab under `social:moderation`); production local-media preflight + guarded backup/load/inventory drill scripts (`906544e`, KI-091/KI-001/KI-002/KI-008; degraded health flag, boot refusal only via owner opt-in `MEDIA_STORAGE_STRICT=true`).
- Batch-6 slice 4/4 verification (2026-12-28, local): API Jest 109 suites / 628 tests, web Vitest 8 files / 72 tests, API + web `tsc --noEmit`, ESLint on the 8 batch-6 web files, `nest build`, `next build` (164 pages), social-media-worker Python 23 tests, `node --test scripts/*.test.mjs` 55 tests — all exit 0. UI spot-check: no Add button on `catalog-product-card.tsx`, `/products` grid `lg:grid-cols-4`, home/category grids `lg:grid-cols-5`, announcement/tagline strings absent, `/sell` untouched by batch 6 (diff-name proof). Admin Attributions tab screenshot against the local preview stack (local-only admin, TOTP setup completed locally): `anan-preview/bugfix-batch-6/admin-attributions.png` — commission-off copy + empty state render correctly.
- Boot regression found and fixed in slice 4 (`0e29af0`): `MediaSweepService`'s `PrismaService | null` constructor union (batch-5 shared object driver, `505f942`) erased Nest DI metadata, so the API crashed at startup with `UnknownDependenciesException` while hand-constructed unit tests stayed green. Fixed with explicit `@Inject(PrismaService)` plus a failing-first DI-resolution spec (`media-sweep-di.spec.ts`); local stack then booted and `/api/v1/health/ready` returned ready. Lesson: a real boot is part of verification for DI-touching changes; unit green is not boot proof.
- Migration `20270116000000_social_sale_attribution` applied to the local preview PostgreSQL only (133/133 up to date there). Not replayed on an empty database, not applied to staging/production, not deployed. Capability seed (`seed-capabilities.ts`) not run on the live DB.
- Still open / owner-or-provider blocked: create the private R2/Supabase bucket (no public domain) and set `PRIVATE_S3_BUCKET` (+ `PRIVATE_S3_ENDPOINT_URL` if different) on Render API + social-media worker, or `SUPABASE_PRIVATE_MEDIA_BUCKET`; live private-bucket smoke (chat/CMS/quarantine upload + signed read + sweep); backfill of pre-split objects that exist only in the public bucket / local-only CMS/chat files; only after object storage is verified live, set `MEDIA_STORAGE_STRICT=true`; creator commission decision (`SOCIAL_CREATOR_COMMISSION_ENABLED`/`SOCIAL_CREATOR_COMMISSION_RATE_BPS` stay off/0 until rate, eligibility, returns clawback and payout route are decided — no creator earning may be promised); backup-restore/load/inventory drills not executed against scratch/staging or production (scripts + runbook only); Trust & Safety operations (KI-029, operational); GitHub Actions smoke run unverified; unchanged owner/provider blockers (leaked Steadfast key + Google OAuth secret rotation, admin 2FA enrolment on the real account, live payment/SMS/email/courier proof, wallet top-up/spend, seller payout disbursement).
- State: Open until merged, migrated and deployed with the live smokes above recorded.

## KI-118 — Bug-fix batch 5 residuals (2026-12-28)

- Fixed in code on branch `fix/incomplete-bugs-batch-4` (local, not pushed/deployed): session-revocation guards for social-studio (53/54; disabled createPost writes nothing), meta-ads (22/22; OAuth callback session-less, hardened with atomic state consume + eligibility re-check), admin-tools (12/12 + job finish), incidents (4), outbox admin (2), platform capability (1; SMS settings already guarded), recovery retry (1); analytics ingest anonymous by design (documented). KI-117 upfront-only list emptied. `social.one_media`/`social.commerce` capability copy corrected (PARTIAL) and wired on /social/create. CMS media + chat attachments routed through shared object driver (KI-091 slice), private cache policy, no public URL.
- Batch-6 slice 1 progress (2026-12-28, local): private-bucket split in code — `PRIVATE_S3_BUCKET`/`PRIVATE_S3_ENDPOINT_URL`/`SUPABASE_PRIVATE_MEDIA_BUCKET` with safe fallback to the shared bucket when unset; chat/CMS/social-quarantine private, public paths unchanged; dual-bucket sweep; worker R2 endpoint/path-style + private-read/public-promote; API preview accepts configured R2 host for the exact key only. Owner must set the env names (Render API + worker) and create the private bucket with no public domain; live smoke still open (KI-091).
- Batch-6 slice 3 progress (2026-12-28, local): production local-media preflight (KI-091 plan item 8) — boot `media_storage_degraded` ERROR + `/health/ready` degraded flag when production media is local-only, HTTP 200 preserved so current Render env cannot be crashed; boot refusal only via owner opt-in `MEDIA_STORAGE_STRICT=true`; `prod-preflight.mjs` media rule aligned with runtime driver detection. Guarded drill scripts added (code only, not run live): `db-backup-restore-drill.mjs` (dry-run default, `--execute --confirm-target`, production/managed restore target refused, no override), `media-bucket-inventory.mjs` (read-only prefix counts, no keys), `load-smoke.mjs` (localhost default, remote/production flags, hard caps), shared `drill-guards.mjs` + tests, runbook `docs/operations/drills.md`. KI-008 report now counts legacy unverified accounts. Owner next: configure object storage, verify via inventory + health, then set `MEDIA_STORAGE_STRICT=true`; run restore/load drills against scratch/staging and record results.
- Still open: read-route incidental writes (lastUsedAt/lastSeenAt, lazy seeds, expiry sweeps, webhooks/cron/workers by design); external-call race narrowed to call duration; capability seed not run on live DB; private bucket not yet created/configured live + live R2 smoke (KI-091); existing local-only CMS/chat files not backfilled; creator commission rule/payout decision (KI-042; attribution recording done in batch-6 slice 2, commission OFF/not payable, migration undeployed); Trust & Safety operations (KI-029, operational); GitHub Actions smoke run unverified; owner/provider blockers unchanged (Steadfast/Google secret rotation, admin 2FA, live payment/SMS/email/courier proof, wallet top-up/spend, payout disbursement, live backup/load drill runs — scripts now exist, runs still open).
- State: Open until merged and deployed.

## KI-117 — Bug-fix batch 4 residuals (2026-12-28)

- Fixed in code on branch `fix/incomplete-bugs-batch-4` (local, not pushed/deployed): in-transaction session-revocation guards for delivery (68), seller product CRUD/media + admin product review (30), CMS (15), categories (12), chat (11), media (7), reviews (2), cart/wishlist (5); wallet/payout capability seed rows (PARTIAL) + registry-wired honest notices; workspace-shell 429 session-check bounce fixed; true signed-in local browser proof done; CI smoke wiring verified present.
- Still open: upfront-only session checks in social-studio (54 write routes), meta-ads (22), admin-tools (12), incidents (4), analytics (2), outbox admin (2), platform (2), recovery (1); read-route incidental writes (lastUsedAt/lastSeenAt, delivery lazy CourierSetting seed, CMS public events + schedule worker, webhooks/cron by design); external provider/storage race narrowed to call duration; capability seed not yet run on live DB (runs with `prisma:seed` on deploy if invoked; web fallback copy honest meanwhile); `social.one_media` registry copy stale vs current create UI; GitHub Actions smoke run unverified; owner/provider blockers unchanged (Steadfast/Google secret rotation, admin 2FA, live payment/SMS/email/courier proof, wallet top-up/spend, payout disbursement, media durability, backup/load drills).
- State: Open until merged and deployed.

## KI-116 — Bug-fix batch 3 residuals (2026-12-28)

- Fixed in code on branch `fix/incomplete-bugs-batch-1` (local, not pushed/deployed): session-revocation in-transaction guard extended from checkout/cancel/return to money/credential writes (payment initiate, MFS, payout, seller orders, digital, preorder, profile/password/TOTP, admin permission-sensitive writes, promotions, seller store) with sessionId exposed through resolvers; duplicate-product warning now re-checked server-side on save/submit (additive non-blocking `duplicateWarning`) and shown beside the name field; help/sell/digital capability keys wired to the registry with honest wallet/payout notices (no wallet/payout capability row exists yet); mocked-auth signed-in smoke test added (UI rendering only).
- Still open: upfront-only session checks in delivery (70 write routes), social-studio (54), meta-ads (22), cms (15), categories (12), admin-tools (12), chat (11), media assets (7), incidents/analytics/outbox/platform/reviews/recovery, seller product CRUD/media and admin product review, cart/wishlist; external provider sends keep a provider-call-duration revocation race (pre-send re-check only); true signed-in browser proof needs a disposable local stack with seeded test account; CI proof of smoke suite; production deploy of batches 1–3; owner/provider blockers (Steadfast/Google secret rotation, admin 2FA enrolment, live payment/SMS/email/courier proof, wallet top-up/spend, payout disbursement).
- State: Open until merged and deployed.

## KI-115 — Bug-fix batch 2 residuals (2026-12-28)

- Fixed in code on branch `fix/incomplete-bugs-batch-1` (local, not pushed/deployed): missing Playwright suite (fresh smoke suite added; PDP test skips on empty catalogue, so CI does not prove the PDP flow), bulk session revokes bypassing the per-session lock, order cancel/return writes without in-transaction session re-check, hardcoded payment/delivery/support/originality claims, exact-name-only duplicate warning, loyalty tiers shown without their (status-only) benefits.
- Still open: session-revocation guard on the remaining ~370 state-changing routes (only checkout/cancel/return are guarded writers; sessionId is stripped by most resolvers — see batch-2 audit in the branch handoff), in-transaction actor re-check for admin permission/seller-approved changes, CI proof of the smoke suite, production deploy of batches 1+2, signed-in browser proof, and the owner/provider blockers (Steadfast/Google secret rotation, admin 2FA enrolment, live payment/SMS/email/courier proof, wallet top-up/spend, payout disbursement).
- State: Open until merged and deployed.

## KI-114 — Bug-fix batch 1 residuals (2026-12-28)

- Fixed in code on branch `fix/incomplete-bugs-batch-1` (local, not pushed/deployed): CMS TOP_CATEGORIES direct-only counts, `/social` hydration mismatch from the theme script, seller finance page not showing `codSettledPaisa` (KI-068 residual), unauthenticated `GET /seller/permissions/me`, `/search` 404, stale README seed/e2e claims and broken `prisma:seed`/`admin:seed` script references, demo-rider copy pointing at a removed flow.
- Still open after this batch: production deploy of the branch (live counts remain wrong until then); signed-in browser proof for seller finance; the larger incomplete areas remain as registered (live payment/SMS/email/courier proof, wallet top-up/spend, payout disbursement, media durability for CMS/chat/social paths, social attribution and Trust & Safety operations, capability-registry copy wiring, fresh Playwright smoke suite replacing the removed demo suite).
- State: Open until merged and deployed.

## KI-105 — Steadfast integration gap and leaked keys (2026-12-26)

- Evidence: `docs/shipping/steadfast-integration-audit-2026-12-26.md`.
  Steadfast still books through `routexpress-bd`, has no direct Packzy
  client, no central account row, no pickup/bulk/return/payment APIs, and
  webhook auth is shared-secret based, not raw-body HMAC-SHA256.
- Security: a Steadfast API key/secret was exposed in chat. The owner must
  revoke it in Steadfast and create new keys stored only as server secrets.
- Next action: Phase 1 direct `SteadfastHttp` + pure rules + central
  encrypted account and mocked tests. Do not implement `create_pickup_request`
  until its request schema and account policy are confirmed.

# ANAN — Known issues, risks and launch blockers

> Updated 2026-12-18 (Cloudflare integration audit and plan added, KI-091/KI-092 opened; Supabase PostgreSQL live connection, production migration state verified, restored race/auth regression tests 45 passing, KI-010/KI-017/KI-022/KI-049/KI-050/KI-063–KI-071/KI-074/KI-080 updated). Earlier 2026-12-17: cart, checkout and product delivery-check UI refresh verified locally only, KI-085; dynamic delivery charge wired through cart/checkout/public estimates, KI-084; customer order history added, KI-083; in-house performance and analytics system added, KI-082; full-app review added; repeatable runner `scripts/auto-review.mjs`; web build warnings registered as KI-081. Evidence-based risk register. Keep items open until the code fix is merged and verified. “Not verified” is not proof of failure.

> 2026-12-15 earlier update: Shannon pentest workflow KI-077, OpenUI Gateway assistant KI-078, security hardening KI-079.

## How to read this register (Item 8 rule)

- Every issue has a unique ID (`KI-001` … `KI-085`). Never reuse an ID.
- Each issue records the fix commit (or `none yet`), the test that proves it, and the
  highest environment reached: Local → CI → Staging → Production.
- `feature_status.md` and `docs/platform/next-development-roadmap.md` must agree with
  this file. If they differ, this file wins and the other file is wrong.
- An issue stays **Open** until its fix is merged and verified at the stated level.
  Closed-in-code still lists what Staging/Production still lacks.
- When you close or correct an item, update all three documents in the same commit.

## Severity

- **P0 Critical:** data loss, unauthorized access, financial/security incident or launch-stopping outage.
- **P1 High:** production launch blocker or major workflow risk.
- **P2 Medium:** important quality, operations or maintainability gap.
- **P3 Low:** cleanup/non-blocking improvement.

## Open risks

### P1 — KI-094 Customer authentication live email, Google sign-in and UAT proof is pending
- **Evidence:** local checks pass (new auth spec 7/7, full API Jest 22 suites / 97 tests, API + web typecheck, web lint, web `next build`). Live migration `20261219210000_customer_auth_email_security` applied. Live QA on Render deploy `dep-dcjfa4dbedkc73fdq790` (commit `5fe98bb`) found and fixed the signup 500 (`session-issue.ts` unbound `prisma.$transaction`), then passed signup/duplicate/weak/wrong-password, device A/B/C limit with oldest token 401, 6 concurrent logins leaving exactly 2 active sessions, unlinked mobile 401, generic forgot-password, reset/old-password/reuse/session-revocation, TOTP begin/confirm/regenerate, 2FA challenge/expired code, recovery login and replay refusal, disable 2FA, logout current/revoke-others, brute-force 429, login history, and Vercel auth pages all 200. Temp QA rows cleaned (0 remaining).
- **Risk:** Render logs still report `email provider is not configured`; signup returns `verificationEmailSent: false`, so verification/reset/alert emails do not reach real inboxes and a valid signed verification link cannot be proven live. Live Google sign-in needs a configured test client and test user; passkeys, suspicious-login scoring and email retry history are not implemented.
- **Action:** set `RESEND_API_KEY` + verified sending domain (or SMTP credentials) on Render, prove real inbox delivery for welcome, verification, reset, login alert, password changed and 2FA alerts, verify a real signed verification link (valid/reused/expired/resend cooldown), test real Google sign-in, then run limited human UAT and close or split remaining gaps.
- **ID:** KI-094.
- **Fix commit:** `5fe98bb` (live signup transaction binding fix).
- **Proof:** `docs/qa/customer-auth-qa-report.md` live results table; local automated checks above.
- **Verified:** Local + live API/database/session/2FA on Production via temporary QA users. Not verified: real inbox delivery, live valid verification link, live Google sign-in, Staging UAT.
- **State:** Open — release gate blocked on live email delivery and human review.


### P1 — KI-001 Backup and restore are scripted, not yet proven on real PostgreSQL
- **Evidence:** `scripts/backup-postgres.sh` and `scripts/backup-restore-test.sh`
  pass with stub tools (success, dump failure, row mismatch, source-overwrite
  refusal). No `pg_dump` binary exists in this workspace, so no dump of a real
  database has been taken or restored here. The CI job `backup-restore` has since run green on PR #64 head `3d0f5ff` (real `pg_dump`, PostgreSQL 16 container).
- **Action:** read the first `backup-restore` run, then run the same two
  commands on the server before the first customer and record the timestamps.
- **ID:** KI-001.
- **Fix commit:** `47db5d6` (checksum in backup dir) on top of the scripted drill.
- **Proof:** CI job `Backup and restore drill` green on PR #64 head `3d0f5ff` (real `pg_dump` on PostgreSQL 16 container).
- **Verified:** CI. Not verified: Local (no `pg_dump` binary in this workspace), Staging, Production.
- **Update (2026-12-28, batch-6 slice 3, local):** guarded successor `scripts/db-backup-restore-drill.mjs` added (dry-run default, `--execute --confirm-target <drill-db>`, production/managed restore targets refused with no override; pure guards unit-tested, dry-run/refusals verified locally, no live run). Runbook: `docs/operations/drills.md`.
- **State:** Open — the scripted drill is closed; the on-server run before the first customer is still open.

### P2 — KI-002 No load test has been run
- **Evidence:** no k6/autocannon scenario exists in the repository and no
  staging environment exists to run one. The plan (scenarios, ramp, criteria)
  is in `docs/development/production-readiness.md`.
- **Action:** run the plan against staging once it exists; store the numbers
  with the release notes.
- **ID:** KI-002.
- **Fix commit:** none yet — no staging run; `scripts/load/api-rate-limit-load.mjs`
  (rate-limit path), `scripts/load/body-memory.mjs` (body-parser and upload
  concurrency), `scripts/db-connection-budget.mjs` (connection budget) and
  `scripts/migration-drill.sh` (migration apply/status) now exist for the P0
  checks.
- **Proof:** `docs/development/production-readiness.md`; the load script was
  smoke-tested against a local stub only, never against a running API with PostgreSQL.
- **Verified:** None. Not verified: Local, CI, Staging, Production (no staging exists).
- **Update (2026-12-28, batch-6 slice 3, local):** bounded `scripts/load-smoke.mjs` added (GET-only, localhost default, `--allow-remote`/`--allow-production` gates, concurrency/duration/request caps; verified against a local stub only). Runbook: `docs/operations/drills.md`.
- **State:** Open — no staging run yet.

### P2 — KI-003 Notifications exist only inside the Admin console
- **Evidence:** Admin notifications (`ORDER_PLACED`, `PAYMENT_CONFIRMED`, courier
  failure, acceptance timeout, chat) are `AdminNotification` rows with stable
  dedupe keys. Item 6 (`c8c2079`) added the customer channel: `CustomerNotification`
  rows written by the outbox handler (`customer-notification.handler.ts`), sent
  through `EmailDeliveryModule`. With no SMTP credential configured the event is
  `SKIPPED` by policy (never silent); with a credential and a failed send it is
  `FAILED` and retried to dead-letter + Admin alert. There is still no SMS or push
  channel, and no seller notification channel.
- **Action:** choose a provider, send from the outbox with a `notification:<id>`
  dedupe key, and add a bounce/failure path.
- **ID:** KI-003.
- **Fix commit:** `c8c2079` (Item 6, PR #63, merged `95a63a0`).
- **Proof:** Jest `customer-notification.handler.spec.ts`; live HTTP 13/13 on Item 6.
- **Verified:** Local, CI. Not verified: Staging (no SMTP credential), Production.
- **State:** Partially closed — customer email channel exists in code; SMS/push and the seller channel stay open.

### P3 — KI-004 New operations surfaces are typechecked, not viewed
- **Evidence:** `/admin/platform` gained outbox and digital queue cards plus a
  warning banner; the API response was checked live, but the page was not
  opened in a browser.
- **Action:** open `/admin/platform` with an Admin session and look at the cards
  and the banner.
- **ID:** KI-004.
- **Fix commit:** none yet — page not opened in browser.
- **Proof:** API response checked live only.
- **Verified:** Local (API only). Not verified: browser, Staging, Production.
- **State:** Open.

### P3 — KI-005 Digital recovery is proven from a simulated crash, not a real one
- **Evidence:** `digital-advanced.e2e.mjs` (29 checks), `digital-recovery.e2e.mjs`
  (18), `test/outbox-postgres.mjs` (9) and a 9-check live sweep pass against a
  real PostgreSQL, including automatic recovery with no API request, one admin
  alert per expired claim, and an operator release route. The crashed state is
  still produced through Prisma, not by killing a live process with `SIGKILL`.
- **Action:** in staging, kill the API during a supplier call and confirm the
  item lands in `MANUAL_REVIEW` with the `SUPPLIER_MAY_HAVE_DELIVERED:` reason
  and that a blind retry is refused.
- **ID:** KI-005 (see also KI-040).
- **Fix commit:** `73b0065` (Phase 6 claim/lease recovery) and `0b34b75` (per-candidate isolation, `DIGITAL_CLAIM_EXPIRED` alert, `releaseStuckClaim` route).
- **Proof:** `digital-advanced.e2e.mjs` 29/29, `digital-recovery.e2e.mjs` 18/18, `outbox-postgres.mjs` 16/16 — Local and in the CI `digital-fulfilment` job.
- **Verified:** Local, CI. Not verified: Staging (real `SIGKILL` drill), Production.
- **State:** Open — code and CI proof are closed; the staging kill drill remains.

### P3 — KI-006 New `digital-fulfilment` CI job has not run on GitHub yet
- **Evidence:** the job was verified step by step locally (migrate → seed →
  start API → three scripts), but GitHub Actions has never executed it.
- **Action:** watch the first run on `main` and fix any environment difference.
- **ID:** KI-006 (same fix as KI-044).
- **Fix commit:** CI job added with the Phase 6 work (`73b0065`); green on PR #64 head `3d0f5ff`.
- **Proof:** `digital-fulfilment` job ran `digital-advanced` (29), `digital-recovery` (18), `outbox-postgres` (16) — all green.
- **Verified:** CI.
- **State:** Closed in code and CI; staging drill tracked under KI-005.

### P2 — KI-007 Email ownership verification (Item 7, code closed; live needs SMTP)
- **Area:** Authentication.
- **Evidence:** `EmailVerificationService` now issues a signed (HMAC-SHA256,
  `OTP_HASH_SECRET`) single-use token link, stores only its SHA-256 hash in
  `EmailVerificationToken`, spends it atomically, and sets `emailVerifiedAt`
  with an audit log. Provider unconfigured = fail-closed 503. Mail goes
  through the shared `EmailDeliveryModule` (SMTP env; `EMAIL_PROVIDER=mock`
  in-memory proof). `/account/security` carries the verify UI; a `?token=`
  landing verifies and strips the token from the URL. Jest
  `item7-hardening.spec.ts` + live HTTP proof cover verify and replay-refusal.
- **Impact:** Email becomes a proven identity once a real SMTP credential is
  set. Until then receipts/recovery by email stay disabled (503, never silent).
- **ID:** KI-007.
- **Fix commit:** c4c6bb7 Item 7 email verification, PR #64 merged 27babe2.
- **Proof:** item7-hardening.spec.ts; live HTTP verify 202 / forged 400 / hash-only DB row.
- **Verified:** Local, CI. Not verified: real SMTP delivery (no credential), Staging, Production.
- **State:** Closed in code; real SMTP delivery not verified (no credential).

### P2 — KI-008 Legacy unverified accounts must re-verify before buying
- **Area:** Authentication migration.
- **Evidence:** The dual-identity migration copies `phoneVerifiedAt` exactly as it was; it never assumes an old number is verified. Accounts imported without that timestamp now hit `403 PHONE_UNVERIFIED` at checkout until they pass one OTP. Item 7 policy: the canonical-phone backfill migration never touches `phoneVerifiedAt`, so a format rewrite does not silently verify anyone; support walks the shopper through one OTP at `/account/security`. Count first with `scripts/report-duplicate-phones.mjs` (also reports unverified rows).
- **Impact:** An affected shopper cannot order until they verify once. This is intended, but support should know before a migration.
- **Action:** Before a live migration, count `User` rows with a phone and a null `phoneVerifiedAt`, and tell support how to walk a shopper through `/account/security`.
- **ID:** KI-008.
- **Fix commit:** c4c6bb7 policy: backfill never touches phoneVerifiedAt.
- **Proof:** report-duplicate-phones.mjs Local exit 0; batch-6 slice 3 (2026-12-28) made it actually count legacy unverified accounts (phone set, `phoneVerifiedAt` null) as documented, plus `--help` (node --check + help verified; no DB run).
- **Verified:** Local. Not verified: any real migration.
- **State:** Open; expected behaviour.

### P3 — KI-009 Dual-login screens are typechecked, not hand-tested
- **Area:** Web authentication screens.
- **Evidence:** `/login`, `/signup`, `/login/reset`, `/seller/login`, `/admin/login` and `/account/security` pass `tsc --noEmit` and `next build`, and the API flows pass unit and live HTTP tests. No browser pass has been recorded for the new password forms or the checkout verification panel.
- **Impact:** Layout and keyboard behaviour at 360/768/1280 px are unverified.
- **Action:** Manual pass on each screen and on the checkout refusal → verify → retry path.
- **ID:** KI-009.
- **Fix commit:** none yet — manual browser pass pending.
- **Proof:** tsc 0 + next build; API flows pass unit/live HTTP.
- **Verified:** Local (build/unit). Not verified: browser at 360/768/1280px, Staging, Production.
- **State:** Open; not verified.

### P1 — KI-010 No verified production deployment or recovery exercise
- **Area:** Infrastructure/operations.
- **Evidence:** Managed database and hosting are now live: Supabase PostgreSQL 17.12 (`anan`, `ap-southeast-1`, `ACTIVE_HEALTHY`) is connected to the Render API (`anan-api`, Singapore, free plan) through Supavisor transaction pooler port 6543 (`sslmode=require`, `connection_limit=5`, `pgbouncer=true`), with `DIRECT_URL` on session port 5432 for migrations. Verified live on 2026-12-18: 98/98 Prisma migrations finished, 0 unfinished/rolled back, 178 application tables plus `_prisma_migrations`, RLS enabled on all application tables, database empty of business data (0 users/products/orders/categories), `GET /api/v1/health/ready` reports `{"status":"ready","dependencies":{"database":"ok"}}`. Prisma schema now uses `directUrl` so migrations cannot accidentally run through transaction pooling, and health endpoints bypass the IP rate limiter so Render/uptime probes are not refused with 429. The production Compose file still exists as a self-hosted fallback. Not yet done: a backup/restore drill against the live Supabase database, PITR/automated backups (Supabase free plan pauses after 7 days idle), multi-replica/failover, staging UAT and load test.
- **Impact:** Do not call ANAN fully production-launched or claim availability SLOs until backup/restore, failover and load testing are proven.
- **Action:** Run a real backup/restore drill against a copy of the Supabase database, move off free single-instance tiers before launch, configure PITR/offsite backups and alerts, exercise failover and load test.
- **ID:** KI-010.
- **Fix commit:** this branch (Supabase live connection, Prisma `directUrl`, health-probe rate-limit bypass).
- **Proof:** Supabase service health/config/read-only SQL checks, Render env inspection, live `/api/v1/health/ready`; CI workflow updates for `DIRECT_URL`; API unit tests/typecheck/build.
- **Verified:** Production live connection and migration state verified; not verified: Staging, restore drill, failover, load test.
- **State:** Open; managed database connection is live, while recoverability, failover and load testing stay open (KI-002).

### P2 — KI-011 Wallet has a refund credit writer; top-up/payment still absent
- **Area:** Customer account portal/commerce.
- **Evidence:** Coupons redeem at checkout through the central pricing engine. `WalletTransaction` gained a writer: an Admin return refund with method `WALLET` credits the buyer's wallet (unique `refund:<returnId>` reference, idempotent). There is still no top-up or pay-from-wallet path.
- **Impact:** Wallet balance can rise from refunds but cannot be topped up or spent yet.
- **Action:** Add a top-up/payment path only with a payment-gateway decision.
- **ID:** KI-011.
- **Fix commit:** dee1916 (wallet refund credit writer).
- **Proof:** Jest + live HTTP smoke at 2026-12-08 run.
- **Verified:** Local, CI (unit). Not verified: Staging, Production; top-up absent.
- **State:** Partially closed; refund credit writer implemented and smoke-verified.

### P3 — KI-012 Account portal not click-through tested
- **Area:** Web/account UI.
- **Evidence:** The new portal, the QR identity panel and the 5-per-row categories grid were verified by TypeScript typecheck, API smoke calls (coupons, wallet arithmetic, orders shape, delete conflict/close) and server-rendered HTML checks. No browser interaction, responsive or screen-reader pass has been recorded.
- **Impact:** Modal, filter and mobile-tile behaviour may still need adjustment at 360/768/1280 px.
- **Action:** Manual pass on sign-in, address modal, order filters, invoice print window and account closure before launch.
- **ID:** KI-012.
- **Fix commit:** c4c6bb7 + c880898 Item 7 account.spec.
- **Proof:** Playwright account.spec 4/4 Local+CI.
- **Verified:** Local, CI (automated). Not verified: manual modal/filter/invoice pass.
- **State:** Partially closed by Item 7: `apps/web/e2e/account.spec.ts` now drives sign-in, profile, role/email/phone display, the security page badges and the signed-out redirect in Chromium (desktop + Pixel 7) through the Storefront & Social E2E workflow. Manual pass on address modal, order filters, invoice print and account closure is still open.

### P3 — KI-013 Social Studio is automated-tested, not UAT-signed-off
- **Area:** Social Studio UI/UX.
- **Evidence:** `apps/web/e2e/social.spec.ts` now drives the real production build in Chromium at desktop, tablet (834×1112) and phone (390×844) widths: seeded feed/explore/reels/creator/search content, the three-way appearance menu painting actual dark surfaces (`#0f1014` canvas, `#1b1d23` cards, light ink) and persisting across reload, comment-sheet scroll lock and Escape, phone tab bar, tablet icon navigation, and removal of dark document hints when leaving Social. Dark-mode contrast was found and fixed here: every `#hex` utility override in `globals.css` was an unescaped selector and had never applied, so dark surfaces kept charcoal text.
- **Impact:** Interaction regressions on these journeys now fail CI. There is still no screen-reader, zoom or real-device pass, and no visual-diff baseline.
- **Action:** Manual pass at 360/768/1280 px with a screen reader, plus visual sign-off, before launch.
- **ID:** KI-013.
- **Fix commit:** dee1916 social.spec + dark-mode fix.
- **Proof:** Playwright social.spec CI desktop/tablet/phone.
- **Verified:** Local, CI (automated). Not verified: SR/real-device/visual diff.
- **State:** Closed for automated coverage; manual accessibility/UAT open.

### P2 — KI-014 Variant selection is not carried into the cart
- **Area:** Storefront/catalogue.
- **Evidence (corrected 2026-12-14):** `CartItem` and `OrderItem` both carry a
  nullable `variantId` (migration `20261201160000_variant_aware_cart_and_orders`
  + `20261201170000_cart_null_variant_uniqueness`), and checkout resolves the
  variant for stock and price. Selecting a variant adds that variant.
- **Impact:** The bag, order lines and stock cannot tell colours or sizes apart; the SKU shown on the PDP is not the SKU ordered.
- **Action:** Legacy rows without a variant stay a re-add (KI-047).
- **ID:** KI-014.
- **Fix commit:** `dee1916` (Freebuff integration carries migrations `20261201160000` and `20261201170000`); variant price override at checkout is KI-045.
- **Proof:** `variant-inventory.e2e.mjs` 18/18 at the 2026-12-08 verification run also covers checkout with a variant; Jest covers variant resolution in `customer-commerce.service.ts`.
- **Verified:** Local, CI (build). Browser click-through of the bag with a variant: Playwright catalog spec covers demo add-to-cart, not variant-in-cart.
- **State:** Closed in code; browser proof of the variant in the bag stays open.

### P2 — KI-015 Variants have no seller or Admin editor, and demo barcodes are placeholders
- **Area:** Catalogue data integrity.
- **Evidence (corrected 2026-12-15):** seller builder edits colour/size/SKU/barcode/price/stock per row, upsert by (productId,colorName,size); seeded barcodes carry EAN-13 check digit (`ecbc811`). Admin now has an editor for any existing listing at `/admin/products/[productId]` (`AdminProductEditor`: shared ProductBuilder variant rows + picture uploader through `/api/admin/products/:id/images/direct/stream`), backed by `GET`/`PATCH /api/admin/products/:id`. Admin edits reuse the seller validation rules (pricing, active category, variant plan, ordered-variant removal refusal), leave the status unchanged (`review` changes status) and write `ProductChangeLog` (actorRole ADMIN) plus `AdminAuditLog` `PRODUCT_UPDATED`. There is still no separate variant-only Admin screen; Admin edits variants in the shared builder.
- **Impact:** Real products needed direct database edits for Admin corrections; this is now handled in the Admin editor. Printed tags are scannable from validated GTINs.
- **Action:** Seller/Admin variant CRUD with SKU uniqueness conflict handling, EAN-13 check-digit validation/generation, and variant-level stock adjustments (done in the builder). Optional later: a compact variant-only stock adjustment screen.
- **ID:** KI-015.
- **Fix commit:** dee1916 seller builder variant rows + ecbc811 GTIN check digit; this branch Admin product editor.
- **Proof:** variant-inventory 18/18 at 2026-12-08; Jest builder upsert; new `apps/api/src/modules/sellers/admin-product-update.spec.ts` 2 tests (Admin edit keeps a live listing APPROVED and writes change + audit rows; a seller content edit still pauses a live listing). Full API Jest 82 suites / 648 tests pass; API `tsc --noEmit` 0; `nest build` 0; web `tsc` 0; web vitest 28/28; `next build` exit 0 with `/admin/products/[productId]` and `/api/admin/products/[id]`. Browser check (Playwright Chromium, `next start`, stub API): the Admin editor rendered product data, uploaded a JPEG picture through the admin stream route (200), and saved a name change through the real ProductBuilder + `PATCH /api/admin/products/p1` (200, success message, updated name kept).
- **Verified:** Local (unit + browser against stub API). Not verified: live request against the real NestJS API + PostgreSQL, separate variant-only Admin screen, Staging, Production.
- **State:** Open only for real API + PostgreSQL verification and UAT; code and stub-browser checks are done.

### P1 — KI-016 Online payment integration unverified against the real gateway
- **Area:** Payments/finance.
- **Evidence:** SSLCommerz hosted checkout now exists (`PaymentAttempt`, `PaymentNotification` IPN inbox, `/payments/sslcommerz/initiate|ipn|orders/:id`, checkout method selection, result pages). It is covered by 29 mocked tests and the migration replays cleanly, but no real sandbox transaction, IPN delivery or validation response has been observed in this environment.
- **Impact:** The code path is exercised only with mocked provider responses, so gateway-side contract drift (field names, response shape, TLS/IP allowlist) would only appear during a real sandbox run.
- **Action:** Run one sandbox payment end to end with merchant credentials and a publicly reachable `ANAN_PUBLIC_API_URL`, then verify PAID order state, duplicate IPN no-op, failure/cancel cancellation and stock restoration.
- **ID:** KI-016.
- **Fix commit:** dee1916 (SSLCommerz hosted checkout foundation).
- **Proof:** 29 mocked tests; migration replay.
- **Verified:** Local, CI (mocked). Not verified: real sandbox/Staging/Production — BLOCKED on credentials + public callback URL.
- **State:** Open; sandbox run BLOCKED on credentials and public callback URL. The Admin review screen for `REVIEW_REQUIRED` now exists (`/admin/payments-review`, approve-as-paid / reject-and-release with audit and stock/coupon/loyalty release); provider refunds and reconciliation are still absent.

### P1 — KI-017 Admin privileged account lifecycle and MFA incomplete
- **Area:** Identity/Admin.
- **Evidence:** Admin/Staff authorization and permission checks exist; secure provisioning, authenticator 2FA, recovery and complete permission-management lifecycle are not verified.
- **Action:** Break-glass bootstrap, MFA, recovery, session/device revocation and audit.
- **ID:** KI-017.
- **Fix commit:** c4c6bb7 fail-closed MFA gate + d5c9d0e RBAC unification.
- **Proof:** restored `item7-hardening.spec.ts` + `admin-bootstrap.spec.ts` (13/13 passing on 2026-12-18); fail-closed MFA gate, break-glass bootstrap locks and RBAC checks; live HTTP 403 no-session.
- **Verified:** Local tests, CI. Not verified: production admin factor enrolment / break-glass run (operator step, see KI-053).
- **State:** Closed in code and tests; production enrolment remains the operator step tracked in KI-053.

### P2 — KI-018 Authentication security is verified on a disposable PostgreSQL, not in a deployed environment
- **Area:** Identity/Auth.
- **Evidence:** Verified on a disposable PostgreSQL 16.16 (all 43 pre-existing migrations replayed, plus `20261201120000_auth_rate_limit_bucket`): OTP verify → session → `/auth/session` → logout → revoked token rejected; expired and malformed tokens rejected; seller sessions require `APPROVED`; seller context is scoped to the session owner; admin context requires ADMIN or an explicit permission; demo sign-in is refused in production by default, fails safe when `ANAN_DEMO_LOGIN` and `DEMO_LOGIN_ENABLED` disagree, and never relabels an account that owns a demo phone. Distributed IP limits (OTP request 10/IP/15 min, OTP verify 20/IP/15 min, demo 10/IP/15 min, phone 6/15 min) are PostgreSQL counters shared by independent Prisma clients; 40 concurrent requests against a limit of 10 yielded exactly 10 allowed with `count = 40` in one row. A real HTTP run of the built API returned `429` with `Retry-After: 640` and a generic message, including when the caller spoofed `X-Forwarded-For`.
- **Impact:** Not verified in a deployed environment: no browser cookie test, no real SMS provider, no load balancer, no multi-host deployment. The web demo bridge now calls the real API demo endpoint and stores an API-issued hashed session in the HttpOnly `anan_session` cookie; logout via `/api/auth/otp/logout` revokes the API session. Verified by browser (authenticated /account render) and curl (login→session→revoke→401). The repository has no password or Google OAuth flow, so password hashing/reset and OIDC validation have no implementation to assess. Per-IP limits are per-address, so a large NAT/campus network can share one budget (configurable via `AUTH_OTP_REQUEST_IP_LIMIT`).
- **Action:** Browser cookie/CSRF test on a staging origin, real SMS provider run, edge-level (WAF/CDN) limits in addition to application limits, and per-account login throttling once password auth exists.
- **ID:** KI-018.
- **Fix commit:** 20261201120000_auth_rate_limit_bucket + disposable-PG proof.
- **Proof:** OTP→session→logout→revoke on PG16.16; 429 Retry-After live HTTP.
- **Verified:** Local. Not verified: deployed browser cookie, real SMS, Staging, Production.
- **State:** Open; integration-verified on a disposable database only.

### P1 — KI-019 Media safety and production storage configuration
- **Area:** Product media/Social Studio.
- **Evidence:** Product image upload foundation verifies object metadata/size but does not by itself prove safe decoded content. Social worker scans/normalizes quarantine media; production S3/IAM/bucket/CDN configuration is not verified.
- **Impact:** A successful upload or processing job does not prove public-delivery safety or human content approval.
- **Action:** Private quarantine and approved origins, least-privilege IAM, decode/re-encode, scanner signature refresh, quotas, orphan/retention cleanup, exact-origin CORS and sandbox S3 security tests.
- **ID:** KI-019.
- **Fix commit:** dee1916 upload foundation only.
- **Proof:** build/Jest only; no sharp/Pillow/ClamAV/EXIF found by grep.
- **Verified:** Local (build). Not verified: Staging S3/IAM/CDN, Production.
- **State:** Open; code foundation exists, operational configuration incomplete.

### P1 — KI-020 Courier tracking is seller/Admin-entered
- **Area:** Shipping.
- **Evidence:** Shipment/tracking records exist; no live carrier adapter or verified carrier webhook.
- **Action:** Provider adapters, signed webhooks, replay protection, event dedupe, retry/DLQ and reconciliation.
- **ID:** KI-020.
- **Fix commit:** dee1916 courier client/providers under modules/delivery.
- **Proof:** build/Jest; no live carrier transaction observed.
- **Verified:** Local, CI (build). Not verified: Staging/Production — no carrier credential.
- **State:** Open; partial.

### P2 — KI-021 Refunds adjust the seller ledger; no provider payout yet
- **Area:** Returns/finance.
- **Evidence:** An Admin-recorded refund now debits the seller's net share from
  the ledger, reverses the commission snapshot proportionally, can post several
  partial refunds per order (reference-scoped unique key), writes a wallet credit
  for `WALLET` refunds and claws back loyalty points. There is still no provider
  refund/void API, no reconciliation feed and no signed provider evidence.
- **Action:** Add a provider refund adapter and reconciliation only with gateway
  credentials.
- **ID:** KI-021.
- **Fix commit:** dee1916 ledger reversal + wallet credit + clawback.
- **Proof:** Jest reversal paths; live HTTP 2026-12-08.
- **Verified:** Local, CI (unit). Not verified: provider refund API, Staging, Production.
- **State:** Ledger side implemented and unit-tested; provider side open.

### P1 — KI-022 Production migration workflow and clean database evidence
- **Area:** Database/CI.
- **Evidence:** Schema/migration drift was resolved on 2026-12-01 by `20261201140000_schema_drift_alignment` plus schema corrections; the migration chain (49 migrations as of 2026-12-08) replays onto an empty PostgreSQL 16.16 (`prisma migrate deploy`, 49/49; re-confirmed 2026-12-08), `migrate status` reports up to date, and both `prisma migrate diff --from-url` and `--from-migrations` return "No difference detected". Details, per-object audit and data-preservation rehearsal are in `docs/database/migration-drift-resolution.md`. CI (`.github/workflows/ci.yml`) now replays the whole chain on an empty `postgres:16-alpine` service, asserts an empty `migrate diff` from the replayed database **and** from `prisma/migrations` with a shadow database, checks `migrate status` and the integrity constraints/indexes. The workflow is documented in `docs/database/migration-workflow.md`. Still outstanding: the migration has **not** been applied to any shared/staging/production database, no backup/restore rehearsal exists, and the local Compose profile still uses `prisma db push` (local-only, documented).
- **Impact:** A database built from migrations matches the Prisma client, and CI now fails on new drift. A production cut is still untested because no restored backup has been migrated.
- **Action:** Rehearse the cut on a restored backup with the pre-flight orphan queries from the drift doc; decide whether the Compose profile should switch to `migrate deploy`; record the first staging/production deploy with its backup identifier.
- **ID:** KI-022.
- **Fix commit:** 20261201140000_schema_drift_alignment + CI empty-db job.
- **Proof:** CI Empty-database migration deploy and backup-restore jobs green on main `5001c15`/`261f97a`; live Supabase production database checked on 2026-12-18: 98/98 Prisma migrations finished, 0 unfinished/rolled back, 178 application tables plus `_prisma_migrations`, RLS enabled on every application table.
- **Verified:** Local, CI, Production database migration state. Not verified: restore rehearsal from a production backup (tracked in KI-001/KI-010).
- **State:** Closed for the current Supabase production database; restore/failover rehearsal remains tracked in KI-001 and KI-010.

### P2 — KI-023 Loyalty lifecycle complete; tier perks are status-only
- **Area:** Customer retention/finance.
- **Evidence:** Earn, redemption spend, cancel refund, refund clawback, 24-month expiry and audited Admin adjustments all run through `LoyaltyService` with one ledger. Expiry is a serializable, advisory-locked sweep (`LoyaltyExpiryWorker`, every 6 h) that expires each `ORDER_EARN` row at most once and never below the balance. `POINT_EXPIRY` rows are visible in the customer ledger. Unit tests cover every movement. Live HTTP smoke verified earn-once, redeem, cancel-refund and clawback; the expiry sweep is unit-tested, not yet run against a large staging dataset.
- **Impact:** Tiers currently grant status only; there is no tier-based earn multiplier or free-shipping perk.
- **Action:** Decide tier perks (earn rate or shipping) before advertising them.
- **ID:** KI-023.
- **Fix commit:** dee1916 LoyaltyService lifecycle.
- **Proof:** Jest all movements; live HTTP earn/redeem/clawback.
- **Verified:** Local, CI (unit/live smoke). Not verified: large staging soak; tier perks absent.
- **State:** Lifecycle implemented; tier perks and a staging soak run open.

### P2 — KI-024 Outbox coverage and PostgreSQL integration tests incomplete
- **Area:** Background processing.
- **Evidence:** The outbox now has schema, transactional enqueue, a `FOR UPDATE SKIP LOCKED` dispatcher with leases, exponential backoff, dead-letter handling, a handler registry, two producers/handlers (`ORDER_PLACED` and `PAYMENT_CONFIRMED`) and Admin inspect/replay routes. `PAYMENT_CONFIRMED` previously dead-lettered because no handler existed; it now writes an idempotent Admin notification. `test/outbox-postgres.mjs` now proves 16 checks against a real PostgreSQL: dedupe enqueue, concurrent `SKIP LOCKED` claims with no double-claim, expired-lease reclaim, stale-owner acknowledgement refusal, dead letters never claimed, rolled-back transactions leaving neither the domain row nor the event, backoff invisibility until `availableAt`, exactly one winner in a racing replay, and handler idempotency under redelivery. A dead-lettered event now also raises exactly one `OUTBOX_DEAD_LETTER` Admin notification (`outbox-dead-letter:<eventId>` dedupe key); the alert write is best-effort and never blocks the dead-letter transition. The integration test also exposed a real race: Prisma `upsert` is read-then-write, so concurrent handlers could fail with P2002; handlers and the alert now go through `upsertByDedupeKey`, which treats a racing duplicate as already-done.
- **Impact:** Delivery is at-least-once only. Do not describe general asynchronous jobs as durable, and do not claim exactly-once delivery or that every side effect is outbox-backed.
- **Action:** Migrate external side effects (SMS/email, courier, payment) one at a time with provider idempotency keys. The PostgreSQL suite runs in CI (`digital-fulfilment` job); confirm it stays green on the merged head. Staging kill (`SIGKILL`) and multi-replica verification remain open (see Digital recovery item).
- **ID:** KI-024.
- **Fix commit:** 30ab0cd dead-letter alerting on dispatcher foundation.
- **Proof:** outbox-postgres.mjs 16/16 Local + CI digital-fulfilment job; `scripts/load/outbox-soak.mjs` measures drain time through `/admin/outbox/run`.
- **Verified:** Local, CI. Not verified: Staging multi-replica, soak result, exactly-once not claimed.
- **State:** Partially resolved; dispatcher, dead-letter alerting, PostgreSQL integration coverage and soak/load tooling implemented. Producer migration and staging crash/multi-replica verification pending.

### P2 — KI-025 CI dependency installation is not frozen
- **Area:** Reproducibility.
- **Evidence:** A `pnpm-lock.yaml` (lockfileVersion 9.0, generated by the pinned pnpm 10.0.0) is now committed and `.github/workflows/ci.yml` installs with `pnpm install --frozen-lockfile`.
- **Action:** Keep the lockfile updated in the same PR that changes dependencies; a frozen install failure means package.json and the lockfile diverged.
- **ID:** KI-025.
- **Fix commit:** lockfile committed; CI pnpm install --frozen-lockfile.
- **Proof:** CI installs frozen green on PR #64 head 3d0f5ff.
- **Verified:** CI. State closed..
- **State:** Closed (frozen installs green in CI since).

### P2 — KI-026 Logout revocation was previously inconsistent (partially resolved 2026-12-02)
- **Area:** Web auth/logout.
- **Evidence:** OTP logout previously cleared the cookie on any upstream response (incl. 5xx) and demo DELETE cleared without revoking. Now both share `apps/web/src/lib/session-revoke.ts`; cookie cleared only on confirmed revocation (2xx or 401); 5xx/network/timeout → 502/503/504 with `retryable: true`, cookie retained. Mobile logout button added to `MobileOverview`. 17 vitest origin/CSRF tests pass; tsc 0; builds pass. 404 is no longer treated as success (may indicate a missing endpoint).
- **Remaining:** Mobile logout not visually verified (cloud preview viewport is desktop-width; mobile layout hidden). Logout on network timeout retains cookie (honest failure + retry path). Failure-scenario UI not exercised against a mock server.
- **ID:** KI-026.
- **Fix commit:** dee1916 session-revoke shared helper.
- **Proof:** 17 vitest origin/CSRF; tsc 0; builds.
- **Verified:** Local, CI (unit). Not verified: mobile visual, mock-server failure UI.
- **State:** Partially resolved; not browser-verified on mobile.

### P2 — KI-027 Critical-flow test coverage not complete
- **Area:** QA.
- **Evidence:** CI now installs Python 3.12 dependencies and runs the `social-ai` and `autopromotion-engine` unittest suites independently. The local HTTP E2E scripts (`digital-commerce`, `promotions`, `digital-advanced`, `store-profile`, `cms-workflow`) are still not part of CI. `promotions` and `cms-workflow` may exhaust the demo-login IP limit after repeated runs unless `AUTH_DEMO_LOGIN_IP_LIMIT` is raised. Broad customer/seller/Admin E2E, PostgreSQL outbox integration, security, load and accessibility suites are not demonstrated.
- **Action:** Add disposable-PostgreSQL integration tests; auth matrix; race/idempotency tests; browser E2E; security/load/accessibility scans.
- **ID:** KI-027.
- **Fix commit:** partial — Python suites in CI; digital scripts in CI job (KI-044).
- **Proof:** CI repository-checks + digital-fulfilment jobs green on main `261f97a`; restored 11 deleted security/race spec files on 2026-12-18: 45 tests pass (32 race/idempotency/atomicity tests + 13 admin MFA/bootstrap tests) and now run in the normal API Jest CI step.
- **Verified:** CI (partial). Not verified: broad E2E/security/load/a11y suites.
- **State:** Partially improved; restored regression coverage is in CI, while broad E2E/load/a11y suites remain open.

### P2 — KI-028 API modules have mixed feature ownership
- **Area:** Architecture/AI parallelism.
- **Evidence:** `apps/api/src/modules/sellers` contains seller and Admin operations; `customers` contains profile, commerce and loyalty workflows.
- **Impact:** Shared module/schema/service edits can conflict.
- **Action:** Follow `agents.md`; extract bounded modules incrementally with contract/regression tests.
- **ID:** KI-028.
- **Fix commit:** none yet — ownership map documented only.
- **Proof:** docs only.
- **Verified:** Local (docs). Not verified: refactor with contract tests.
- **State:** Open; ownership map documented.

### P2 — KI-029 Social Studio Trust & Safety operations incomplete
- **Area:** User-generated content.
- **Evidence:** Creator posts, reporting, blocking and moderation UI/API foundations exist. Batch-7 slice 3 (local, not deployed) added the ops code: priority/SLA queue triage with status/reason filters, reason-required decisions, dual audit trail, reporter/creator notifications, suspend safety (no ADMIN/STAFF targets, session revocation) and hardened appeal intake + creator appeal UI. Age assurance, evidence-retention policy, escalation/staffing and full operational controls are still not verified.
- **Impact:** Do not enable 18+ or claim public UGC safety operations are launch-ready.
- **Action:** Keep 18+ disabled; implement age assurance, evidence retention, abuse escalation, staffed moderation and audited policies; add a suspended-account appeal channel.
- **ID:** KI-029.
- **Fix commit:** dee1916 moderation/report/block foundations; batch-7 slice 3 ops code (local branch `fix/incomplete-bugs-batch-7`).
- **Proof:** social.spec.ts automated journeys in CI; `social-moderation-ops.spec.ts` 15/15 + local admin queue screenshot (batch-7 slice 3).
- **Verified:** Local (unit + local-stack UI). Not verified: age assurance/retention/staffing ops, production deploy, UAT.
- **State:** Open; code substantially complete, operations pending.

### P2 — KI-030 Product media workflow and SEO configuration need production validation
- **Area:** Catalog/media/SEO.
- **Evidence:** Product media needs full safe processing and gallery workflow verification. SEO canonical domain/locale URLs must be checked against an owned production domain; current domain ownership is not verified.
- **Action:** Complete seller product-media workflow, gallery controls, owned domain, localized URLs, sitemap/robots/structured-data checks.
- **ID:** KI-030.
- **Fix commit:** none yet — production domain not owned.
- **Proof:** build only.
- **Verified:** Local (build). Not verified: Staging/Production domain, sitemap/robots.
- **State:** Open.

### P2 — KI-031 Social reels metrics and Instagram-style UI need operational review
- **Area:** Social Studio UI/metrics.
- **Evidence:** Views are counted per play and shares per share action; neither is unique reach and reloads can inflate views. Trending ranking is recomputed per request over a bounded 30-day window, not a personalized recommendation model. The feed, Reels, Explore, post detail, creator profile, search and Saved/Notifications states now run in `apps/web/e2e/social.spec.ts` against the production build in Chromium on desktop and phone viewports; accessibility and real-device review are still missing.
- **Impact:** Do not report views as reach or impressions, and do not treat the UI as UAT-approved or accessibility-audited.
- **Action:** Add unique-view design with privacy review, precomputed trending if volume grows, and a screen-reader/real-device pass before launch.
- **ID:** KI-031.
- **Fix commit:** dee1916 metrics foundations.
- **Proof:** social.spec.ts in CI (desktop+phone).
- **Verified:** Local, CI (automated). Not verified: screen reader/real device; views≠reach.
- **State:** Open; implementation present, verification partial.

### P2 — KI-032 Brand v2 restyle and category hierarchy are not click-through verified
- **Area:** Storefront/Social UI, catalogue hierarchy.
- **Evidence:** The Playwright suite (84 passing checks, 2 intentional skips) runs against `next build` + `next start`, not `next dev`: home rails and self-scrolling category rail, category tiles, listing search/sort/filters, pagination, deals, PDP variants and demo add-to-cart on desktop and Pixel 7. The API tree/filter contract is exercised against local PostgreSQL (`/catalog/categories` returns the depth-first tree with aggregated counts). No screenshot-diff baseline and no screen-reader pass exist, so hover mega menus, the mobile drawer and swipe gallery remain manually unverified.
- **Impact:** Do not report the redesign as visually approved or accessibility-audited. Do not claim the migration is deployed anywhere beyond the local dev database.
- **Action:** Browser review at mobile/tablet/desktop widths, keyboard and reduced-motion pass, then visual sign-off before launch.
- **ID:** KI-032.
- **Fix commit:** dee1916 Playwright suite.
- **Proof:** 84 checks/2 skips at 2026-12-08; catalog+account specs in CI.
- **Verified:** Local, CI (automated). Not verified: screenshot diff, screen reader, mobile drawer/swipe gallery manual.
- **State:** Open; implementation present, verification partial.

### P2 — KI-033 No Admin UI for the category tree
- **Area:** Catalogue administration.
- **Evidence:** `Category` supports `parentId`/`sortOrder`. An Admin CRUD endpoint exists
  (`apps/api/src/modules/categories/categories.controller.ts`: create, update, archive,
  restore, move, delete) and an Admin screen exists (`apps/web/src/components/admin-categories.tsx`,
  `/admin/(console)/categories`). Cycle prevention and product-count guardrails are code
  behaviour, not yet proven by a dedicated Admin-category test.
- **Impact:** Operations cannot reorganise the catalogue without a developer.
- **Action:** Add a browser click-through and guardrail test for the Admin category screen.
- **ID:** KI-033.
- **Fix commit:** `dee1916` (Freebuff integration added the controller and the screen).
- **Proof:** API + web typecheck and builds; `api.spec.ts` covers the public tree only. No Admin-category click-through proof exists.
- **Verified:** Local (build/typecheck only). Not verified: browser click-through, Staging, Production.
- **State:** Code closed; browser verification open.
- **Updated (2026-12-20):** Admin list now also supports search by English/Bangla
  name or slug, filters by parent, level and status (active/inactive/archived),
  sorting by name, product count or sort order with direction, 20-row pagination,
  and bulk reorder via `PATCH /admin/categories/reorder` (ids in the desired
  order). Bulk activate/deactivate/archive (`POST /admin/categories/bulk`) and
  the impact preview (`GET /admin/categories/:id/impact`) exist. API
  `tsc --noEmit`, `nest build`, web `tsc --noEmit` and `next build` pass.
  Still no dedicated Admin-category Jest/Playwright test.
- **Updated (2026-12-20, version history):** added `CategoryVersion` model
  (migration `20261220180000_category_version_history`), snapshot recording on
  every category mutation, `GET /admin/categories/:id/versions`,
  `POST /admin/categories/:id/versions/:version/restore`, and a History modal
  with Restore. Safety: row lock on version allocation, snapshot sanitization,
  archived/inactive cascade on restore. Tests: `categories-version.spec.ts`
  12/12 pass with an in-memory Prisma fake. Still not verified: migration
  replay on a real database, browser click-through, real PostgreSQL
  concurrency.

### P2 — KI-034 Capability registry covers only part of the platform's public claims
- **Area:** Platform policy copy.
- **Evidence:** 25 capabilities are seeded, but only 11 have a consumer: five on the product page, the four payment rows at checkout, and five on the Seller Centre dashboard (two overlap). The help centre, membership loyalty copy, Social Studio pages and home/footer trust copy still hardcode acceptance, return-window, loyalty, media and payment rules. Support targets and launch phases render from their own tables rather than the `support.sla` and `launch.path` rows.
- **Impact:** The registry looks like a platform-wide source of truth while an Admin status change reaches only the integrated surfaces. Readers of the uncovered pages can be told something the ledger contradicts.
- **Action:** Wire the listed surfaces to their keys, or remove the unconsumed rows, before the registry is described as the single source of truth. Treat the [coverage map](docs/platform/capability-registry.md#coverage-map) as the accurate scope until then.
- **ID:** KI-034.
- **Fix commit:** none yet — coverage map is the accurate scope.
- **Proof:** docs/platform/capability-registry.md coverage map.
- **Verified:** Local (docs). Not verified: wired surfaces beyond 11/25.
- **State:** Open.

### P2 — KI-035 Platform status can be changed without implementing the feature
- **Area:** Admin platform readiness.
- **Evidence:** `PATCH /admin/platform/capabilities/:key` changes the public status and summary, and the surfaces listed in [the coverage map](docs/platform/capability-registry.md#coverage-map) read the affected rows. Only the `AdminAuditLog` records the change; there is no approval workflow or automatic check that the underlying code exists.
- **Impact:** An Admin could mark a planned payment or payout as live, and the product page, checkout or Seller Centre would immediately repeat the claim. Copy on surfaces outside the coverage map does not change, so the ledger and the UI can disagree.
- **Action:** Keep policy edits with release sign-off, add a code-backed verification checklist per capability before beta, and review the audit log during QA.
- **ID:** KI-035.
- **Fix commit:** c8c2079 Item 6 capability verification (409 without evidence).
- **Proof:** Jest verification paths; live HTTP sslcommerz LIVE refused 409.
- **Verified:** Local, CI. Not verified: real provider LIVE claim (credentials).
- **State:** Open (partially mitigated 2026-12-13: `GET /admin/platform` now returns a per-capability `verification` result from live sources — payment gateway availability, courier credentials, digital supplier env, Meta config — and `PATCH` refuses a LIVE claim with ConflictException (409) when the check fails. HTTP proof: sslcommerz LIVE refused 409 in an unconfigured environment. Provider credentials are still required before any payment/courier row can honestly be LIVE.).

### P3 — KI-036 New console shells are not click-through tested
- **Area:** Admin console and Seller Centre UI.
- **Evidence:** `tsc --noEmit` and `next build` pass for the new workspace shell, route groups, drawer and sign-in layouts, but no browser interaction (drawer, active nav, sign-out, mobile widths) was recorded.
- **Impact:** A visual or focus regression could reach review unnoticed.
- **Action:** Sign in as demo Admin and Seller and walk the sidebar, mobile drawer and one order action per role before merging.
- **ID:** KI-036.
- **Fix commit:** none yet — shells built, click-through pending.
- **Proof:** tsc + next build only.
- **Verified:** Local (build). Not verified: browser drawer/nav/sign-out, Staging.
- **State:** Open.

### P2 — KI-037 Store profile system is a first release with deferred commerce controls
- **Area:** Seller storefronts.
- **Evidence:** Profile, public storefront, policies, verification, collections, announcements, replies, follows and Admin management are implemented and pass the local 22-check HTTP E2E. Seller store campaigns, seller-side digital authoring, follower notification limits/unsubscribe, product-view analytics, custom domains and a drag-and-drop builder are absent. The storefront data fetch revalidates every 60 seconds, so seller edits are not immediate.
- **Impact:** Do not describe the store system as a complete storefront platform. A seller cannot yet launch a store-scoped promotion or create a digital product, and customers receive no follow notifications.
- **Action:** Implement the deferred seller campaign and digital-authoring paths through the existing pricing and digital modules, then add notification preferences with frequency caps. Browser and visual review of `/seller/store`, `/admin/stores` and `/stores/<slug>` is still required.
- **ID:** KI-037.
- **Fix commit:** dee1916 store profile first release.
- **Proof:** store-profile.e2e.mjs 22/22 Local.
- **Verified:** Local. Not verified: browser visual, campaigns/digital authoring/notifications/analytics/custom domains.
- **State:** Open; implementation present for the first release, verification partial.

### P1 — KI-038 Seller settlement records external transfers but does not move money
- **Area:** Seller finance and payouts.
- **Evidence:** Delivered-order ledger, hold, payout request and Admin approve/reject/mark-paid are implemented and exercised locally. `SellerPayout.payoutReference` is entered by Admin after an external transfer; there is no bKash disbursement, bank API, signed provider callback or reconciliation. Commission policy is now explicit: seller-funded discounts lower the base, platform-funded discounts are added back, and Admin sets a platform default plus per-store rates with a change trail (`/admin/commission`). Commission is snapshotted on `SellerOrder`; refunds reverse the seller net share including proportional commission.
- **Impact:** A Seller can see and request a balance, but ANAN cannot pay it automatically. Do not describe payouts as automated or production-ready.
- **Action:** Decide commission/reimbursement policy, integrate a disbursement provider with signed callbacks, add negative-balance and dispute-hold handling, then add duplicate-delivery/refund and concurrent-payout tests plus browser UAT.
- **ID:** KI-038.
- **Fix commit:** dee1916 ledger/hold/request/approve/mark-paid.
- **Proof:** Local exercised; commission snapshot + refund reversal in code.
- **Verified:** Local, CI (unit). Not verified: disbursement provider, Staging, Production.
- **State:** Open; implementation present, providers and browser verification absent.

### P2 — KI-039 Product approval states are collapsed compared with the full publishing model
- **Area:** Seller Product Studio / Admin review.
- **Evidence:** `ProductStatus` has `DRAFT`, `PENDING_APPROVAL`, `APPROVED`, `CHANGES_REQUESTED`, `REJECTED`, `SUSPENDED` and `ARCHIVED`. `APPROVED` is also the public/live state, so there is no separate `PUBLISHED` state, no Admin "start review" claim (`UNDER_REVIEW`), no scheduled publishing and no bulk approval. `CHANGES_REQUESTED` and revision history were added and verified by HTTP.
- **Impact:** The mandatory no-approval-no-publishing rule is enforced, but the dashboard cannot show the finer pending vs actively-reviewing distinction from the product brief, nor schedule a release.
- **Action:** Add an explicit review-claim state/assignee, separate approved from published if release control is needed, then add scheduled publishing and bulk review with per-item audit.
- **ID:** KI-039.
- **Fix commit:** dee1916 ProductStatus model (APPROVED=live by design).
- **Proof:** HTTP verified CHANGES_REQUESTED + revision history.
- **Verified:** Local. Not verified: UNDER_REVIEW/scheduled/bulk approval (not built).
- **State:** Open by design; current approved-means-published mapping is documented.

### P1 — KI-040 A paid digital provider item can stall in `PROCESSING`
- **Area:** Digital commerce/delivery durability.
- **Evidence (corrected 2026-12-14):** the claim/lease is implemented.
  `digital-fulfillment.service.ts` claims with `claimOwner`/`claimExpiresAt`
  (lease seconds by env), and `recoverExpiredClaims()` sweeps expired `PROCESSING`
  rows back to `FAILED` or `MANUAL_REVIEW` (when the supplier may already have
  delivered). `DigitalRetryWorker.tick()` runs the recovery sweep; one bad row no
  longer blocks the rest (`0b34b75`). What is not proven is a real process kill
  (`SIGKILL`) during a supplier call — see KI-005.
- **Impact:** A customer who paid can be left without delivery until an operator
  inspects the order by hand. No duplicate-supplier-call protection is lost, but
  the retry guarantee does not cover a crash mid-call.
- **Action:** Staging `SIGKILL` drill (tracked as KI-005).
- **ID:** KI-040.
- **Fix commit:** `73b0065` (Phase 6) + `0b34b75` (per-candidate isolation, alert, admin release route).
- **Proof:** `digital-recovery.e2e.mjs` 18/18 (expired-claim recovery, admin alert, operator release) — Local and CI.
- **Verified:** Local, CI. Not verified: Staging (real kill), Production.
- **State:** Closed in code; the real-kill staging drill stays open under KI-005.

### P2 — KI-041 Auto-promotion service is not connected (caption assistant is wired)
- **Area:** Creator Studio/growth.
- **Evidence (corrected 2026-12-14):** caption assistant IS wired — `POST /social/creators/me/assistant/caption`, advisory-only fail-closed client (`fa85052`, `d5c9d0e`). `services/autopromotion-engine` remains standalone with no client; only `services/social-media-worker` is also called from the API.
- **Impact:** Do not describe Creator Studio caption/hashtag/auto-promotion
  features as implemented; the code exists but no user can reach it.
- **Action:** Add an authenticated server-side client with per-user quota and a
  provider key, wire it into post composition behind a capability flag, add
  moderation for generated text, and run both Python suites in CI.
- **ID:** KI-041.
- **Fix commit:** fa85052 + d5c9d0e caption assistant wiring (autopromotion still standalone).
- **Proof:** Jest + live HTTP at wiring round; Python suites in CI.
- **Verified:** Local, CI. Not verified: Staging provider key; auto-promotion integration absent.
- **State:** Open; services exist, integration missing.

### P2 — KI-042 Social commerce records no attribution
- **Area:** Social commerce/creator earnings.
- **Evidence (corrected 2026-12-14):** clicks ARE recorded.
  `POST /social/posts/:id/products/:productId/click` (`recordProductClick`) checks
  the tag, increments `productClickCount` and writes a `SocialProductClick` row;
  creator totals count clicks (`social-studio.service.ts:1066`), and
  `SocialFeedEvent` is written for publish/moderation events. What is still
  missing: `Order`/`OrderItem` carry no creator or post reference, so a click
  cannot be credited to a sale.
- **Impact:** A creator cannot be credited for a sale, so affiliate payouts and
  "creator revenue" reporting cannot be built on the current data.
- **Action:** Carry an attribution token into checkout, persist it on the order, and
  define the commission rule before any creator payout is promised.
- **Progress (2026-12-28, batch-6 slice 2, local only):** token carried into
  checkout and persisted as `SocialSaleAttribution` (hashed single-use click
  token, validated in the order transaction, invalid token never blocks
  purchase, duplicate checkout cannot double-record); admin list + tab
  (SOCIAL_MODERATION). Commission is config-gated OFF
  (`SOCIAL_CREATOR_COMMISSION_ENABLED`/`SOCIAL_CREATOR_COMMISSION_RATE_BPS`,
  default false/0) and recorded only as `RECORDED_NOT_PAYABLE` when enabled.
  Still open: owner must decide commission rate/eligibility and payout route
  before any creator earning is promised; migration
  `20270116000000_social_sale_attribution` not replayed on a real DB or
  deployed.
- **ID:** KI-042.
- **Fix commit:** `dee1916` (Freebuff integration carries `recordProductClick` and the click/feed writers).
- **Proof:** Playwright `social.spec.ts` drives the tagged-product journeys in CI; Jest covers the studio service.
- **Verified:** Local, CI (automated). Not verified: order-level credit (not implemented).
- **State:** Partially closed — click recording and sale attribution are in code (local, undeployed); creator commission rules/payout stay open pending owner decision.

### P2 — KI-043 Admin RBAC is role-only outside the digital module
- **Area:** Authorization.
- **Evidence:** `AdminPermission` is read only by `digital-auth.ts`
  (`DIGITAL_MANAGE`). `admin-products`, `admin-membership`,
  `admin-notifications`, `admin-seller-applications` and `product-images`
  services compare `session.user.role !== "ADMIN"` directly, so a `STAFF` user
  cannot be granted a narrow Admin scope there, and no staff 2FA exists.
- **Impact:** Staff access is all-or-nothing: the only way to let a staff member
  review products is to make them a full Admin.
- **Action:** Introduce one shared Admin guard that checks a permission key per
  route, backfill grants for existing Admins, and add 2FA before staff accounts
  are issued.
- **ID:** KI-043.
- **Fix commit:** d5c9d0e PR #62 RBAC unification, merged.
- **Proof:** Jest 52 suites/486 tests; live HTTP allowed/refused.
- **Verified:** Local, CI. Not verified: seeded real STAFF in PG (Jest mocks only).
- **State:** Closed in code (2026-12-13, uncommitted on this branch) — fixed
  by the central `AdminAccessService` guard in `apps/api/src/modules/auth/`;
  every admin service now resolves its actor there through `anyAdmin` /
  `require` / `anyOf`, service-private session+permission lookups are gone,
  and pre-existing legacy rows (`PRODUCT_REVIEW`, `PLATFORM_WRITE`,
  `CMS_PUBLISH`, …) keep working via `LEGACY_PERMISSION_ALIASES`. ADMIN and
  super-admin accounts keep full console access with no rows; a STAFF account
  needs the canonical row. CMS `canManage`/`canReview`/`canPublish` now derive
  from the one `content:manage` permission (the publish-only nuance of the old
  three flags is dropped). Full API Jest is 52 suites / 485 tests green,
  `nest build` and `tsc --noEmit` pass, and live HTTP on the rebuilt API
  proves the allowed/refused paths (demo ADMIN with no rows → 200 on
  `/admin/payments/review`, `/cms/admin/overview`, `/admin/platform`;
  CUSTOMER and missing token → 401). Not yet proven: a real STAFF account in
  PostgreSQL (only Jest-level mocks, no seeded STAFF exists) and a green CI
  run on the exact head — both are the next evidence step, not a code gap.
  Backfill of grants is unnecessary because ADMIN/super-admin pass with no
  rows; add 2FA is already enforced by the separate MFA increment.

### P3 — KI-044 The advanced digital E2E still is not part of CI
- **Area:** QA.
- **Evidence:** `digital-advanced.e2e.mjs` now fails fast (exit 2) when the API
  under test has no `mock` provider adapter, and passes 29/29 with it, but CI
  still does not start the API + mock supplier, so a regression in the provider
  delivery, retry or authorization contract is only caught manually.
- **Action:** Add a CI job that boots the API on a disposable PostgreSQL with the
  documented `DIGITAL_PROVIDER_*` env, runs the five E2E scripts, and fails on a
  non-zero exit (2 counts as blocked, not as a pass).
- **ID:** KI-044.
- **Fix commit:** 73b0065 CI digital-fulfilment job; green PR #64 head 3d0f5ff.
- **Proof:** digital-advanced 29 + recovery 18 + outbox 16 in CI.
- **Verified:** CI. State closed..
- **State:** Closed — CI `digital-fulfilment` job green on PR #64 head `3d0f5ff`.

## Resolved (2026-12-01, advanced E2E repair and feature audit)

- **P2 — `digital-advanced.e2e.mjs` reported 6 misleading failures.** Root cause
  was the API under test being started without `DIGITAL_PROVIDER_MOCK_URL`, so
  the engine correctly parked every provider item in `MANUAL_REVIEW`. Proven on a
  disposable PostgreSQL 16.16: 15/22 without the adapter, then 22/22 with it on
  the same build and database. The script now verifies the adapter precondition,
  prints the exact restart command and exits 2 instead of a cascade of failures.
  The mock supplier additionally simulates an unanswered request and a hard
  outage; the suite is now 29 checks and covers provider timeout and recovery,
  retry exhaustion to review, operator retry, deduplicated delivery and the
  401-vs-403 authorization contract. `digital-commerce` 26/26, `promotions` 24/24,
  `cms-workflow` 8/8, Jest 50/50, `tsc`, `nest build`, `next build` and
  `prisma validate` still pass.

## Resolved (2026-12-01, schema-drift follow-up review)

- **P1 — CMS approve/publish wrote a renamed column.** `cms.service.ts` built the
  update payload as a dynamic record, so writing `approvedByUserId` after
  `20261201140000_schema_drift_alignment` renamed it to `approvedById` compiled but
  failed at runtime for pages, banners, sections, campaigns, blog posts and
  announcements. `CmsHeroSlide`, which kept the old name, would have broken under a
  blanket rename. Fixed per entity; pinned by `apps/api/src/modules/cms/cms.service.spec.ts`
  and exercised end to end by `apps/api/test/cms-workflow.e2e.mjs` (8/8: page
  submit → approve → publish, hero approve, public home), with the stored
  `approvedById` / `approvedByUserId` values read back from PostgreSQL.
- **P2 — `prisma db seed` failed on a fresh database.** `seed-all.ts` imports
  `seed.ts`, whose top-level `main()` started a second concurrent pass that raced on
  the `CategoryAttributeOption(attributeId, value)` unique index. `seed.ts` now
  self-runs only as the entry point; the full seed completed on an empty database
  and the API could be started from it.
- **P3 — `DigitalOrder.promoCode` had no writer.** The digital checkout now stores
  the applied code and the order view returns it; `promotions.e2e.mjs` passes 24/24
  and the stored rows match the quoted discounts.

Open, unchanged by the follow-up: the CMS tables have no index on the new
`approvedById` columns (fine at current content volume), the corrective migration
has not run on a shared database, and no browser/browser-cookie verification exists.

### KI-045 RESOLVED — Variant price override is applied at checkout
- **Area:** Catalogue/cart/checkout.
- **Evidence:** `ProductVariant.pricePaisa` exists in the schema but checkout still prices on `Product.pricePaisa`; the PDP does not expose a variant price.
- **Impact:** A variant with a different selling price cannot be charged correctly until the PDP and cart send the variant price.
- **Action:** Expose `pricePaisa` on `ProductVariant` in the PDP and apply it as the line unit price in cart/checkout when set.
- **ID:** KI-045.
- **Proof:** `customer-commerce.service.ts` prices every line as `variant?.pricePaisa ?? product.pricePaisa` (quote at line 140, checkout at line 395).
- **Verified:** Local, CI (build + Jest). Not verified: browser price display for a variant override, Staging, Production.
- **State:** Closed in code. This heading already said RESOLVED while the old State line said Open; both now agree.

### P2 — KI-046 Web customer cart/checkout proxies (resolved in this increment)
- **Area:** Storefront/web.
- **Evidence:** `apps/web/src/app/api/account/[...path]/route.ts` now forwards to the real NestJS API with an explicit route/method allowlist, Bearer token from the HttpOnly `anan_session` cookie, CSRF origin checks, no-store headers and `variantId` query/body forwarding. Mock demo tokens are rejected (API session validation); real OTP/API-demo sessions work. Verified by curl: cart GET 200, anonymous 401, cross-origin mutation 403, method-not-allowed 404, backend errors propagated.
- **Impact:** Browser add-to-cart/checkout can now reach the real API. The web demo-login bridge still issues stateless mock tokens that the API cannot validate, so demo-mode cart calls remain limited to development accounts signed in via the API demo endpoint; production uses OTP sessions.
- **ID:** KI-046.
- **Fix commit:** `4643d48` (shared trusted-origin helper in the account proxy) on top of the proxy increment.
- **Proof:** curl checks (cart GET 200, anonymous 401, cross-origin mutation 403, method-not-allowed 404); Playwright checkout spec drives the real proxy in CI.
- **Verified:** Local, CI. Demo-mode mock tokens stay limited to development (documented).
- **State:** Closed for real sessions.

### P2 — KI-047 Legacy cart/order lines without variant identity
- **Area:** Data compatibility.
- **Evidence:** Historical `CartItem`/`OrderItem` rows have null `variantId` and no variant snapshot. `resolveVariant()` rejects variant-less lines on variant products, so those shoppers are asked to remove and re-add the item.
- **Impact:** Existing baskets for newly variant-enabled products need a re-add; historical orders remain readable as legacy non-variant lines.
- **ID:** KI-047.
- **Fix commit:** 20261201160000 variant-aware cart/orders (legacy rows stay NULL by design).
- **Proof:** variant-inventory 18/18 at 2026-12-08 run.
- **Verified:** Local, CI (build). Not verified: data rewrite (none performed).
- **State:** Open; documented limitation, no data rewrite performed.

### P3 — KI-048 Digital recovery transaction timeout sensitivity
- **Area:** Digital commerce/worker.
- **Evidence:** `recoverExpiredClaims()` and `recompute()` run inside Prisma interactive transactions; under load the default 5s timeout expired (9310ms observed locally) and left the order in `QUEUED` while the item was `MANUAL_REVIEW`. Timeouts raised to 30s.
- **Impact:** If recovery work grows, recompute may still need batching or a separate job.
- **Action:** Monitor; split recompute into a follow-up if it exceeds 30s.
- **ID:** KI-048.
- **Fix commit:** timeout raised to 30s in dee1916 lineage.
- **Proof:** Local observation 9310ms timeout before fix.
- **Verified:** Local. Not verified: load-scale recompute; monitor.
- **State:** Mitigated; keep under observation.

## Verification run — 2026-12-08 (local, disposable PostgreSQL)

Scope: clean install from `pnpm-lock.yaml`, empty PostgreSQL 16.16, full migration chain,
seed, the built NestJS API and the Next.js dev server. Results:

- `pnpm install --frozen-lockfile`: 0 (904 packages).
- `prisma validate`, `prisma migrate deploy` 49/49, `migrate status` up to date, `migrate diff --from-url`
  "No difference detected".
- `prisma db seed` (seed-all.ts → seedCatalog): 4 approved stores, 30 approved products with images/variants (see KI-049 correction). The 2026-12-08 note of 0 products is superseded.
- `@anan/api` Jest: 12 suites / 79 tests pass; the separate `test:auth` (26 `node:test` checks) and
  `test:auth:integration` (9 checks against the disposable PostgreSQL) suites also pass. `@anan/web`
  Vitest 17/17; `tsc --noEmit` 0 errors in both apps; `next build` succeeds; storefront `eslint` 0 errors.
- Python: social-media-worker 17, social-ai 10, autopromotion-engine 12 — all pass.
- HTTP E2E against the built API and real PostgreSQL: store-profile 22/22, variant-inventory 18/18,
  promotions 24/24, cms-workflow 8/8, digital-commerce 26/26, digital-advanced 29/29,
  digital-recovery 17/17 (144 checks). The three digital suites need `DIGITAL_CODE_SECRET` and
  `DIGITAL_PROVIDER_MOCK_URL=http://127.0.0.1:4555/fulfill` on the API under test, and a demo-login
  rate limit high enough for repeated runs.
- Auth boundary smoke: anonymous 401 on `/customers/me`, `/sellers/me/store` and `/admin/*`; a customer
  token is refused on admin/seller routes (401/403); an admin token gets 200 on `/admin/*` and 401 on
  `/customers/me`; a foreign-origin CORS preflight returns no `Access-Control-Allow-Origin`. Helmet
  headers (CSP, HSTS, nosniff, frame options, no-referrer) are present.
- Storefront smoke: 18 representative routes return 200 and 126 internal links gathered from seven
  pages all resolve.
- Not covered by this run: browser interaction, mobile widths, screen readers, real SMS/payment/courier
  providers, Docker (no daemon in the verification environment), production deployment, and the social
  posting/moderation flows (no automated suite exists for them).

## Resolved (2026-12-08, repository and pipeline review)

- **P1 — CI ran zero API unit tests.** `.github/workflows/ci.yml` called
  `pnpm --filter @anan/api test -- --runInBand`. pnpm forwarded a literal `--`, Jest treated it as a
  test-path pattern, matched nothing, and `--passWithNoTests` turned that into a green step — so the
  "Run API unit tests" job proved nothing. The workflow now runs
  `pnpm --filter @anan/api exec jest --runInBand`, the API `test` script no longer uses
  `--passWithNoTests`, and the real suite is 12 suites / 79 tests.
- **P3 — A tracked `apps/web/package-lock.json` sat inside a pnpm workspace.** It made Next.js infer
  multiple lockfiles and invited a diverging `npm install`; removed.
- **P3 — Root `pnpm lint` exited 1.** `apps/api` declared `eslint .` without an ESLint dependency or a
  config file, so `pnpm -r lint` always failed. The API has no lint configuration; root `lint` now runs
  the storefront (which has `eslint.config.js`), and API quality is covered by `typecheck`, Jest and the
  HTTP E2E suites. Adding ESLint to the API remains a choice, not a hidden failure.
- **P3 — Python bytecode was untracked noise.** `.gitignore` now ignores `__pycache__/`, `*.py[cod]` and
  `.pytest_cache/`.

## Open after the 2026-12-08 review

### P2 — KI-049 A fresh seed has no demo catalogue
- **Area:** Local development/seed data.
- **Evidence (corrected 2026-12-14):** `prisma db seed` runs `seed-all.ts`, which calls
  `seedCatalog()` (`apps/api/prisma/seed-catalog.ts`) and upserts the demo catalogue:
  4 approved stores, 30 approved products with images and variants, category artwork for the
  nine mother categories (`seed-catalog.ts:5-8`, `prisma.product.upsert` at line 1178). The old
  `seed.ts`-only path (0 products) is no longer the configured seed.
- **Impact:** A developer following `README.md` gets an empty shop; the catalogue documentation
  overstates what the seed provides.
- **Action:** Add a deterministic demo catalogue (demo seller, approved products with images placed in
  seeded categories) or correct the docs to state that the seed creates no products.
- **ID:** KI-049.
- **Fix commit:** `dee1916` (Freebuff integration added `seed-catalog.ts` and wired `seed-all.ts`).
- **Evidence (updated 2026-12-18):** demo seed files (`seed.ts`, `seed-all.ts`, `seed-catalog.ts`, `seed-digital.ts`, `seed-social.ts`, `seed-admin.ts`) were removed in commit `8ba7798` with the demo/test data cleanup. Production is intentionally empty (0 products/categories/users), and active docs no longer tell developers to run a removed seed command.
- **Proof:** `apps/api/prisma` contains only schema, migrations, `seed-cms.ts` and `seed-promotions.ts`; updated active docs (`docs/authentication/admin-provisioning.md`, `docs/auth/customer-otp.md`, `apps/api/README.md`, `docs/digital/digital-commerce-engine.md`, `docs/catalog/category-hierarchy.md`, `docs/platform/capability-registry.md`) describe Admin/CLI provisioning instead.
- **Verified:** Local docs/code inspection; live Supabase tables are empty as expected.
- **State:** Closed — demo seed removed intentionally; stale seed instructions fixed.

### P3 — KI-050 The digital E2E scripts misreport demo-login rate limiting
- **Area:** QA tooling.
- **Evidence:** `digital-advanced.e2e.mjs` and `digital-recovery.e2e.mjs` authenticate three demo roles,
  then read `adapters` from `GET /admin/digital/suppliers`. With the default
  `AUTH_DEMO_LOGIN_IP_LIMIT=10` per 15 minutes, a few sequential suite runs exhaust the budget, the login
  helper yields no token, that request returns 401, and the scripts print
  "BLOCKED: no provider adapter named \"mock\" is configured". The same API and build passed 29/29 and
  17/17 once the limit was raised, which proves the provider adapter was configured all along.
- **Impact:** A misleading diagnosis: the operator is sent to provider configuration when the real cause
  is auth throttling.
- **Action:** Assert that each demo login returned a session token and exit 2 with that reason before
  checking adapters; document raising `AUTH_DEMO_LOGIN_IP_LIMIT` for repeated local runs.
- **ID:** KI-050.
- **Fix commit:** none yet — scripts unchanged.
- **Proof:** same scripts passed 29/29 and 18/18 once the limit was raised (proved the misreport).
- **Verified:** Local; scripts no longer exist.
- **State:** Obsolete/closed — `digital-advanced.e2e.mjs` and `digital-recovery.e2e.mjs` and demo login were removed in `8ba7798`; CI digital job no longer calls them.

### P2 — KI-051 No real BulkSMSBD transaction observed
- **Area:** Authentication/SMS delivery.
- **Evidence:** `OtpDeliveryService` posts the documented BulkSMSBD form over HTTPS and is covered by
  21 unit cases plus an end-to-end run against a local fake gateway (`202` accepted, `1007` rejected,
  challenge removed, `providerStatus` written). No request has reached `bulksmsbd.net` from this
  repository, because no real API key or approved Sender ID exists here.
- **Impact:** Contract drift (field names, response body, IP allowlist, Bengali masking) would appear
  only on the first real send.
- **Action:** Set a rotated `BULKSMSBD_API_KEY` and `BULKSMSBD_SENDER_ID` as API secrets,
  `OTP_PROVIDER=bulksmsbd`, then send one code to an authorised number and watch the log for
  `reason":"provider-rejected"`.
- **ID:** KI-051.
- **Fix commit:** none yet — no live BulkSMSBD credential.
- **Proof:** 21 unit cases + fake gateway e2e (202 accepted, 1007 rejected).
- **Verified:** Local (fake). Not verified: real BulkSMSBD transaction, Staging, Production.
- **State:** Open; provider code verified against a fake gateway only.

### P2 — KI-052 Seeded demo accounts store local phone numbers, not E.164
- **Area:** Authentication/data integrity.
- **Evidence:** `prisma/seed.ts` writes `01700000000/1/2`, while OTP-created accounts store
  `+88017…`. `OtpService` now normalises to E.164 for challenges and looks up both shapes, so admin and
  seller OTP login works for the seeded numbers. The database still holds two rows for the same person
  if an OTP sign-up used a seeded number before this fix.
- **Impact:** Existing duplicate rows keep separate sessions and history; a unique phone constraint
  cannot be added until data is merged.
- **Action:** One-off data merge to E.164 plus a `User.phone` uniqueness review, then normalise the
  seed to E.164.
- **ID:** KI-052.
- **Fix commit:** c4c6bb7 Item 7 canonical E.164 seed/demo phones.
- **Proof:** report-duplicate-phones.mjs Local: 12 accounts, 0 groups.
- **Verified:** Local, CI. Not verified: Staging/Production data.
- **State:** Partially closed by Item 7: seed + demo accounts now store canonical
  E.164 and `normalizedPhone: phone` directly; append-only migration
  `20261214130000_canonical_phone_backfill` rewrites format-only rows to
  canonical form when no other account owns the canonical number (never
  touches `phoneVerifiedAt`); destructive merge stays operator-reviewed via
  read-only `scripts/report-duplicate-phones.mjs` (exit 1 = groups found).
  Existing production duplicate groups still need the operator pass.

### P1 — KI-053 Administrator second factor (Item 7, code closed; enrolment is operational)
- **Area:** Authentication/security.
- **Evidence:** TOTP + verified-phone OTP already exist (`mfa.ts`,
  `AdminLoginService.createChallenge`). Item 7 makes it fail-closed:
  STAFF/ADMIN password-only login now returns `403` with NO session when the
  account has no second factor (no verified phone, no TOTP) or when
  `OTP_HASH_SECRET`/`MFA_ENCRYPTION_SECRET` is unset — crypto-less mode
  disables both challenges because OTP codes are HMAC-hashed with that secret.
  Accounts with a factor get the `mfaRequired` challenge as before. Proven by
  `item7-hardening.spec.ts` and live HTTP (no-MFA 403 + no session row,
  verified-phone challenge, CUSTOMER on admin route 403).
- **Impact:** A stolen admin password alone no longer opens the console. An
  existing production admin with no factor enrolled will be refused until
  enrolled — provision the factor (verified phone or TOTP) before deploy.
- **Action:** Enrol every production ADMIN/STAFF factor before enabling; keep
  secrets set. WebAuthn remains a future increment (see Blocked in handoff).
- **ID:** KI-053.
- **Fix commit:** c4c6bb7 Item 7 fail-closed MFA.
- **Proof:** item7-hardening.spec.ts + live HTTP.
- **Verified:** Local, CI. Not verified: operational enrolment per admin, Staging.
- **State:** Closed in code; production enrolment is an operator step.

### P2 — KI-054 Password hashing Argon2id migration (Item 7, closed)
- **Area:** Authentication/security.
- **Evidence:** `hashPassword()` now writes Argon2id (OWASP m=65536, t=3, p=4);
  `verifyPassword()` still verifies legacy scrypt rows; successful login
  transparently rehashes (`passwordNeedsUpgrade`). Proven by
  `item7-hardening.spec.ts` (signup/reset write `$argon2id$`, legacy scrypt
  verifies) and live readback of `$argon2id$` in the database.
- **ID:** KI-054.
- **Fix commit:** c4c6bb7 Argon2id + legacy scrypt verify + transparent rehash.
- **Proof:** item7-hardening.spec.ts; live DB readback $argon2id$.
- **Verified:** Local, CI. Not verified: Staging/Production migration of live hashes.
- **State:** Closed.

### P2 — KI-055 Only one customer-role label is shown in the account portal (Item 7, closed)
- **Area:** Web UI.
- **Evidence:** API now sends `role` + `emailVerifiedAt` on session/profile;
  the account portal profile shows an "Account type" row and `/account/security`
  shows the role row with VERIFIED/UNVERIFIED badges. Covered by
  `apps/web/e2e/account.spec.ts`.
- **ID:** KI-055.
- **Fix commit:** c4c6bb7 portal role + Account type row.
- **Proof:** account.spec.ts 4/4 Local+CI.
- **Verified:** Local, CI (automated browser). Not verified: manual SR pass.
- **State:** Closed.

## Open after the 2026-12-13 security and payments passes

### KI-056 Wallet top-up is not implemented
- **Severity:** High for the "wallet" promise, low for launch.
- **Evidence:** `CustomersService.wallet()` returns `topUpEnabled: false` and
  the account screen prints "Wallet top-ups are not enabled yet". Wallet
  spending at checkout does not exist either; refunds do credit the ledger.
- **Why it is not a quick fix:** `PaymentAttempt.orderId` is non-null and
  bound to an order, so a top-up attempt has nowhere to live. It needs a
  nullable `orderId` (or a separate `WalletTopUp` table) plus a stored-value
  decision (who holds the float, refund rules, regulatory position).
- **Action:** decide stored-value policy, then add the table and the gateway
  callback branch.
- **ID:** KI-056.
- **Fix commit:** none — top-up gateway decision pending (see KI-011).
- **Proof:** —.
- **Verified:** None. Not verified anywhere.
- **State:** Open.

### KI-057 Courier integration is not live-tested
- **Severity:** Blocker for automated delivery.
- **Evidence:** no Steadfast, Pathao, RedX, CarryBee or Paperfly credential is
  set, so no real booking, tracking number or courier callback exists. Local
  HTTP proves the webhook route is closed without a secret (`503`), refuses a
  wrong signature (`401`) and rejects an unknown provider (`404`).
- **Action:** follow the live checklist in
  `docs/shipping/phase4-courier-verification.md` once the merchant accounts
  exist.
- **ID:** KI-057.
- **Fix commit:** dee1916 courier adapters (see KI-020).
- **Proof:** build/Jest only; no live carrier run.
- **Verified:** Local, CI (build). Not verified: live carrier, Staging, Production.
- **Update (2026-12-28, batch-7 slice 2, local):** credential-free hardening landed in code (status monotonicity, booking claim/retry/rebook, webhook claim lease, provider timeout; mocked Jest 32 suites/230 tests). This does not change the live-proof state: still no merchant credential, no real booking/tracking/callback. Env names per provider are listed in KI-120.
- **State:** Open.

### KI-058 Real online payment is still unproven
- **Severity:** Blocker for taking money online.
- **Evidence:** no SSLCommerz store id/password and no public HTTPS API URL in
  this environment. `apps/api/test/payment-sandbox-check.mjs` exists and
  correctly exits `2` (blocked) here.
- **Action:** set the four values, run the rehearsal script with `--wait`, and
  confirm PAID, duplicate-IPN no-op, failure/cancel cancellation and one real
  refund.
- **ID:** KI-058.
- **Fix commit:** dee1916 SSLCommerz foundation (see KI-016).
- **Proof:** 29 mocked tests.
- **Verified:** Local, CI (mocked). Not verified: real sandbox, Staging, Production.
- **State:** Open.

### KI-059 Payout review and COD settlement had no conditional status claim
- **Severity:** High (double settle / overwrite).
- **Evidence:** `AdminFinanceService.review()` (`seller-finance.service.ts`)
  and `DeliveryService.reconcileCod()` (`delivery.service.ts`) read the row,
  checked the status, then wrote with an unconditional `update({where:{id}})`.
  Under concurrent admin actions (APPROVE vs REJECT, or double SETTLE) both
  transactions could read the same status and both write; the second write
  silently overwrote the first (proved by a failing race test before the fix:
  both APPROVE and REJECT fulfilled, final status from the loser).
- **Action:** conditional transition — `updateMany({where:{id,status:<read status>}})`
  in both services; `count !== 1` → `ConflictException` (409) and the caller
  must refresh. Held-balance re-check before PAID and the COD remittance match
  check are unchanged.
- **ID:** KI-059.
- **Fix commit:** this branch (conditional status claim in payout review + COD reconcile).
- **Proof:** `race-audit.spec.ts` (12 tests) + `delivery-cod.spec.ts` +
  `seller-finance.service.spec.ts` pass; full Jest 56 suites / 525 tests,
  `tsc` 0, `nest build` 0.
- **Verified:** Local (unit, fake-Prisma conditional emulation), CI (pending).
  Not verified: real PostgreSQL concurrency soak, Staging, Production.
- **State:** Open until CI green merge; then resolved-in-this-pass.

### KI-060 Media objects are never deleted (orphan storage growth)
- **Severity:** Medium (storage cost, privacy residue).
- **Evidence:** no `deleteObject`/`DeleteObject` driver existed anywhere in
  `apps/api/src`; replaced or removed media objects stayed in the bucket
  forever, so a "deleted" photo was still readable by its URL.
- **Action:** a real delete path plus a retention sweep now exists:
  `apps/api/src/modules/media/media-sweep.service.ts` lists storage (S3
  ListObjectsV2 or the local media folder), compares it with every media table
  (`ProductImage`, `SocialMedia`, `ChatAttachment`, `CmsMediaAsset`) and deletes
  only objects that no row references and that are older than
  `MEDIA_SWEEP_GRACE_HOURS` (default 24). Keys are validated (no `..`, no
  absolute path, no backslash) before any storage call. `MediaSweepWorker` runs
  the pass on a schedule only when `MEDIA_SWEEP_ENABLED=true`, takes a
  transaction-scoped advisory lock so one replica does the work, and is a dry
  run unless `MEDIA_SWEEP_APPLY=true`. The sweep needs `s3:ListBucket` and
  `s3:DeleteObject` on the media prefix, which the upload-only role did not
  have; grant them (or run the sweep with a separate principal).
- **ID:** KI-060.
- **Fix commit:** this branch (media orphan cleanup follow-up).
- **Proof:** new `apps/api/src/modules/media/media-sweep.spec.ts` (6 tests;
  the grace-window and referenced-object guards fail without the fix), full
  Jest 67 suites / 567 tests PASS, `tsc --noEmit` 0, `nest build` 0.
- **Verified:** Local (unit, fake storage listing). Not verified: real bucket
  contents, real S3 list/delete calls, Staging, Production.
- **State:** Resolved in this branch; the worker ships disabled until an
  operator sets `MEDIA_SWEEP_ENABLED=true` after a dry-run review.

### KI-061 An old media URL kept giving access (no expiry on the open route)
- **Severity:** High (private media readable by URL after access was lost).
- **Evidence:** `social-media-storage.service.ts` signs its preview (60 s)
  and upload (300 s) URLs, so those expire in the object store. But the open
  local route `GET /media/*` served **every** file under the media root with
  `Cache-Control: public, max-age=31536000, immutable`. A chat attachment key
  (`chat/{userId}/...`) or a quarantined social upload (`social/quarantine/...`)
  was therefore readable by anyone who had the URL, forever, even though the
  authenticated route (`GET /api/chat/attachments/:id`) checks the reader on
  every request. The one-year cache also kept a copy in the browser after
  access was gone.
- **Action:** `apps/api/src/modules/media/media-access.ts` now decides access.
  `GET /media/*` serves public keys only (`products/`, `cms/`,
  `social/approved/`); a private prefix (`chat/`, `social/quarantine/`,
  `social/local/`, `attachments/`) answers 404 with `private, no-store`, so an
  old URL stops working. The key check also rejects `..`, absolute paths,
  backslashes and empty path parts before any file lookup. The authenticated
  chat route now sends `private, no-store` instead of a 120-second browser
  cache, so a reader who loses access keeps no copy.
- **ID:** KI-061.
- **Fix commit:** this branch (signed URL expiry follow-up).
- **Proof:** new `apps/api/src/modules/media/media-access.spec.ts` (5 tests)
  and `apps/api/src/modules/sellers/media-route-access.spec.ts` (3 route
  tests). Reverting the route guard makes the chat-attachment test fail
  (only that test); restoring it makes all 8 pass. Full Jest 69 suites /
  575 tests PASS, `tsc --noEmit` 0, `nest build` 0.
- **Verified:** Local (unit plus route test against a temp media folder). Not
  verified: real browser caching, CloudFront behaviour, Staging, Production.
- **State:** Resolved in this branch.

### KI-062 Search offset paging repeated or skipped products
- **Severity:** Medium (a shopper saw the same product twice, or missed one).
- **Evidence:** every catalogue page used `skip: (page - 1) * limit` (plain
  list, relevance window, typo fallback and popular sort all sliced by offset).
  A product approved or removed between two page requests moves every later
  row by one place, so page 2 repeats the last card of page 1 or drops one.
- **Action:** `apps/api/src/modules/catalog/catalog-cursor.ts` adds keyset
  paging. A page can be asked for with `?cursor=` (the `pagination.nextCursor`
  of the previous page): the database path adds
  `OR: [{sortKey < last}, {sortKey = last, id < lastId}]` and sends no `skip`;
  the ranked paths (relevance, typo fallback, popular) cut the ranked list
  strictly after the cursor row. `id` is now a tie-break in every sort, so the
  order is total. A cursor from another sort is ignored, never applied. Offset
  paging still works for clients that send only `page` (and for
  page-numbered links, sitemaps and old URLs). The storefront Next link now
  sends the cursor; Previous and filter changes use offset paging.
- **ID:** KI-062.
- **Fix commit:** this branch (search pagination follow-up).
- **Proof:** new `apps/api/src/modules/catalog/catalog-cursor.spec.ts`
  (10 tests) and `catalog-paging.spec.ts` (6 service tests against a fake
  Prisma that applies the same where/orderBy/skip/take). Removing the keyset
  branch fails 4 of those 6 tests (duplicate, boundary delete, full walk,
  no-skip); restoring it passes all. Full Jest 71 suites / 591 tests PASS,
  `tsc --noEmit` 0, `nest build` 0, `next build` 0.
- **Verified:** Local (unit + service with fake Prisma). Not verified: real
  PostgreSQL keyset plans, a live catalogue under writes, Staging, Production.
- **State:** Resolved in this branch.

### KI-063 Order cancel vs payment callback had unconditional transitions
- **Severity:** High (a losing cancel could overwrite a newer order status; a cancelled order could be marked paid by a late payment callback).
- **Evidence:** `CustomerCommerceService.cancelOrder()` (`customer-commerce.service.ts`) ended with an unconditional `tx.order.update({where:{id}})` setting the order CANCELLED even if the order status had moved on (for example seller acceptance or a payment callback committing first). Every online payment claim site (SSLCommerz validation confirm, bKash merchant, Admin review approve, mfs verify) set `order.paymentStatus = PAID` with `updateMany({where:{id, paymentStatus:{not:"PAID"}}})` without checking that the order was not CANCELLED, so a payment landing after a cancel marked a cancelled order paid.
- **Action:** cancel now claims the order status conditionally (`updateMany({where:{id,status:{in:cancellable}}})` with a count check; count 0 → `ConflictException` 409) and checks the seller-order cancellation count; a new shared `claimOrderPaymentPaid()` (`apps/api/src/database/order-payment.ts`) is used by all online payment claim sites and throws when the order is cancelled or missing. The pre-order advance order update also skips cancelled orders.
- **ID:** KI-063.
- **Fix commit:** this branch (order cancel vs payment callback follow-up).
- **Proof:** new `apps/api/src/modules/order-cancel-payment-race.spec.ts` (7 tests; the race tests fail without the fix), `apps/api/src/modules/payments/payments.service.spec.ts` + `apps/api/src/modules/race-audit.spec.ts` pass.
- **Verified:** Local (unit, fake-Prisma conditional emulation). Not verified: real PostgreSQL concurrency replay, Staging, Production.
- **Proof (updated 2026-12-18):** fix is on main and the deleted regression spec was restored; it passes on 2026-12-18 (9 restored race/idempotency specs, 32/32 tests), and CI is green on main `261f97a`.
- **State:** Resolved — fix is on main, restored regression test passes and runs in CI. Production PostgreSQL concurrency soak remains tracked in KI-002/KI-010.

### KI-064 Duplicate checkout replay was mislabelled as a new order
- **Severity:** Medium (a concurrent duplicate of a checkout with the same idempotency key returned `replayed: false`, so the client could treat the replay as a new order).
- **Evidence:** the in-transaction idempotency lookup in `CustomerCommerceService.checkout()` returned `{ order: replay, priced: null }` without a replay marker; the outer response then always set `replayed: false`, so a duplicate that reached that lookup (a request whose pre-check missed because the first request was still in flight) was reported as a new order even though no second order was created.
- **Action:** the transaction result now carries `replayed: true` for the in-transaction replay, and the checkout response returns `{ order, replayed: true }` without the new-order `payment` block, matching the sequential pre-check path and the P2002 catch path.
- **ID:** KI-064.
- **Fix commit:** this branch (order cancel vs payment callback follow-up; duplicate order submission follow-up).
- **Proof:** new `apps/api/src/modules/duplicate-order-checkout.spec.ts` (3 tests; the concurrent-duplicate test fails without the fix), `apps/api/src/modules/order-cancel-payment-race.spec.ts` 7 tests, `apps/api/src/modules/payments/payments.service.spec.ts` + `apps/api/src/modules/race-audit.spec.ts` 30 tests, full Jest 61 suites / 543 tests PASS, `tsc --noEmit` 0.
- **Verified:** Local (unit, fake-Prisma conditional emulation). Not verified: real PostgreSQL concurrency replay, Staging, Production.
- **Proof (updated 2026-12-18):** fix is on main and the deleted regression spec was restored; it passes on 2026-12-18 (9 restored race/idempotency specs, 32/32 tests), and CI is green on main `261f97a`.
- **State:** Resolved — fix is on main, restored regression test passes and runs in CI. Production PostgreSQL concurrency soak remains tracked in KI-002/KI-010.

### KI-065 Stock restoration ran without a guarded state transition
- **Severity:** High (a restore could be applied for a state transition a concurrent writer had already moved past, double-restoring stock or cancelling an order that was already processing).
- **Evidence:** the restore call sites ended with unconditional status writes: `SellerOrdersService.cancelOrder()` and `changeOrderStatus()` (`seller-orders.service.ts`), `SellerOrderExpiryWorker.expireOne()`, `MfsService.cancelUnpaid()` and `PaymentsService.releaseUnpaidOrder`/`releaseUnpaidOrderTx()` cancelled seller orders/orders with `update`/`updateMany` that did not require the status the read saw. A concurrent accept/reject/cancel between the read and the write let the loser overwrite the newer status and keep the restore.
- **Action:** every restore path now claims its transition conditionally: the seller order claim requires the status the pre-check allowed (count must be 1, count 0 → `ConflictException` 409) and the seller-order counts must match, the order claim requires `PENDING_SELLER_ACCEPTANCE` with count 1, so a losing path throws and the transaction rolls back the restore.
- **ID:** KI-065.
- **Fix commit:** this branch (stock restoration vs refund race follow-up).
- **Proof:** new `apps/api/src/modules/seller-cancel-restore-race.spec.ts` (2 tests; the race test fails without the fix), full Jest 61 suites / 543 tests PASS, `tsc --noEmit` 0, `nest build` 0.
- **Verified:** Local (unit, fake-Prisma conditional emulation). Not verified: real PostgreSQL concurrency replay, Staging, Production.
- **Proof (updated 2026-12-18):** fix is on main and the deleted regression spec was restored; it passes on 2026-12-18 (9 restored race/idempotency specs, 32/32 tests), and CI is green on main `261f97a`.
- **State:** Resolved — fix is on main, restored regression test passes and runs in CI. Production PostgreSQL concurrency soak remains tracked in KI-002/KI-010.

### KI-066 Coupon release restored capacity twice
- **Severity:** Medium (a coupon reservation that never got paid could be released twice when a payment failure and a cancel raced, restoring the campaign/code usage counters twice).
- **Evidence:** `PromotionsService.release()` restored the discount usage counters for every redemption the (possibly stale) read saw as RESERVED/REDEEMED and then flipped the row status with an unconditional `promoRedemption.update`, so two concurrent release attempts for the same order both restored capacity.
- **Action:** the release now claims the redemption status transition first (`updateMany` where `id` and the read status; count must be 1, count 0 → skip) and only the release that actually moves the row out of RESERVED/REDEEMED restores the usage counters; the counter restore must match exactly one row per scope key (count 0/2 → `ConflictException`).
- **ID:** KI-066.
- **Fix commit:** this branch (coupon reservation vs payment failure follow-up).
- **Proof:** new `apps/api/src/modules/promotions/promotions-release-race.spec.ts` (2 tests; the exactly-once test fails without the fix), full Jest 61 suites / 543 tests PASS, `tsc --noEmit` 0, `nest build` 0.
- **Verified:** Local (unit, fake-Prisma conditional emulation). Not verified: real PostgreSQL concurrency replay, Staging, Production.
- **Proof (updated 2026-12-18):** fix is on main and the deleted regression spec was restored; it passes on 2026-12-18 (9 restored race/idempotency specs, 32/32 tests), and CI is green on main `261f97a`.
- **State:** Resolved — fix is on main, restored regression test passes and runs in CI. Production PostgreSQL concurrency soak remains tracked in KI-002/KI-010.

### KI-067 Seller payout could pay money that a later refund already returned
- **Severity:** High (money out). A refund that posted after the payout sweep left its negative entry unassigned, and the settle guard only compared the payout with the entries the payout had claimed. The Admin could mark the payout paid for the full pre-refund amount, so ANAN paid the seller and the buyer for the same money.
- **Evidence:** `SellerFinanceService.requestPayout()` swept the available entries inside a Serializable transaction. `recordRefund()` and `recordSubsidyReversalDebit()` posted their negative entries into the same balance with no shared lock, and `AdminFinanceService.review()` (PAID) summed only the entries with `payoutId = id`. A refund, or a concurrent settle, could therefore read the balance before the other writer committed.
- **Action:** one seller-scoped PostgreSQL advisory lock (`apps/api/src/modules/finance/seller-balance.ts`, `pg_advisory_xact_lock`) is now taken first by the payout request, the refund debit, the subsidy reversal debit and the payout settle, so those writers for one seller run one after the other and the second one sees the first one's rows. PAID also requires the payout to stay covered by the seller's whole un-withdrawn balance (`payoutCoveragePaisa`: the entries the payout holds plus unassigned entries past their hold). When a refund arrived after the request, the settle now fails with a 409 that tells Admin to reject the payout, so the seller requests the lower amount instead of being overpaid.
- **ID:** KI-067.
- **Fix commit:** this branch (seller payout vs refund follow-up).
- **Proof:** new `apps/api/src/modules/finance/seller-payout-refund-race.spec.ts` (4 tests; all 4 fail without the fix), full Jest 62 suites / 547 tests PASS, `tsc --noEmit` 0, `nest build` 0.
- **Verified:** Local (unit, fake-Prisma advisory lock and aggregate emulation). Not verified: real PostgreSQL concurrency replay, Staging, Production.
- **Proof (updated 2026-12-18):** fix is on main and the deleted regression spec was restored; it passes on 2026-12-18 (9 restored race/idempotency specs, 32/32 tests), and CI is green on main `261f97a`.
- **State:** Resolved — fix is on main, restored regression test passes and runs in CI. Production PostgreSQL concurrency soak remains tracked in KI-002/KI-010.

### KI-068 COD settlement and seller payout paid the same earnings
- **Severity:** High (money out). Cash-on-delivery earnings reached the seller ledger on delivery and the ledger also fed the seller payout balance, while the COD settlement path recorded a manual transfer of the same parcel's earnings. Both totals could be paid, so the COD books and the payout books never agreed and the seller could be paid twice for one parcel.
- **Evidence:** `SellerFinanceService.requestPayout()` swept every unassigned ledger row of the seller, including the SALE and COMMISSION rows of a `CASH_ON_DELIVERY` order. `DeliveryService.reconcileCod()` computed `sellerPayablePaisa` from the same ledger rows and recorded SETTLED without checking whether the rows already sat inside a payout. `summary()` reported those rows as available too, so the seller saw money that had already been paid out.
- **Action:** one payout eligibility rule (`payoutEligibleEntryWhere` in `apps/api/src/modules/finance/seller-balance.ts`) now excludes the SALE and COMMISSION rows of a COD order from a payout sweep and from the pending/available balance; REFUND and ADJUSTMENT rows always count, so a refund debited after a COD payout still reduces what the seller is owed. The seller summary reports COD earnings released by a settled COD record separately (`codSettledPaisa`), so the two figures never add up twice. COD SETTLE now refuses when any ledger row of the parcel is already held in a payout, so the cash cannot leave twice in either order.
- **ID:** KI-068.
- **Fix commit:** this branch (COD collected vs settlement reconciliation follow-up).
- **Proof:** new `apps/api/src/modules/finance/cod-payout-recon.spec.ts` (3 tests; all 3 fail without the fix), full Jest 63 suites / 550 tests PASS, `tsc --noEmit` 0, `nest build` 0.
- **Verified:** Local (unit, fake-Prisma where evaluator). Not verified: real PostgreSQL, Staging, Production. The seller finance page now shows `codSettledPaisa` in the balance breakdown (2026-12-28, branch `fix/incomplete-bugs-batch-1`, not yet deployed; signed-in browser proof pending, KI-114).
- **Proof (updated 2026-12-18):** fix is on main and the deleted regression spec was restored; it passes on 2026-12-18 (9 restored race/idempotency specs, 32/32 tests), and CI is green on main `261f97a`.
- **State:** Resolved — fix is on main, restored regression test passes and runs in CI. Production PostgreSQL concurrency soak remains tracked in KI-002/KI-010.

### KI-069 Courier webhook retry was lost, and a late DELIVERED could pay a returned parcel
- **Severity:** High (wrong shipment status and wrong money). A webhook is claimed in `CourierWebhookEvent` before the shipment is touched. When the apply step failed (a database conflict, a crash between the claim and the update), the claim stayed unprocessed, and the courier's retry was answered `duplicate: true`. The shipment kept the wrong status for good, with no seller ledger and no COD record. Separately, a late DELIVERED event for a parcel that had already come back (`RETURNED`) still set `deliveredAt`, moved the seller order to `DELIVERED` and posted the delivery earnings.
- **Evidence:** `DeliveryService.handleWebhook()` returned a duplicate on any unique-key conflict. `applyStatusUpdate()` set `deliveredAt` and ran `recordDeliveredEffects()` from `mapped === "DELIVERED"` while the out-of-order guard only kept the stored status at `RETURNED`.
- **Action:** on a unique-key conflict the handler now reads the stored claim. An unprocessed claim is retried (the courier retry applies its update); only a processed claim counts as a duplicate. The delivery step is now gated on `appliesDelivery` (the event really moves the shipment to `DELIVERED`, and the parcel is neither delivered nor returned), so a late or repeated DELIVERED event cannot set `deliveredAt`, mark the seller order delivered or post earnings twice. `alreadyDelivered` now covers `RETURNED` too.
- **ID:** KI-069.
- **Fix commit:** this branch (courier webhook replay follow-up).
- **Proof:** new `apps/api/src/modules/delivery/courier-webhook-replay.spec.ts` (4 tests; 3 fail without the fix), full Jest 64 suites / 554 tests PASS, `tsc --noEmit` 0, `nest build` 0.
- **Verified:** Local (unit, fake-Prisma). Not verified: a real courier sandbox replay, real PostgreSQL, Staging, Production.
- **Proof (updated 2026-12-18):** fix is on main and the deleted regression spec was restored; it passes on 2026-12-18 (9 restored race/idempotency specs, 32/32 tests), and CI is green on main `261f97a`.
- **State:** Resolved — fix is on main, restored regression test passes and runs in CI. Production PostgreSQL concurrency soak remains tracked in KI-002/KI-010.

### KI-070 OTP resend left the older code alive, and two resends could both issue a code
- **Severity:** Medium (account takeover on a shared or leaked code). A resend created a second challenge and left the first one open. Verify and consume both take the newest unconsumed challenge, so the old code looked dead only while the newer one was open: once the newer one used up its attempts and was closed, the older row became “the newest unconsumed” again and its code worked. Two concurrent resends also both passed the cooldown check and left two live codes.
- **Evidence:** `OtpService.request()` counted the recent requests and created the new challenge without a lock or transaction, and never closed earlier challenges. `consume()` and `verify()` pick the newest challenge with `consumedAt: null`.
- **Action:** the cooldown, the budget check and the create now run in one transaction behind a number-scoped advisory lock (`pg_advisory_xact_lock`), so two concurrent resends cannot both succeed. After a successful send, every older unconsumed challenge for that number and purpose is closed (`consumedAt`), so only one code is live at a time and an old code can never come back; a failed send still deletes only the new row, so a provider outage cannot kill the code the user already has.
- **ID:** KI-070.
- **Fix commit:** this branch (OTP resend vs verify follow-up).
- **Proof:** new `apps/api/src/modules/auth/otp-resend-verify-race.spec.ts` (3 tests; all 3 fail without the fix), full Jest 65 suites / 557 tests PASS, `tsc --noEmit` 0, `nest build` 0.
- **Verified:** Local (unit, fake-Prisma). Not verified: real PostgreSQL, real SMS provider, Staging, Production.
- **Proof (updated 2026-12-18):** fix is on main and the deleted regression spec was restored; it passes on 2026-12-18 (9 restored race/idempotency specs, 32/32 tests), and CI is green on main `261f97a`.
- **State:** Resolved — fix is on main, restored regression test passes and runs in CI. Production PostgreSQL concurrency soak remains tracked in KI-002/KI-010.

### KI-071 A revoked session could still finish a parallel checkout
- **Severity:** High (a signed-out or Admin-revoked session could still place an order). Every route checked the session once, before it did any work. A request that passed that check just before the owner signed out (or an Admin revoked the device) kept running after the revoke committed, so the order was created for a revoked session.
- **Evidence:** `CustomerCommerceService.customerId()` resolved the session and the `checkout` transaction then used the `userId` without looking at the session again. `SessionService.revoke()` wrote `revokedAt` with a plain `updateMany`, so nothing ordered the revoke against a write that was already in progress.
- **Action:** a guarded write boundary now re-checks the session inside the writing transaction behind a per-session PostgreSQL advisory lock (`lockSessionForWrite` / `lockSessionKey` in `apps/api/src/modules/customers/customer-session.ts`). `logout`, `revokeOne` and the Admin revoke take the same lock first. Either the revoke commits first and the write refuses with 401, or the write finishes before the revoke can land. Checkout now runs this guard as the first statement of its transaction.
- **ID:** KI-071.
- **Fix commit:** this branch (session revocation vs parallel requests follow-up).
- **Proof:** new `apps/api/src/modules/customers/session-revocation-write.spec.ts` (4 tests; the checkout test fails without the guard), full Jest 66 suites / 561 tests PASS, `tsc --noEmit` 0, `nest build` 0.
- **Verified:** Local (unit, fake-Prisma). Not verified: real PostgreSQL lock ordering under load, Staging, Production. Only checkout uses the guarded write today; other state-changing routes still rely on the single pre-work check.
- **Proof (updated 2026-12-18):** fix is on main and the deleted regression spec was restored; it passes on 2026-12-18 (9 restored race/idempotency specs, 32/32 tests), and CI is green on main `261f97a`.
- **State:** Resolved — fix is on main, restored regression test passes and runs in CI. Production PostgreSQL concurrency soak remains tracked in KI-002/KI-010.

### KI-072 A worker shutdown cut the job in flight (incomplete work)
- **Severity:** High (a routine deploy could leave a half-done money, stock or order job).
- **Evidence:** every background worker used `setInterval` and its
  `onModuleDestroy` was a bare `clearInterval`. On SIGTERM Nest closed the
  modules and Prisma disconnected while the run in flight was still working, so
  a sweep could stop after restoring stock but before cancelling the order,
  after a provider call but before marking the row, or between two rows of a
  batch. `main.ts` does call `enableShutdownHooks()`, so the hook ran; it just
  did not wait. Only `OutboxDispatcherService` awaited its in-flight dispatch.
- **Action:** new `apps/api/src/database/background-worker.ts` (`WorkerRunner`):
  one run at a time, `unref` timer, and a `stop()` that refuses new runs and
  **waits** for the run in flight (20 s grace, then a warning in the log). All
  12 periodic workers now use it: seller-order expiry, loyalty expiry, MFS and
  online order expiry, promotion schedule, promotion reservation, digital
  retry, CMS schedule, commission schedule, Meta conversions, Meta insights
  and the media sweep. A crash that outlives the grace window is still covered
  by the per-job recovery that already exists (outbox lease, digital claim
  recovery, transaction-scoped advisory locks and transactional sweeps).
- **ID:** KI-072.
- **Fix commit:** this branch (worker shutdown follow-up).
- **Proof:** new `apps/api/src/database/background-worker.spec.ts` (5 tests) and
  `apps/api/src/database/worker-shutdown-wiring.spec.ts` (3 tests on real
  workers). Returning `undefined` from one worker's destroy hook — the old
  behaviour — fails the wiring test; restoring `runner.stop()` passes. Full
  Jest 73 suites / 599 tests PASS, `tsc --noEmit` 0, `nest build` 0.
- **Verified:** Local (unit + module wiring, fake services). Not verified: a
  real SIGTERM on a container with a long job, Kubernetes
  `terminationGracePeriodSeconds`, Staging, Production.
- **State:** Resolved in this branch.

### KI-073 A typed date was read as UTC, so promotions and expiry ran at the wrong time
- **Severity:** High (a promotion or a rate change started six hours late; a per-day report counted the wrong day).
- **Evidence:** the API runs in UTC and the people who use it live in
  Bangladesh (UTC+6). Admin and seller forms send a wall-clock string such as
  `2026-12-20T20:00` with no offset, and `new Date(value)` read it as **server**
  local time — 20:00 UTC, which is 02:00 the next morning in Dhaka. The same
  mistake was in promotion windows, commission schedules, delivery rules,
  pre-order dates and store announcement expiry. Separately, the seller 14-day
  order and revenue chart bucketed with `toISOString().slice(0, 10)`, so a sale
  at 00:30 Dhaka landed on the previous day.
- **Action:** new `apps/api/src/database/platform-time.ts`:
  `parsePlatformDateTime` reads a typed value as Dhaka wall-clock time (a value
  that already carries `Z` or `+06:00` is kept exactly), `platformDayKey` gives
  the Dhaka day of an instant, and `startOfPlatformDay` gives 00:00 Dhaka. A
  value that is not a date returns `null`, so the caller answers 400 instead of
  guessing a zone. Applied in `promotions.service.ts`, `commission.service.ts`,
  `delivery.service.ts`, `preorder.service.ts` and `seller-store.service.ts`
  (including the per-day chart). Asia/Dhaka has no DST, so a fixed +06:00 offset
  is exact.
- **ID:** KI-073.
- **Fix commit:** this branch (timezone/date boundary follow-up).
- **Proof:** new `apps/api/src/database/platform-time.spec.ts` (6 tests) and a
  new commission test that stores a typed `2026-12-20T20:00` as
  `2026-12-20T14:00:00.000Z`. Reverting that one call to `new Date(value)`
  fails the test with `20:00:00.000Z`; restoring it passes. Full Jest 74
  suites / 606 tests PASS, `tsc --noEmit` 0, `nest build` 0.
- **Verified:** Local (unit + service). Not verified: a live Admin form that
  sends a value without an offset, Staging, Production.
- **State:** Resolved in this branch.

### KI-074 Two migrations share one timestamp, and one was applied with `db push`
- **Severity:** Medium (migration history can disagree with the schema on a database that was not built from empty).
- **Evidence:** `apps/api/prisma/migrations/20261210120000_courier_delivery`
  and `20261210120000_hybrid_delivery_free_rules` share the timestamp
  `20261210120000`. Prisma applies them in folder-name order, so the result is
  deterministic, but two migrations with one stamp are ambiguous to read and to
  bisect. The second one says in its own header that it was created manually
  and applied to the dev database with `prisma db push`, so the dev database may
  not record it in `_prisma_migrations`.
- **Action:** none yet. Renaming an applied migration would make it look
  missing to `migrate status`, so the decision needs the owner. CI replays every
  migration from empty, so CI and a fresh production database are not affected.
- **ID:** KI-074.
- **Fix commit:** none.
- **Proof:** local directory listing plus live Supabase read-only query on 2026-12-18: both `20261210120000_courier_delivery` and `20261210120000_hybrid_delivery_free_rules` are recorded as finished and not rolled back in `_prisma_migrations`; 98/98 migrations applied; CI empty-database replay and shadow-database drift check pass.
- **Verified:** Local, CI, production `_prisma_migrations`. Renaming was rejected because both names are already applied in production.
- **State:** Closed as verified/accepted — duplicate timestamp is deterministic and recorded in production; do not rename applied migrations.

### KI-075 Every API request did a PostgreSQL rate-limit lookup, and each counter check ran two queries
- **Severity:** High (database load grows with all API traffic; a slow or small connection pool slows every ordinary request).
- **Evidence:** `apps/api/src/main.ts` called `AuthRateLimitService.consume` on every request, so an ordinary `GET` made a database rate-limit query before the controller ran. In `auth-rate-limit.service.ts`, `consume()` did a `findUnique` SELECT and then an `INSERT ... ON CONFLICT ... DO UPDATE` — two round trips for every allowed request — so traffic multiplied database queries. `API_GENERAL_IP_LIMIT` (200) and `API_AUTH_IP_LIMIT` (20) were stored in the shared `AuthRateLimitBucket` table even for public browsing.
- **Action:** the global API middleware now uses `LocalIpRateLimiter` (`apps/api/src/modules/auth/api-rate-limit.ts`): a bounded, fixed-window in-memory map with old-window pruning. It makes zero database calls per request (per replica; a flood shield, not a shared lockout). Authentication actions (`otp.*`, `password.*`, `admin.login.ip`, `demo.signin.ip`) keep the shared PostgreSQL counters. PostgreSQL `consume()` is now one statement: `ON CONFLICT DO UPDATE ... count = CASE WHEN count > limit THEN count ELSE LEAST(count + 1, limit + 1) END RETURNING count`, so a blocked retry still does not inflate the counter and the separate SELECT is gone. `api.general.ip` / `api.auth.ip` were removed from the PostgreSQL scope union. Added `scripts/load/api-rate-limit-load.mjs` (Node built-ins) to measure a running API later.
- **ID:** KI-075.
- **Fix commit:** this branch (rate-limit database-load follow-up).
- **Proof:** new `apps/api/src/modules/auth/auth-rate-limit.spec.ts` (6 tests) and `api-rate-limit.spec.ts` (6 tests). Re-adding the pre-check `findUnique` SELECT fails 5 of the 6 service tests; removing it passes. Full Jest 77 suites / 624 tests PASS, `tsc --noEmit` 0, `nest build` 0. In-process micro-benchmark on this VM: 1,000,000 middleware calls in 418 ms (about 2.39 million calls/s) with no database. The load script ran against a local stub (40×200, 20×429, 0 network errors).
- **Verified:** Local (unit + micro-benchmark + script smoke test). Not verified: `test/auth-rate-limit.integration.test.ts` on real PostgreSQL this pass (no PostgreSQL server here), a real load test of the running API and database (KI-002), multi-replica behaviour, Staging, Production. The SQL change must be re-checked by CI's PostgreSQL jobs.
- **State:** Resolved in this branch for code and unit proof; real PostgreSQL and load-test verification stay open under KI-002.

### KI-076 Streaming product image uploads were never wired (streamImageToFile unused)
- **Severity:** Medium (the streaming upload path existed as a helper but no route used it, so a large image still had to be base64 in one JSON body).
- **Evidence:** `apps/api/src/modules/sellers/stream-image.ts` exported `streamImageToFile` and `matchesImageSignature` (KI-076) with unit tests only; no controller route passed a request stream to them.
- **Action:** added the upload route rules for `.../images/direct/stream` (seller and admin) so the upload concurrency gate applies; added `ProductImagesController.directUploadStream` / `adminDirectUploadStream` handlers that pass the raw request to a new `ProductImagesService.directUploadStream`; the service reads the content type from the request header, alt text and colour from the query, resolves the seller/admin context and product/colour rules, then streams the body to the storage key with `streamImageToFile` (10 MB cap, magic-byte check) and registers the image record through the shared `createImageRecord`/`registerDirectImage` helpers. A destroyed stream (client disconnect) is now rejected: the stream must end normally before the file is accepted. The base64 direct routes (`/sellers/me/products/:id/images/direct` and the admin twin), their DTO, service method and upload rule were removed because the stream route supersedes them. Follow-up review: the Next proxy routes now forward `request.body` as a stream (`duplex: "half"`) instead of buffering `arrayBuffer()`; the browser clients send raw bytes from a Blob (`prepareImageBlob`: JPEG up to 4 MB as-is, other images downscaled to JPEG; no base64). The base64 removal was re-checked and kept: the seller and admin clients and the load script all use the stream route, and no other caller of the old base64 route remains. Parity fixes from this review: the 8-image cap is checked before the file is written and the stored file is unlinked if the record transaction fails; the stream helper no longer leaves an error listener behind on each backpressure wait; the seller S3 branch now PUTs the prepared JPEG bytes instead of the original file, so the type and size match `complete`.
- **ID:** KI-076.
- **Fix commit:** this branch.
- **Proof:** new `apps/api/src/modules/sellers/product-images-stream-route.spec.ts` (controller wiring: the raw request reaches the service with `asAdmin=false` for the seller route and `true` for the admin route); new assertions in `apps/api/src/modules/media/upload-limits.spec.ts` for the `product-image-direct-stream` rule and for the removal of the base64 route; `apps/api/src/modules/sellers/stream-image.spec.ts` (a destroyed stream is rejected). Full API Jest: 81 suites / 646 tests pass. `tsc --noEmit` 0 in `apps/api` and `apps/web`; web vitest 28/28; `next build` exit 0 with the two new `/direct/stream` proxy routes and `/privacy`. New Next proxy routes for the web client: `apps/web/src/app/api/seller/products/[productId]/images/direct/stream/route.ts` and `apps/web/src/app/api/admin/products/[id]/images/direct/stream/route.ts`; the seller and admin product image clients now stream the file to those routes. Follow-up: `scripts/load/body-memory.mjs` now streams a JPEG-marked body in 64 KiB chunks, treats `--accept` statuses (default 413,503) as expected and fails on any other status or network error; smoke-tested against a local stub (concurrency 8 / 16 requests / 13 MB: 16×413, exit 0; 1000-byte bodies with default accept: 2 unexpected 200, exit 1). Browser check (Chromium headless shell via Playwright, real `next start` production build, local stub API instead of NestJS/PostgreSQL): on `/seller/products/p1` the seller uploader sent a 518-byte JPEG and a 1x1 PNG through `/api/seller/products/p1/images/direct/stream`; both returned 200 and the list showed "Front view, black" and "Side view, black"; the PNG was converted by the browser to a 762-byte JPEG (`ffd8ff`). The stub received `Content-Type: image/jpeg`, `Authorization: Bearer <token>`, `altText=Front view, black`/`Side view, black`, `colorName=Black`; a 12 MB upload through the same proxy arrived in 193 chunks (streamed, not buffered). Re-run after the follow-up: full API Jest 81 suites / 646 tests pass, API `tsc --noEmit` 0, web `tsc --noEmit` 0, web vitest 28/28, web ESLint 0, `next build` exit 0.
- **Verified:** Local (unit + load-script stub smoke test + Playwright browser upload against a stub API + streamed 12 MB request through the Next proxy). Not verified: a live request through the real NestJS API with a real request stream and PostgreSQL (no PostgreSQL server in this environment), S3 mode, admin page browser upload, Staging, Production.
- **State:** Resolved in this branch for code, unit, script-stub and browser-against-stub proof; real API + PostgreSQL and S3 verification stay open.

### KI-077 Shannon pentest workflow is added but has never run on GitHub
- **Severity:** Low (manual security-testing tooling is prepared, but no pentest result exists yet).
- **Evidence:** New `.github/workflows/shannon-pentest.yml` (manual `workflow_dispatch`) and `.shannon/ci.yaml`, documented in `docs/security/shannon-pentest.md`. The action is configured with `KeygraphHQ/shannon-action@v1`, `config: .shannon/ci.yaml`, `upload-sarif: true` and `fail-on-severity: high` by default. This workspace has no Docker, no provider API key and no reachable staging URL, so the workflow has not run.
- **Action:** confirm the GitHub repository is private, add the `SHANNON_AI_API_KEY` repository secret and a disposable staging URL reachable from GitHub runners, complete the provider cyber-access check, then run **Actions → Shannon Pentest → Run workflow** and review the report artifacts. For signed-in coverage, add a private authentication config as described in the doc.
- **ID:** KI-077.
- **Fix commit:** this branch.
- **Proof:** both YAML files parse with PyYAML and the expected keys are present; no GitHub Actions run, no Docker worker start and no report produced.
- **Verified:** Local (static review). Not verified: GitHub Actions execution, Docker worker, provider key and cyber safeguards, staging target, scan findings.
- **State:** Open.

### KI-078 Admin OpenUI Gateway assistant is built but not verified against the live Gateway
- **Severity:** Low (new Admin-only generative UI assistant; no live model call, Autofix correction, Reliability Monitoring data or real OpenUI Cloud thread reload has been observed).
- **Evidence:** `/admin/assistant` and `POST /api/admin/assistant/chat` use OpenUI Gateway (`https://api.thesys.dev/v1`) with `generateSystemPrompt({ cloud: true, ... })`, an OpenAI SDK stream and OpenUI Cloud Gateway conversations for thread persistence (`POST /api/admin/assistant/frontend-token` mints browser tokens; the chat route loads history and saves completed turns). This workspace has no `THESYS_API_KEY`, so only stub auth, Gateway and conversations endpoints were used. Docs: `docs/admin/openui-assistant.md`.
- **Action:** create a key at <https://console.thesys.dev/keys>, add `THESYS_API_KEY` (and optional `OPENUI_MODEL`, `OPENUI_APP_ID`, `OPENUI_GATEWAY_URL`) to the web runtime (never `NEXT_PUBLIC_`), open `/admin/assistant` as an ADMIN, send prompts, switch models, confirm cards stream and render, reload and confirm the thread and history come back, then check the Reliability dashboard and any Gateway error messages.
- **ID:** KI-078.
- **Fix commit:** this branch.
- **Proof:** web `tsc --noEmit` 0; vitest 41/41 across 5 files (gateway, model allowlist, stream adapter); ESLint 0 on changed files; `next build` exit 0 (`/admin/assistant`, `/api/admin/assistant/chat`, `/api/admin/assistant/frontend-token`). Stub API checks: frontend token 401 no cookie, 403 seller, 200 Admin; chat 400 missing thread, 404 unknown/other Admin thread, 400 invalid model; turn 1 sent `[system,user]` and saved `[user,assistant]`; turn 2 sent `[system,user,assistant,user]` from saved items with spoofed browser history ignored and the chosen model; mid-stream error chunk forwarded and no `items.create` call; early stream error 429; browser model picker switched to `openai/gpt-6.2-sol` and showed the choice in the card; mid-stream message shown as-is in the chat error area.
- **Verified:** Local (unit + API curl + browser against stub Gateway/auth/Cloud conversations only; browser cloud conversation create/list mocked in Playwright). Not verified: real `THESYS_API_KEY`/Gateway/Autofix, Reliability dashboard, real OpenUI Cloud reload in a browser, hosted env, multi-replica rate limiting, mobile viewport.
- **State:** Open.

The last Item 9 investigation was traced to an existing safe pattern: conditional `updateMany` with count checks,
unique idempotency keys with P2002 replay, status-filtered transitions,
per-request DB session lookup, dedupe-key webhook claims, single-use OTP
consume, in-flight-awaiting shutdown hooks, and UTC-only date comparisons.
The order cancel vs payment callback pair was hardened in the follow-up:
the customer cancel now claims the order status conditionally, and every
online payment claim goes through `claimOrderPaymentPaid`, which refuses a
cancelled order (KI-063). The duplicate order submission path now reports
the in-transaction replay with `replayed: true` (KI-064). The stock
decrement loop is extracted into `reserveCartStock` (`apps/api/src/database/cart-stock.ts`)
with count checks; proof `cart-stock.spec.ts` (4 tests). The coupon
release path now claims the redemption status transition conditionally
(only the release that actually moves the row out of RESERVED/REDEEMED
restores capacity), so a payment-window sweep racing a cancel cannot
restore the usage counter twice; proof `promotions-release-race.spec.ts`
(2 tests). The seller payout path now takes one seller-scoped advisory lock
in the payout request, the refund and subsidy debits and the payout settle,
and a PAID action also requires the payout to stay covered by the seller's
whole un-withdrawn balance, so a refund that lands after the request cannot
be paid out too; proof `seller-payout-refund-race.spec.ts` (4 tests). The COD
books now agree with the payout books: a payout sweep skips the COD order's
SALE/COMMISSION rows (the COD settlement pays them), the seller balance leaves
them out, and COD SETTLE refuses a parcel whose ledger rows are already held in
a payout; proof `cod-payout-recon.spec.ts` (3 tests). The courier webhook
claim is now retried when the first apply failed, and a late or repeated
DELIVERED event cannot mark a returned parcel delivered or post its earnings
twice; proof `courier-webhook-replay.spec.ts` (4 tests). An OTP resend now
closes every older unconsumed challenge for that number and purpose, and the
request decision runs behind a number-scoped lock, so only one code is live;
proof `otp-resend-verify-race.spec.ts` (3 tests). A revoked session can no
longer finish a checkout that was already in flight: the session is re-checked
inside the order transaction behind a per-session lock that every revoke also
takes; proof `session-revocation-write.spec.ts` (4 tests). The stock
restoration paths (seller cancel, seller reject/acceptance timeout,
mobile-money payment window expiry, unpaid online order release) now
claim their status transitions conditionally before the restore can be
kept: `SellerOrdersService.cancelOrder()`/`changeOrderStatus()`, the
seller-order expiry worker, `MfsService.cancelUnpaid()` and
`PaymentsService.releaseUnpaidOrder`/`releaseUnpaidOrderTx()` require
the claim counts to match (count 0 → `ConflictException`) and the order
claim requires `PENDING_SELLER_ACCEPTANCE` with count 1. Per-area detail
is in the header of `apps/api/src/modules/race-audit.spec.ts`.

### KI-079 Security review follow-ups: production hardening done, remaining dependency and staging checks
- **Severity:** P1 (one high dependency advisory remains and the rewritten nginx/Compose routing is not runtime-verified in staging).
- **Area:** Security / deployment.
- **Evidence:** Production hardening on 2026-12-15: `deploy/nginx/conf.d/anan.conf` now sends `/api/v1/` to NestJS, `/api/` and `/` to Next.js, caps direct product-image streams at 12 MB with streaming buffers off, caps other `/api/` bodies at 1 MB, and hides server tokens. `apps/web/next.config.ts` sends CSP, HSTS, `nosniff`, frame, referrer and permissions headers. `apps/web/src/middleware.ts` applies one same-origin and Content-Length guard to all `/api/*` mutations (1 MiB JSON, 12 MiB image streams; public MFS webhook exempt; 10 Vitest cases). Root `pnpm.overrides` now pins patched `body-parser`, `lodash`, `form-data` 2.x, `postcss`, `qs`, `deepmerge-ts` and `effect`. 2026-12-26 remediation of the new Dependabot critical/high alerts: Python pins `Pillow==13.0.0`, `python-multipart==0.0.31`, `requests==2.33.0`; web `vitest ^4.1.12` + `vite ^6.4.6` (tinypool removed, `@vitest/mocker` 4.1.12, esbuild 0.25.12/0.28.2); overrides `vite 6.4.6`, `tinypool 2.1.2`, `minimatch 11.0.10`, `katex 0.18.2`; NestJS family upgraded to 11.2.15 (`@nestjs/config` 4.0.4, CLI 11.0.24, Express 5.2.1, `file-type` 21.3.4) with `@Get("media/*")` changed to `@Get("media/*splat")`. The CI `Digital provider API boot check` then exposed a Nest 11 bootstrap failure: `PathaoHttp` and `SteadfastHttp` take a plain numeric timeout as a constructor parameter, and the Nest 11 injector tried to resolve the emitted `Object` design type as a provider token; both now mark the timeout `@Optional()` and `apps/api/src/modules/delivery/http-clients-di.spec.ts` guards it. Migration drift is closed by `20270110000000_align_nullable_array_columns` plus `20270111000000_align_courier_mapping_index_name` (63-character PostgreSQL index name). `pnpm audit --prod` is now **1 high, 0 critical** (only `zod@3.25.76` via `@openuidev/react-ui > @ag-ui/core`, which requires `zod ^3.22.4`); `pnpm audit` (all) is 1 high + 4 moderate (dev-only `glob@13.0.6`/`minimatch@10.2.6` under `@nestjs/cli`). Two moderate `Pillow` advisories (`<=13.0.0`) have no patched release yet. OpenUI Admin routes still have a per-replica 20/min limiter and no spend budget. Details: `docs/security/DEPENDENCY_AUDIT.md`, `docs/security/SECURITY_AUDIT.md`.
- **Action:** Verify login/session/admin/assistant and uploads through the Compose/nginx proxy in staging; upgrade the remaining high `zod` advisory when `@ag-ui/core` supports zod 4; add an OpenUI spend budget/alerting; keep TLS termination in front of nginx.
- **ID:** KI-079.
- **Fix commit:** this branch.
- **Proof:** `pnpm install` exit 0; API `tsc --noEmit` 0, `nest build` 0, Jest 57 suites / 344 tests pass; web `tsc --noEmit` 0, Vitest 37/37; Python worker `unittest` 17/17, admin-tools `pytest` 16/16 with the new pins; `pnpm audit --prod` 1 high, 0 critical; `pnpm audit` 1 high + 4 moderate (dev-only). 2026-12-26 CI follow-up on real PostgreSQL 19: all migrations from empty + `prisma migrate diff --exit-code` exit 0 ("No difference detected"); API booted with the CI mock-supplier environment and `/api/v1/health/ready` returned 200 with 0 ERROR log lines; focused delivery Jest 7 suites / 60 tests pass including the new DI regression test. Earlier 2026-12-15 evidence: `pnpm install --frozen-lockfile`, `prisma validate`, `next build`, `next start` headers/403/413 and `node scripts/security-scan.mjs` exit 0.
- **Verified:** Local builds/tests and local `next start` header/guard checks only. Not verified: Compose/nginx stack running (no Docker), CSP in a browser (local Chromium missing `libglib-2.0.so.0`), PostgreSQL-backed integration tests, staging/production, live OpenUI Gateway, actual exploitability of remaining advisories.
- **State:** Open (critical dependency advisories cleared 2026-12-26; remaining: staging proxy/browser verification, high `zod` upstream, OpenUI spend budget, TLS termination).

### KI-080 Playwright checkout failed on a two-argument advisory lock and the cookie banner covered bottom controls
- **Severity:** P1 (the checkout E2E test could not place an order; the cookie banner blocked several mobile bottom controls).
- **Area:** E2E / customers / auth / finance / web.
- **Evidence:** PostgreSQL reported `function pg_advisory_xact_lock(bigint, integer) does not exist` for `SELECT pg_advisory_xact_lock($1, hashtext($2))` because Prisma bound the lock class as bigint. The same pattern existed in `customer-session.ts`, `otp.service.ts` and `seller-balance.ts`. Separately, the cookie-consent banner (z-index 150) sat over the bottom of the viewport and intercepted clicks on the Social rail theme button and the mobile Sort button.
- **Action:** Cast the lock class to `::int` and run the statement through `$executeRaw` (Prisma cannot deserialize the function's void return) in all three places. Seed `anan_cookie_consent` in localStorage through `apps/web/playwright.config.ts` so browser contexts start with a consent decision and the banner does not cover bottom controls. Keep the banner for real users.
- **ID:** KI-080.
- **Fix commit:** this branch.
- **Proof:** restored `session-revocation-write.spec.ts`, `otp-resend-verify-race.spec.ts` and `seller-payout-refund-race.spec.ts` all pass (2026-12-18); live Supabase PostgreSQL 17 accepted `pg_advisory_xact_lock(int, hashtext(text))` via read-only query; the three call sites use `::int` with `$executeRaw`; CI green on main `261f97a`. The Playwright suite that failed was later removed with the demo cleanup (`8ba7798`), so it cannot re-run as-is.
- **Verified:** Local tests, live PostgreSQL function call, CI. Not verified: browser E2E suite (removed; would need a fresh non-demo suite).
- **State:** Resolved in code and database proof; browser regression suite is absent after demo cleanup.

### KI-081 Web build warnings: unresolved `ai` import and missing Next ESLint plugin — RESOLVED
- **Severity:** P3 (the build still exits 0; the warnings can hide a real breakage later).
- **Area:** Web build / Admin OpenUI assistant.
- **Evidence:** `next build` on 2026-12-17 completed with exit 0 and warned `Module not found: Can't resolve 'ai'` from `@openuidev/react-headless` imported through `@openuidev/react-ui` in `admin-openui-assistant.tsx`, and `The Next.js plugin was not detected in your ESLint configuration`. The review runner passes else; no runtime error was reproduced.
- **Action:** the Next ESLint plugin warning is fixed: `@next/eslint-plugin-next` is a direct devDependency and is registered in `apps/web/eslint.config.js` (including a config block for the config file so Next detects it); the one error it raised (`<a href="/products">` in `creator-follow-button.tsx`) now uses `next/link`. For `ai`: `@openuidev/react-headless` marks `ai` as an optional peer and imports it only inside `parseUIMessageStream` for `vercelAIAdapter`; the app uses `fetchLLM` with `openAIMessageFormat` and never calls that adapter. `apps/web/next.config.ts` now maps the optional `ai` module to an empty module in webpack, so the build warning is gone without adding the unused SDK. If the assistant later uses `vercelAIAdapter`, add `ai@^6 || ^7`, remove that alias and add a test.
- **ID:** KI-081.
- **Fix commit:** this branch.
- **Proof:** `docs/reviews/code-review-2026-12-17.md`; `pnpm --filter @anan/web lint` exit 0 (0 errors, 74 `@next/next/no-img-element` warnings); `pnpm --filter @anan/web typecheck` exit 0; `pnpm --filter @anan/web build` exit 0 with no ESLint plugin warning and no `ai` module warning (webpack alias to an empty module in `apps/web/next.config.ts`).
- **Verified:** Local lint, typecheck and build. Not verified: the admin assistant flow in a browser (the `vercelAIAdapter` path is not used by the app), Staging, Production.
- **State:** Resolved in code; Staging and Production verification stay open.

### KI-082 Performance and analytics system is built but not runtime-verified
- **Severity:** P3 (additive observability; no existing flow depends on it, but the new migration and tracking are unproven at runtime).
- **Area:** Analytics / web / API / database.
- **Evidence:** New `modules/analytics` (aggregator, service, controllers, global `ApiMetricsInterceptor`), web `AnalyticsTracker` in the root layout, `/api/analytics/*` and `/api/admin/analytics` relays, Admin page `/admin/analytics`, and migration `20261217120000_performance_analytics` adding `PageViewDaily`, `AnalyticsVisitorDaily`, `WebVitalDaily`, `ApiMetricDaily`. Tracking starts only after Analytics cookie consent, respects Do Not Track, skips `/admin`, `/seller`, `/api`, `/_next`, stores no raw IP, user agent, query string or account id, and prunes rows past `ANALYTICS_RETENTION_DAYS` (default 90). Proof: API `analytics.spec.ts` 15/15, full API Jest 84 suites / 667 tests, API typecheck + `nest build`, web `analytics-client.test.ts` 4/4, web Vitest 55/55, web typecheck + ESLint + `next build`.
- **Action:** run two API replicas to confirm visitor dedupe, then run the Playwright suite and Staging before calling it verified.
- **ID:** KI-082.
- **Fix commit:** `5a1920d`.
- **Proof:** `docs/analytics/performance-analytics.md`; unit tests listed above. PostgreSQL 16.2 replay on 2026-12-17: 97 migrations applied from empty with `prisma migrate deploy`; `migrate status` up to date; `migrate diff` from database and from migrations with shadow DB both exit 0 (no drift). API started against the migrated database and reported ready. `POST /analytics/pageview` (3 valid, 1 refused for `/admin/secret`) and `POST /analytics/vitals` (valid LCP 1500, invalid metric 400) returned as expected; flushed rows landed in all four tables with 1 unique visitor for two views; `GET /admin/analytics?days=7` returned 200 with totalViews 3, totalVisitors 2, LCP GOOD 1500, and 12 API requests; no token 401, customer token 403. Real browser check on 2026-12-17 (Playwright Chromium headless shell 159, web dev server on :3000, API on :4000, PostgreSQL 16.2): with no consent decision and with rejected analytics consent there were 0 analytics requests; clicking `Accept all` sent `POST /api/analytics/pageview` (202) for `/`, navigating to `/categories` sent a second pageview (202), and `pagehide` sent 3 `POST /api/analytics/vitals` (202, LCP/FCP/TTFB plus INP on the next load); with `navigator.doNotTrack = "1"` and analytics consent there were 0 calls. `WebVitalDaily` stored real browser values (e.g. LCP 876/4104 ms on `/`, 380/5480 ms on `/categories`) with server ratings; `/admin/analytics` rendered Page views 7, Unique visitors 3, API requests 76 and the vitals table, and opening it sent no pageview for `/admin/analytics`.
- **Verified:** Local unit tests, typecheck, PostgreSQL migration replay, API runtime collection/Admin read, and real browser tracking plus Admin dashboard on PostgreSQL 16.2. Not verified: multi-replica flush and visitor dedupe, the full Playwright suite, Staging, Production.
- **State:** Partly verified (database, API and browser flows); multi-replica, full Playwright suite, Staging and Production still open.

### KI-083 Order history server-side filters and timeline are verified locally only
- **Severity:** P3 (customer-facing history change; no schema change and no money flow).
- **Area:** Orders / web / API.
- **Evidence:** `GET /customers/me/orders` now validates and applies server-side paging, status, search, date range and sort, returns tab counts and stays ownership-scoped; `GET /customers/me/orders/:id` returns an allow-listed `history` timeline and no raw `events`. Web `/orders`, `/orders/[id]` and `/account` Orders & Returns use the server-side list and timeline.
- **Action:** run the full Playwright suite and a Staging pass before calling it verified there.
- **ID:** KI-083.
- **Fix commit:** this branch.
- **Proof:** `docs/orders/order-history.md`; API `order-history.spec.ts` 30/30, API typecheck + `nest build`, web `order-history.test.ts` 7/7, web typecheck/ESLint + `next build`. PostgreSQL 16.2 + API runtime check with 24 orders and Playwright Chromium check on `/orders`, `/orders/[id]` and `/account?section=orders` (tabs/counts 24/18/4/2/1, search, last-30-days, oldest sort, page 2, timeline hides `COD_SETTLED`, 0 page errors).
- **Verified:** Local unit tests, typecheck, build, API runtime on PostgreSQL, and real browser on the dev server. Not verified: full Playwright E2E suite, Staging, Production.
- **State:** Partly verified (local only); Staging and Production open.

### KI-085 Commerce flow UI refresh is verified locally only
- **Severity:** P3 (visual and interaction polish only; money, stock, auth and API behaviour are unchanged).
- **Area:** Web cart, checkout, product-page delivery check (`apps/web/src/components/customer-cart.tsx`, `customer-checkout.tsx`, `delivery-pincode-check.tsx`, `globals.css`).
- **Evidence:** The three buying-flow surfaces now share the `.commerce-*` panel/button/motion classes in `globals.css`: 12px panels, 8px controls, tinted total card, live-estimate pill, shimmer skeletons, step progress bar, selected-option cards, fee/delivery-time highlight cards and a collapsible post-office detail block. Checkout quote refreshes are sequence-guarded so a slow earlier address cannot overwrite a newer one, and the summary shows "Updating live total…" while refreshing; the collapsed mobile summary header shows the payable total instead of only the goods subtotal. All existing labels and flows are kept.
- **Action:** re-run a mobile and tablet Playwright interaction pass (checkout steps 2–3, mobile summary expand) in an environment with system fonts, then run the full Playwright suite, Staging and Production.
- **ID:** KI-085.
- **Fix commit:** this branch.
- **Proof:** `docs/web/ui-ux-foundation.md`; web `tsc`, ESLint (0 errors), `next build`; Playwright Chromium desktop 1440x1000: `/cart` (Dhaka ৳70 / ৳2,560; Sylhet ৳120 / ৳2,610), `/checkout?address=...` preselect and review button `Place COD order · ৳2,610`, product postcode 1207 (৳70, 1–3 days); tablet 820x1180 and mobile 390x844: `/cart` and `/checkout` horizontal overflow 0; mobile product postcode 1207 overflow 0 with details toggle open; 0 page errors. Screenshots reviewed at all three sizes.
- **Verified:** Local typecheck, lint, build and browser checks listed above. Not verified: mobile/tablet checkout steps 2–3 and mobile summary expand interaction (headless Chromium crashed on missing-font fallback during those clicks), full Playwright E2E suite, Staging, Production.
- **State:** Partly verified (local only); Staging and Production open.

### KI-090 — Resend email is coded but live API needs the API key and a verified domain

- **Severity:** P2 (email verification links, order emails and commission notices stay unavailable or skipped on the live API until configured).
- **Area:** Transactional email / Resend.
- **Evidence (2026-12-18):** `EmailDeliveryService` supports `EMAIL_PROVIDER=resend` and the unit tests pass. The code is now merged and live (PR #68, Render `dep-dcim0td9fdbs73cbgo1g`), with `EMAIL_PROVIDER=resend` and `EMAIL_FROM=ANAN <onboarding@resend.dev>` set on Render. The connected Resend account has only a send-only key, so a new key could not be created from the integration. `RESEND_API_KEY` is still not set on Render. A test email from `onboarding@resend.dev` to the account owner was accepted (`id 01a289f2-41a4-7ccb-8f2b-6a3c0d598362`), but Resend refused other recipients with `403` because no sending domain is verified.
- **Next action:** verify a domain in Resend, create a sending API key, set `RESEND_API_KEY`, `EMAIL_FROM` and `EMAIL_PROVIDER=resend` on Render, push the code, redeploy, then send one real verification email.

### KI-089 — Uptime alerts are email only; no escalation or status page

- **Severity:** P3 (monitoring exists and detects outages, but paging depends on one email inbox).
- **Area:** Better Stack uptime monitoring.
- **Evidence (2026-12-18):** Both live monitors (`ANAN Web — Homepage` id `5442378`, `ANAN API — Readiness` id `5443495`) report `up`. They were created from the connected Better Stack account, so the repo script `scripts/better-stack-uptime.mjs` has not been run against the live API with `BETTER_STACK_API_TOKEN` yet. Alerts use the account email only (`sms`, `call`, `push` off), there is no escalation policy, and no public status page exists. The 300 s API check also keeps the Render free instance awake, which uses most of the 750 monthly free instance hours.
- **Next action:** add an SMS/call escalation policy or on-call channel in Better Stack, run the sync script once with a Uptime API token to prove live idempotency, and decide on a status page and the Render free-hour budget.

### KI-088 — Sentry is configured and deployed to the live sites — RESOLVED

- **Severity:** P3 (observability only; no user flow depends on it).
- **Area:** Error tracking / deployment.
- **Evidence (2026-12-18):** Sentry org `anan-49` projects `anan-web` and `anan-api` exist and the DSN env vars are present in the Vercel and Render builds. The code was merged in PR #68 (`bcd2ecb`) and deployed: Render `dep-dcim0td9fdbs73cbgo1g` is `live`, Vercel deployment `dpl_8vBx2LtweqMKkmqjXrT9svqU4Qrn` is `READY` on `https://anan-web.vercel.app`. Live `/api/v1/health/ready` answers ready, the new Google endpoint answers 400 for a short credential, and the web home page is 200 with CSP/HSTS headers. Sentry shows the earlier `anan-api` smoke test event. A real production error event after deploy has not been triggered yet.
- **Action:** next time a 5xx error occurs or after a deliberate staging test, confirm the event reaches `anan-api` / `anan-web`. No code change is pending.
- **ID:** KI-088.
- **Fix commit:** PR #68 merge `bcd2ecb`.
- **Proof:** live deploy status above; local `sentry.spec.ts` 4/4 and API/web builds from the PR.
- **Verified:** Local tests/builds and live deployment. Not verified: a post-deploy production error event, source map upload.
- **State:** Resolved in code and deployed; live event observation stays open.

## KI-087 — Google One Tap real sign-in is not verified yet

- Evidence (2026-12-18): Google One Tap code is merged on main. `GOOGLE_CLIENT_ID` is set on Render `anan-api` (deploy `dep-dcinpqflot8c73ah0eu0` live) and `NEXT_PUBLIC_GOOGLE_CLIENT_ID` is set on Vercel `anan-web` (production, preview, development). Live checks: Vercel `/login` HTML includes the client id; `POST /api/v1/auth/google/one-tap` with an invalid 120-char token answers 401 (was 503 before configuration). Real Google prompt/session not yet verified.
- Hardening (2026-12-18): One Tap refuses existing ADMIN/STAFF accounts (admin MFA cannot be bypassed) and handles a concurrent first sign-in via the unique email constraint. `google-one-tap.service.spec.ts` has 11 passing tests; API `tsc --noEmit` passes.
- Auth bridge reliability (2026-12-18): `/api/auth/google/one-tap`, `/api/auth/password/*`, `/api/auth/admin/login`, `/api/auth/otp/*`, `/api/admin/totp/*` now wait up to 75 s for the Render API (was 30 s), so a Render free-tier cold start or restart no longer shows "The authentication service is temporarily unavailable". The Better Stack readiness monitor pings the API every 5 minutes and keeps it awake.
- Admin first sign-in (2026-12-18): an ADMIN/STAFF account with a correct password but no second factor no longer dead-ends. The login screen starts guided authenticator (TOTP) setup with a 10-minute single-purpose setup token and issues the session only after the first 6-digit code is confirmed (`admin-totp-setup.spec.ts`, 4 tests; `item7-hardening.spec.ts` updated to expect the setup token and zero sessions). The production owner account currently has no phone/TOTP, so the first login will show this setup step; `OTP_PROVIDER=none` also makes verified-phone staff fall back to TOTP setup instead of failing SMS delivery.
- Next action: in Google Auth Platform → Audience → Test users add the Google account(s) used for testing, then sign in on `https://anan-web.vercel.app/login` with a customer Google account and verify the session/account creation. The OAuth client secret was posted in chat once and is not used or stored by the app; rotate it in Google Cloud Console.

## KI-086 Auth UI refresh is verified locally only
- **Severity:** P3 (visual and interaction polish only; auth, session, OTP and password behaviour are unchanged).
- **Area:** Web auth shell and forms (`apps/web/src/components/auth-layout.tsx`, `customer-auth-form.tsx`, `password-auth-form.tsx`, `globals.css`).
- **Evidence:** Sign-in/sign-up shell now uses `.auth-*` primitives (ken-burns background, floating accent orbs, staggered entrance, smooth step-indicator transitions, gentle card hover lift, reduced-motion-safe). Both OTP and password forms keep their ids, labels, aria and submit flows; only class names and motion were added. No auth logic changed.
- **Action:** run a desktop-width browser render (left panel), mobile/tablet interaction pass and the full Playwright suite; add a Figma file link for frame-level matching.
- **ID:** KI-086.
- **Fix commit:** this branch.
- **Proof:** `docs/web/ui-ux-foundation.md`; web `tsc` exit 0, ESLint 0 errors, `next build` exit 0; browser render of `/login` and `/signup` at 500px width with 0 page errors (console: expected 401 session + 403 manifest).
- **Verified:** Local typecheck, build and mobile-width browser render. Not verified: desktop left-panel render, mobile/tablet interaction, full Playwright E2E suite, Staging, Production, Figma frame-level matching.
- **State:** Partly verified (local only); Staging and Production open.

### KI-084 Dynamic delivery charge is verified locally only
- **Severity:** P3 (customer-facing pricing display and public estimates; checkout total logic itself was already authoritative).
- **Area:** Delivery pricing / cart / checkout / product page.
- **Evidence:** Public `/delivery/quote`, `/delivery/postcode` and `/customers/delivery-check` now share `quotePublicDelivery` (zone fee, weight steps, legacy threshold, active minimum-order/product rules with caps, seller rule scope). Checkout quote returns `grossFeePaisa` so cart and checkout summaries show delivery charge before offers, free-delivery discount and payable fee that add up. Cart now calls the quote endpoint per selected address; product postcode check sends product id and one-item weight and labels the result as an estimate. Cart FREE DELIVERY badges require an ACTIVE approved rule from the product's seller or platform.
- **Action:** run the full Playwright suite and a Staging pass before calling it verified there.
- **ID:** KI-084.
- **Fix commit:** this branch.
- **Proof:** `docs/commerce/cart-checkout-and-delivery.md`; API `public-delivery-quote.spec.ts` 7/7, delivery pricing/free-engine specs pass (29 tests across 3 suites), API typecheck + `nest build`; web `delivery-summary.test.ts` 5/5, web typecheck; PostgreSQL 16.2 + API check of weight fee + capped rule (৳70 + ৳5 − ৳30 = ৳45, before-offer ৳75) on all three public endpoints; Playwright Chromium on `/cart` (Dhaka ৳70/৳2,560 → Sylhet ৳120/৳2,610), `/checkout?address=...` preselect and total, product postcode 1207 (৳70, 1–3 days), 0 page errors.
- **Verified:** Local unit tests, typecheck, build, API runtime on PostgreSQL and browser on the dev server. Not verified: full Playwright E2E suite, Staging, Production.
- **State:** Partly verified (local only); Staging and Production open.

## Resolved in the 2026-12-18 SMS switch pass

- **Admin on/off switch for SMS OTP:** stored in `PlatformPolicy` key `auth.sms_otp` (default OFF, no migration). Admin console → Platform → "SMS OTP sign-in and verification" shows the toggle, SMS provider configured status, and refuses ON until `BULKSMSBD_API_KEY` + `BULKSMSBD_SENDER_ID` are configured on the API. Every change writes an `AUTH_SMS_OTP_UPDATED` audit row and needs `PLATFORM_MANAGE`. Public flag: `GET /auth/sms-policy`.
- **When OFF:** login, signup and seller login hide SMS-code links; `/login/reset` shows an off notice; phone sign-up signs in immediately without a code; SMS password reset and phone verification return `503 SMS verification is currently switched off.`; checkout requires a saved mobile number but skips SMS verification; account security hides the SMS panel. Password sign-in and Google One Tap are unchanged.
- **When ON:** requires a configured SMS provider; OTP sign-in, phone verification, SMS password reset and the checkout verification gate work as before. Admin/Staff phone-OTP second factor falls back to TOTP setup while SMS is off.
- **Proof:** `sms-otp-policy.spec.ts` 5 tests + `phone-change-passwordless.spec.ts` 2 tests; full API Jest 18 suites / 78 tests pass; API + web `tsc --noEmit` 0; web `next build` 0. Docs: `docs/authentication/dual-login.md`.
- **Still not verified:** live SMS delivery and toggling ON against production (provider still `OTP_PROVIDER=none`; the switch stays OFF until BulkSMSBD credentials are added).

## Resolved in the 2026-12-18 customer login pass

- **Customer login shared-IP 429 (`Too many requests. Please try again later.`):** Next.js auth proxies call the API server-to-server, so every visitor shared the Vercel egress IP against the API flood shield and per-IP auth counters. Render production now sets `API_AUTH_IP_LIMIT=2000` and raises the per-IP auth counters (`AUTH_OTP_REQUEST_IP_LIMIT=1000`, `AUTH_OTP_VERIFY_IP_LIMIT=1000`, `AUTH_PASSWORD_LOGIN_IP_LIMIT=1000`, `AUTH_PASSWORD_SIGNUP_IP_LIMIT=500`, `AUTH_PASSWORD_RESET_IP_LIMIT=500`). Per-phone (6), per-purpose (3), per-challenge (5 wrong codes) and per-account (5 failed passwords) limits are unchanged. See `docs/auth/rate-limiting.md`.
- **Adding a mobile number before the first purchase:** `POST /auth/phone/change` now accepts an optional password. Accounts with a password still must supply it; Google One Tap accounts (no password) can add a number from **Account → Account security** with only their signed-in session. The new number stays unverified until the SMS code is confirmed, and checkout still refuses a payable order until `phoneVerifiedAt` is set. `/api/account/me` now returns `hasPassword` so the form hides the password box for Google-only accounts. Proof: `phone-change-passwordless.spec.ts` 2 tests, API `tsc --noEmit` 0, web `tsc --noEmit` 0, web `next build` 0.
- **Blocked on SMS provider:** Render still has `OTP_PROVIDER=none`, and a live `POST /api/auth/otp/request` returned `503 Phone verification is not configured yet.` SMS sign-in and phone verification cannot send codes until `BULKSMSBD_API_KEY` and `BULKSMSBD_SENDER_ID` are set on Render and `OTP_PROVIDER=bulksmsbd` is enabled (or another supported SMS provider is configured).

## Resolved in the 2026-12-18 best-practices pass

- **Anonymous console 401s on `/api/account/me/cart` and `/api/chat/unread`:** the site header now loads those protected counters only after `/api/auth/session` reports a signed-in visitor, so anonymous page loads make no 401 requests.
- **429 on `/api/cms/public/announcement`:** public CMS GET responses are now cached for 60 s in the Next.js web proxy (`next.revalidate`, `Cache-Control: public, s-maxage=60, stale-while-revalidate=300`) and never forward a session cookie, so normal page views do not consume the API per-IP flood shield. Render `API_GENERAL_IP_LIMIT` is raised from the default 200 to 2000 (15-minute window) for the Vercel-proxied API.
- **Verified:** web `tsc --noEmit` 0; live checks after deploy recorded in PR #78.

## Resolved in the 2026-12-13 passes

- **Schema drift + seed failure:** `User.mfaEnabled`/`mfaSecret` existed only
  in the datamodel. Fixed by `20261213100000_schema_reconciliation`; empty-DB
  migrate + seed pass, `migrate diff --exit-code` = 0.
- **E2E demo card missing in the production build:** the workflow build step
  did not pass `ANAN_DEMO_LOGIN`; Playwright now passes 74/74 locally.
- **WCAG AA contrast failures site-wide:** muted grey and brand-shade text
  darkened; `e2e/accessibility.spec.ts` (axe) passes on five pages.
- **bKash pre-order advance never reached the ledger.**
- **Abandoned SSLCommerz / bKash checkouts held stock forever.**

## Not verified — do not claim

- Production AWS credentials, S3 bucket, CloudFront distribution, BulkSMSBD (or any SMS provider) credentials or courier credentials are configured.
- Production database migrations have been applied.
- Real online payment collection or automated refunds work.
- Backup restore, DR, availability SLO, load testing or formal security audit passed.
- Windows local runtime or Docker startup was exercised by this documentation change.
- A CI success is not production deployment or browser/UAT evidence.

## Resolution policy

Keep a concise resolved record with former issue/severity, PR/commit, exact CI/tests and any remaining operational action. Do not erase risk history without evidence.

### P1 — KI-091 R2 production storage is not wired for every upload path
- **Severity:** P1 (production uploads can fail or disappear on Render deploy/restart).
- **Area:** Media storage / R2 / CMS / chat / admin product uploads.
- **Evidence (audit 2026-12-18):**
  - `ProductImagesService.storageConfig()` hardcodes `https://${bucket}.s3.${region}.amazonaws.com` and ignores `S3_ENDPOINT_URL`, so signed product uploads and HEAD verification fail on R2.
  - Admin product creator/editor always call `/images/direct/stream`, which writes to `MEDIA_LOCAL_DIR` only; with S3/R2 configured the record gets a public R2 URL but no object exists in R2.
  - `SellerStoreService.uploadMedia()` throws in non-local mode; seller logo/banner upload is unusable with R2.
  - `CmsMediaStorageService` and `ChatService` write only to local disk; Render has no persistent disk, so CMS media and chat attachments are lost on deploy/restart and are not backed up.
  - `services/social-media-worker/app.py` has no `S3_ENDPOINT_URL`/path-style support; API preview validation only accepts `.amazonaws.com`, so R2 presigned previews fail.
  - A single public R2 custom domain would expose private prefixes (chat, quarantine, private CMS); public and private buckets must be split.
- **Impact:** Cloudflare R2 cannot safely serve all ANAN media yet; production media durability is incomplete.
- **Progress (2026-12-26, this branch):** `media-url.ts` now has one `s3ObjectLocation` builder; `ProductImagesService` signed upload URLs, HEAD verification and `publicMediaUrl` honor `S3_ENDPOINT_URL` with path-style bucket paths and never fall back to an AWS host when an R2 endpoint is configured. `SellerStoreService.uploadMedia` now writes the validated logo/banner bytes through the shared `MediaSweepService.putObject` driver (local, Supabase, S3/R2) instead of returning 503 in non-local mode. Admin direct product upload already uses the same `putObject` driver. Tests: `media-url.spec.ts` (3), `product-images-r2.spec.ts` (4), `seller-store-media.spec.ts` (2). Still open: `CmsMediaStorageService` and `ChatService` local-only writes, social-media worker/preview R2 endpoint support, sweep across both buckets, live R2 smoke.
- **Progress (2026-12-28, batch-6 slice 1, local):** private-bucket split implemented with safe fallback: chat/CMS via driver `visibility: "private"`, social quarantine signed into the private bucket, worker R2 endpoint/path-style with private quarantine read + public approved promotion, API preview validation accepts the configured endpoint host for the exact key (refuses other hosts/keys), dual-bucket orphan sweep (referenced private objects kept, orphans deleted from their own bucket), private read fallback to pre-split public copies, private delete removes both copies. Env names: `PRIVATE_S3_BUCKET`, optional `PRIVATE_S3_ENDPOINT_URL` (defaults to `S3_ENDPOINT_URL`), or `SUPABASE_PRIVATE_MEDIA_BUCKET` on the Supabase driver; region/credentials shared. Tests: `media-private-bucket.spec.ts` (10), `social-media-storage-r2.spec.ts` (6), worker Python 23; related Jest 10 suites/61, API tsc + nest build 0.
- **Action:** Owner creates the private bucket (no public domain), sets the env names above on Render API + worker host, then live R2/Supabase smoke (chat send/download, CMS upload/read, social quarantine preview/process, sweep dry-run); backfill or accept read-fallback for pre-split objects; production local-media preflight done in batch-6 slice 3 (warn + health-degraded by default, boot refusal via `MEDIA_STORAGE_STRICT=true` once storage verified — owner sets it).
- **ID:** KI-091.
- **Fix commit:** this branch (product/store media R2 slice).
- **Proof:** `apps/api/src/modules/sellers/media-url.spec.ts`, `product-images-r2.spec.ts`, `seller-store-media.spec.ts` (9 tests pass); API `tsc --noEmit` 0, `nest build` 0; API boot against local PostgreSQL 19 with migrations ready `/api/v1/health/ready` 200 and 0 ERROR lines.
- **Verified:** Local unit tests, typecheck, build and boot check only. Not verified: live R2 (R2 is not enabled in the Cloudflare account; API returned error `10042`), CMS/chat/worker paths.
- **State:** Partially fixed in code — product/store/CMS/chat/social paths are R2-aware with a private-bucket split and dual sweep; remaining: owner bucket/env setup, live R2 smoke, pre-split object backfill decision, owner enabling `MEDIA_STORAGE_STRICT=true` after storage verification.

### P1 — KI-092 Cloudflare edge security, DNS and Turnstile are not configured
- **Severity:** P1 (no custom-domain edge protection, no bot challenge, no edge rate limit; site runs on default Vercel/Render hosts).
- **Area:** Infrastructure/security front door.
- **Evidence (audit 2026-12-18):** Repository has no Cloudflare DNS/WAF/cache/Turnstile configuration; web/API public URLs are `anan-web.vercel.app` and `anan-api.onrender.com`. Cloudflare account exists, Turnstile list returns 0 widgets, zone list returns `403 9109 Invalid access token`, R2 is disabled (`10042`). Backend has no Turnstile siteverify service; web CSP (`apps/web/next.config.ts`) does not allow `https://challenges.cloudflare.com` in `script-src`/`frame-src`. Only some API routes set `Cache-Control: private, no-store`.
- **Impact:** No Cloudflare WAF/DDoS/rate-limit layer in front of auth/admin/payment endpoints; no Turnstile challenge; risk of caching personalized responses if cache rules are added without bypass rules.
- **Action:** Follow `docs/cloudflare/implementation-plan.md` Phases 2–4: attach owned domain and valid Cloudflare credential, configure DNS + Full (strict) TLS, cache bypass + WAF + edge rate limits with webhook exemptions, implement Turnstile server verification + widget + CSP, enable Web Analytics and add no-store guards for personalized API responses.
- **ID:** KI-092.
- **Fix commit:** none — audit and plan only.
- **Proof:** Cloudflare account/zones/R2/Turnstile checks and repository inspection; plan in `docs/cloudflare/implementation-plan.md`.
- **Verified:** Audit only. Not verified: domain, DNS proxy, TLS mode, WAF rules, Turnstile live verification (blocked on domain/Cloudflare token/R2 enablement/Turnstile keys).
- **State:** Open; blocked on external setup.

### P2 — KI-093 Admin flexible 2FA is partial: step-up, device alerts and suspicious-login checks are not implemented
- **Severity:** P2 (admin auth core is implemented; high-risk action step-up and advanced detection are not).
- **Area:** Admin authentication / two-factor security.
- **Evidence:** `docs/authentication/admin-auth-2fa.md` specifies new-device login alerts, suspicious-login extra verification and step-up authentication before payment refund, payout and role change. The implemented code covers email/password and Google admin sign-in, mandatory/optional TOTP policy, self-service TOTP settings, recovery codes, session revocation and security notifications. Step-up authentication infrastructure now exists: `AdminStepUpService` issues a short-lived (10-minute) HMAC-signed step-up token after re-authentication (password for password accounts; TOTP or recovery code for Google-only accounts) via `POST /auth/admin/step-up`; `AdminStepUpGuard` verifies the `X-Admin-Step-Up` header against the current session; `admin-step-up.spec.ts` covers issue/verify round-trip and refusal paths (5 tests). Enforcement is wired into refund review and payout review. New-device alerts use a composite IP + user agent fingerprint. Suspicious-login guard adds account lockout, distributed-attack and credential-stuffing detection. AuthIdentityLog gained a `userAgent` column (migration 20261220130000).
- **Impact:** A signed-in admin can perform refunds, payouts and role changes without a fresh second factor. New devices and suspicious logins are not separately alerted.
- **Action:** Wire `AdminStepUpGuard` into any new privileged endpoints; browser click-through and production verification of admin auth flows; live email delivery proof for new-device alerts.
- **ID:** KI-093.
- **Fix commit:** this branch (step-up infrastructure + guard + spec).
- **Proof:** `admin-step-up.service.ts`, `admin-step-up.controller.ts`, `admin-step-up.guard.ts`, `dto/admin-step-up.dto.ts`, `admin-step-up.spec.ts` (5 tests pass); `admin-step-up.guard.spec.ts` (3 tests); `admin-login.service.ts` (new-device + suspicious-login); `admin-suspicious-login.spec.ts` (4 tests); migration 20261220130000; API `tsc --noEmit` 0; auth Jest 15 suites / 65 tests pass.
- **Verified:** API Jest 18 suites / 78 tests pass; API and web typecheck pass; web build passes. Not verified: real Google admin sign-in, live security notifications delivery and browser click-through.
- **State:** Partially closed — step-up infrastructure implemented and unit-tested; enforcement wired into refund review and payout review with web clients (password or two-factor/recovery code for Google-only accounts). New-device login alerts (composite IP + user agent fingerprint) and suspicious-login guard (account lockout, distributed-attack and credential-stuffing detection) implemented. Guard enforcement tests (3) and recovery-code spending in Google-only step-up added. Remaining: browser/production verification and live email delivery proof.

## Resolved in the CLS layout pass

- **Announcement bar shifted the page when it arrived:** the site-wide announcement bar (`apps/web/src/components/cms/cms-announcement-bar.tsx`) rendered nothing until the client fetch finished, so the page below moved down when the bar appeared. The bar container now keeps a fixed minimum height (`min-h-[36px]`, matching its natural height) on storefront routes, so the reserved space is there before the announcement data arrives.
- **Hero carousel slide height changed between slides:** the slide wrapper now keeps the 16:5 ratio (`aspect-[16/5]`) on every slide, matching the link inside it, so slide changes do not change the banner height.
- **Vercel Speed Insights was not collecting metrics:** the site did not load the Vercel Speed Insights component, so no Real Experience Score / CLS data was collected. Added `@vercel/speed-insights` `^2.1.1` to `apps/web` dependencies; `apps/web/src/app/layout.tsx` imports `SpeedInsights` from `@vercel/speed-insights/next` and renders `<SpeedInsights />` in the root layout body.
- **Products loading skeleton did not match the product card:** the skeleton card image now uses `aspect-square`, matching the real `CatalogProductCard` image container.
- **Hero carousel indicator dots shifted layout:** the active dot previously grew from `w-1.5` to `w-4`, which changed the width of the dots row on every slide change. The dot now keeps a fixed `w-1.5` box and scales with `transform: scaleX(...)`, so the dots row no longer reflows.
- **Announcement bar reserved height was too small on mobile:** the bar now reserves `min-h-[52px]` on mobile (and `min-h-[36px]` from `sm` up), so multi-line announcements do not push the page down when they arrive.
- **Raw images lacked intrinsic dimensions:** CMS banner, hero slide, category, social-highlight and blog images now carry `width`/`height` and `decoding="async"`, so the browser can reserve space before the image bytes arrive.
- **Proof:** web `tsc --noEmit` 0; web ESLint on the changed files 0 errors (1 pre-existing `no-img-element` warning in `hero-carousel.tsx`); web `next build` compiled and generated 114 pages (build lint step printed `ESLint: Cannot convert undefined or null to object`, non-fatal in this environment). No web unit test files exist in this snapshot, so Vitest found no tests.
- **Not verified:** browser-measured CLS on real pages (no browser in this workspace), Playwright e2e rerun, real deployment.

## Customer authentication — 2026-12-19 update

- **ID:** KI-094 (updated).
- **Newly implemented:** Set ANAN Password (`POST /auth/password/set`) for Google-only accounts; Google sub tracking via `User.googleSub` with migration `20261219220000_customer_google_identity`; identity list (`GET /auth/identities`) and Google unlink (`POST /auth/identities/google/unlink`) with policy; security emails for password created, Google linked and Google unlinked; web proxy and security center UI for all three.
- **Still blocked:** Real email delivery (Render email provider not configured); live Google sign-in with configured test client; safe ownership-proof linking flow for existing password accounts (currently links by email without re-auth challenge); nonce handling for Google token; staging E2E.
- **Proof:** API `tsc --noEmit` 0; web `tsc --noEmit` 0; web `next build` 0; auth specs 18/18 pass.
- **State:** Partial — code-side gaps reduced; external verification pending.

## Customer authentication — safe linking update (2026-12-19)

- **ID:** KI-094 (updated again).
- **Newly implemented:** Safe ownership-proof linking in Google One Tap (password verification required before linking Google to an existing password account). Web UI password prompt added. `linkingRequired` response flag.
- **Still blocked:** Render email provider not configured (RESEND_API_KEY + EMAIL_FROM needed); live Google sign-in verification; nonce handling for Google token; staging E2E.
- **Email provider setup:** Set `RESEND_API_KEY` and `EMAIL_FROM` (or SMTP_HOST/SMTP_FROM) in Render environment variables, then redeploy. The code supports both Resend and SMTP.
- **Proof:** API `tsc --noEmit` 0; web `tsc --noEmit` 0; web `next build` 0; auth specs 97/97 pass.
- **State:** Partial — code-side gaps further reduced; external verification pending.

## Customer auth Google linking & nonce hardening (2026-12-19)

- **ID:** KI-094 (updated).
- **Implemented:** Safe ownership-proof linking in Google One Tap (password verification required before linking Google to an existing password account). Password and nonce passed through DTO, controller and web proxy. Nonce replay protection added to Google ID token verification. Web UI password prompt for Google linking. `linkingRequired` response flag.
- **Resolved:** Render email provider configured — `RESEND_API_KEY` set on `anan-api` service, `EMAIL_FROM=ANAN <onboarding@resend.dev>`, `EMAIL_PROVIDER=resend`, service redeployed (deploy `dep-dcjgfhtbedkc73fho8tg`, status `live`). Health check passed. No more "email provider is not configured" in logs.
- **Still blocked:** Live Google sign-in verification (needs Google test user added in Google Cloud Console); staging E2E verification; real inbox delivery proof for welcome/verification/reset/login-alert/password-changed/2FA emails.
- **Note:** `NEXT_PUBLIC_GOOGLE_CLIENT_ID` is already set on Vercel (production/preview/development) to `1070487496422-or19qi9os3d63l41e0l7u0audsera5d4.apps.googleusercontent.com`. Google OAuth client "ANAN Web Client" exists in Google Cloud Console. Live verification needs a test user added to the OAuth consent screen.
- **Proof:** API `tsc --noEmit` 0; web `tsc --noEmit` 0; web `next build` 0; auth specs 97/97 pass; google-one-tap spec 11/11 pass; Render deploy live; health check `{"status":"ready"}`.
- **State:** Code-side gaps resolved; email provider configured and deployed. External verification (live Google sign-in, inbox delivery proof, staging E2E) pending.

### P2 — KI-098 Admin tools deployed; Redis shared queue URL and signed-in admin check still pending
- **Area:** `services/anan-admin-tools`, `apps/api/src/modules/admin-tools`, `/api/admin/tools/*`, Admin `/admin/tools`.
- **Evidence:** Python service is live on Render `anan-admin-tools` (`srv-dckp6cd6e07s73cvvo4g`, deploy `dep-dckpcv2vcj2c73abdrm0`, commit `137add3`, Python 3.12.7). Live checks: `/health/live` 200 `{status: ok, queueBackend: memory}`; token-protected `/health/ready` 200; background image job queued→done (300px image); `/jobs/stats` worker alive; `/analyze/quality` 200 with `anan-admin-tools-v1` / `heuristic-v1` / timestamp; `/moderate/image` 200 via Cloudflare Workers AI `@cf/qwen/qwen3.8-27b` returning `{safe: true, issues: [], confidence: 1.0}`. `anan-api` deploy `dep-dckp6iec6qcc73dfima0` live on commit `fab06f1` with migration `20261227000000_admin_tool_runs`, `ANAN_ADMIN_TOOLS_URL=https://anan-admin-tools.onrender.com` and shared token; `/api/v1/admin/tools/system-health` answers 401 without a session. `RedisJobQueue` (BRPOP, shared state, 24h TTL) is built and unit-tested (pytest 16/16).
- **Impact:** `REDIS_URL` is not set on `anan-admin-tools`, so image jobs use the single-process memory queue: queued jobs are lost on restart and the queue cannot serve more than one worker/instance. Admin signed-in browser check of `/admin/tools` was not run (no admin credentials here). Cloudflare Workers AI model `@cf/meta/llama-3.2-11b-vision-instruct` needs a one-time licence agreement, so the default is the non-gated `@cf/qwen/qwen3.8-27b`; moderation stays advisory and never approves or rejects a product.
- **Action:** Create a Render Key Value (Redis) instance in the Render dashboard and set its internal Redis URL as `REDIS_URL` on `anan-admin-tools` (or set `ANAN_REDIS_URL`), redeploy, and confirm `/health/live` reports `queueBackend: redis`. Then run a signed-in admin check of `/admin/tools` (product run, bulk CSV, image job, history) on production.
- **ID:** KI-098.
- **Fix commit:** `fab06f1` (service, tools, console), `137add3` (qwen vision model).
- **Proof:** Python pytest 16/16; API `prisma validate` 0, `tsc --noEmit` 0, `nest build` 0; web `tsc --noEmit` 0, `next build` 0; live Render checks above. Not verified: Redis backend live, signed-in browser check of `/admin/tools`, migration state on production database beyond the successful API deploy.
- **State:** Open — only `REDIS_URL` and the signed-in browser check remain.

### P1 — KI-095 Product Studio has the branded workspace UI and version history, but the wider AI/media/bulk feature set is not built
- **Area:** Seller Product Studio / Admin product authoring.
- **Evidence:** `apps/web/src/components/product-builder.tsx` renders the brand v2 eight-step workspace (Basic info, Category & attributes, Media Studio, Variants, Pricing, Inventory, Shipping & policies, SEO & publishing) with completion header, live card preview, listing readiness and deterministic smart checks. `apps/web/src/lib/product-studio.ts` + `product-studio.test.ts` cover slug, variant-row, readiness and smart-check helpers (10 tests). Product version history + restore is now built (see KI-096). Existing server DTOs, product code/SKU automation, picture upload and Admin approval flow are unchanged.
- **Impact:** Sellers and Admin get the workspace layout, honest local checks, saved-version restore, duplicate-product detection and (batch 7 slice 1, local only) seller bulk CSV export + draft-only import. AI description/SEO/attribute generation, background removal, image quality/duplicate-image detection, scheduled publishing, bulk edit of existing listings and the product approval-queue redesign from the wider brief are not implemented. The UI must not be described as having those features.
- **Action:** AI enrichment behind a feature flag and provider key (owner must choose a provider; no product-AI env names exist yet — social-studio's `SOCIAL_AI_URL`/`SOCIAL_AI_TOKEN` are not a product-content provider), then bulk price/stock edit with re-approval semantics. Do not add fake AI output or bypass Admin review.
- **ID:** KI-095.
- **Fix commit:** this branch (workspace UI + pure helpers + tests; version history slice separate).
- **Proof:** web `tsc --noEmit` 0; web ESLint 0 errors on changed files (3 pre-existing `<img>` warnings); `npx vitest run src/lib/product-studio.test.ts` 10/10; `next build` 0; dev `/seller/products/new` HTTP 200 before client auth redirect. Not verified: signed-in browser visual check, real API save round-trip, mobile device.
- **State:** Partially implemented — workspace presentation, deterministic checks, version history, duplicate detection and seller bulk CSV (batch 7 slice 1, local only, not pushed/deployed; `product-bulk-csv.spec.ts` 13/13, sellers Jest 64/64, local signed-in import/export proof in `anan-preview/bugfix-batch-7/`).

### P1 — KI-097 Media Studio staging: crop, abandoned-upload cleanup and browser/DB proof pending
- **Area:** Product Studio Media Studio (Seller + Admin), `product-media` API routes.
- **Evidence:** new `ProductMediaUpload` model and migration `20261222000000_product_media_staging`; `ProductImagesService` staging methods and `SellerProductsService.attachStagedMedia`; shared `media-studio.tsx` with tabs, upload-before-save, default picture, colour galleries, alt edit, reorder, replace, rotate and delete; seller/admin proxies under `/api/seller|admin/product-media`; duplicate-name endpoints and warnings; default-picture validation in seller submit and Admin review.
- **Impact:** Crop is built (rotate 90° plus aspect-ratio crop) and is wired in Media Studio; uploaded colour pictures on an edited listing must still match an already saved variant colour. Migration is not applied to the local database (no PostgreSQL here), but CI empty-database replay passed and the Render production deploy applied it.
- **Action:** Add crop, then signed-in browser proof of upload → default → colour gallery → save draft → publish validation. Stale staging rows/files are now swept (`referencedKeys` includes staged keys; rows older than 7 days are dropped on apply).
- **ID:** KI-097.
- **Fix commit:** this branch.
- **Proof:** API `prisma validate`, `tsc --noEmit`, `nest build` 0; web `tsc --noEmit`, ESLint 0 errors, `next build` 0; `product-version.spec.ts` 11/11 (duplicate detection, staged-media attach, default-picture validation); `product-studio.test.ts` 10/10. CI empty-database migration replay passed on PR #90; Render production deploy `dep-dck49e56e07s73epku00` is live. Not verified: signed-in browser and mobile view, real upload/staging round-trip.
- **State:** Code complete on this branch; migration replay and browser proof pending.

### P1 — KI-096 Product version history + restore: API + tests done, migration not applied and browser path not checked
- **Area:** Seller Centre `/seller/products/[productId]`, Admin `/admin/products/[productId]`, API `sellers` module.
- **Evidence:** `ProductVersion` model + migration `20261221000000_product_version_history`; `SellerProductsService` version recording (`recordVersion`) on create/update/submit/archive/restore/publish/review/version-restore; seller and Admin `GET …/versions` + `POST …/versions/:version/restore`; `apps/api/src/modules/sellers/product-versions.ts` snapshot reader/diff/sanitiser; `apps/web/src/components/product-versions.tsx` panel; seller catch-all proxy rules for `changelog`, `versions`, restore; new Admin proxies under `/api/admin/products/[id]/versions`. Docs: `docs/sellers/seller-product-management.md` ("Version history").
- **Impact:** Without the migration applied, the API throws on the new table. The restore path was proven only against fake-Prisma unit tests, not a real PostgreSQL run or a signed-in browser.
- **Action:** Apply the migration, then signed-in check of seller/Admin save → version list → restore (live listing goes back to `PENDING_APPROVAL`), and run the migration replay on an empty database.
- **ID:** KI-096.
- **Fix commit:** this branch (uncommitted).
- **Proof:** `product-version.spec.ts` 8/8; API `tsc --noEmit` 0; `nest build` 0; web `tsc --noEmit` 0; web ESLint 0 errors on changed files; `next build` 0. Not verified: migration replay on a real database, real API save/restore round-trip, concurrent saves against real PostgreSQL, signed-in browser click-through, mobile view.
- **State:** Code complete on this branch; migration unapplied; browser verification pending.

### P1 — KI-104 Seller pickup booking ignores the default pickup preference, has no per-order pickup, no snapshot and hard-deletes addresses
- **Area:** `apps/api/src/modules/delivery/delivery.service.ts` (`bookDelivery` :1754), `seller-couriers.service.ts` (pickup CRUD :326-407), `delivery.controller.ts` (:332-379), `seller-couriers.tsx`, `apps/api/prisma/schema.prisma` (`SellerPickupAddress`, `CourierShipment`).
- **Evidence:** `docs/seller-address-pickup-logistics-audit.md` (Phase 0 audit). `bookDelivery` reads `findFirst({ sellerId }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }])` and never reads `SellerCourierPreferences.defaultPickupAddressId`. No DTO or UI field selects a pickup per order. `deletePickup` hard-deletes; shipment link is `onDelete: SetNull`. Shipment stores only `pickupAddressId`, no pickup snapshot. Pickup address has no type, active flag, verification, geo IDs, coordinates, schedule or warehouse.
- **Risk:** Wrong pickup address is used; a seller cannot route a specific order from a chosen warehouse; historical pickup data is lost; no Admin control over fraudulent or incomplete pickups.
- **Action:** Done on this branch: booking now uses `SellerCourierPreferences.defaultPickupAddressId`, then `isDefault`, then the oldest active pickup, and refuses when no active pickup exists; shipments save an immutable `pickupSnapshot`; pickup delete archives (`isActive=false`, `archivedAt`) instead of hard delete; pickup rows take geo IDs, coordinates, instructions and server geo validation; per-order pickup selection is wired in the seller orders screen. Remaining: warehouse/schedule/verification fields, Admin pickup centre, hard-delete refusal test, UI geo picker.
- **ID:** KI-104.
- **Fix commit:** this branch (Phase 2 partial backend).
- **Proof:** audit report `docs/seller-address-pickup-logistics-audit.md`; `address-rules.spec.ts`; API `tsc --noEmit`, `nest build`, Jest delivery + COD + MFS 15 suites / 127 tests pass; web `tsc --noEmit`.
- **Verified:** Local code and tests only. Not verified: migration replay, live booking, signed-in browser.
- **State:** Partly fixed — default pickup, archive and pickup snapshot done; Phases 3–14 remain.

### P1 — KI-103 Courier recipient mapping uses seller-level identifiers, fake fallbacks and wrong-provider IDs
- **Area:** `apps/api/src/modules/delivery/delivery.service.ts` (`recipientOf`, `bookDelivery`), `courier-client.ts` (`book`), `apps/api/src/modules/customers` (address CRUD, checkout snapshot), `seller-delivery.tsx`.
- **Evidence:** `docs/customer-address-courier-audit.md` (Phase 1 audit). `recipientOf` falls back to `"Dhaka"`, `"Bangladesh"`, `"Unknown"`, `"Customer"`. Pathao `recipient_area` can take `ids.redxDeliveryAreaId`; CarryBee `city_id/zone_id/area_id` take Pathao identifiers; one seller identifier set serves every destination. `bookDelivery` ignores `SellerCourierPreferences.defaultPickupAddressId`. `addressSnapshot` has no geo IDs, alternate phone or version. No `CourierLocationMapping` table, no server geo validation, no address test suites.
- **Risk:** A parcel can be booked with a guessed city or another provider's ID. A seller cannot serve customers in two districts with Pathao/REDX/EcoCourier. Wrong pickup is used. Historical address/pickup data can be lost when the seller edits a row.
- **Action:** Done on this branch: additive migration `20261231000000_address_mapping_phase2` (`CustomerAddress` alt phone/note/type, `Order.addressSnapshotVersion`, pickup geo fields + `isActive`/`archivedAt`, `CourierShipment.pickupSnapshot`/`addressSnapshotVersion`, new `CourierLocationMapping`); one shared phone normalizer (`common/bd-phone.ts`, now handles +880/880/00880) used by delivery and MFS; server geo validation (`common/bd-geo.ts`) on customer addresses, pickups and booking; snapshot helper v2 used by checkout and pre-order; strict recipient normalizer with no fake fallbacks or silent truncation; booking resolves location by verified mapping then the seller's own IDs for the same provider only (Pathao/CarryBee/REDX separated, REDX area no longer leaks to Pathao); EcoCourier fake city/thana removed; CarryBee weight uses the real parcel weight; Admin location mapping API + page `/admin/delivery/location-mappings`. Remaining: stepper/mapping UI geo picker, address correction audit, Admin booking-failure view, webhook PII retention review, full matrix tests.
- **ID:** KI-103.
- **Fix commit:** this branch (Phase 2 + wrong-provider-ID + default-pickup fixes).
- **Proof:** audit report `docs/customer-address-courier-audit.md` §13; `address-rules.spec.ts`; API `tsc --noEmit`, `nest build`, Jest delivery + COD + MFS 15 suites / 127 tests pass; web `tsc --noEmit`.
- **Verified:** Local code and tests only. Not verified: migration replay on PostgreSQL, live courier booking, signed-in browser.
- **State:** Partly fixed — Phase 2 schema/validation/snapshot, mapping resolver and admin mapping page, and wrong-provider-ID fixes are in code; Phases 3–4, 9–10 remain.

### P1 — KI-102 Paperfly integration: central account, webhook header, booking fields and reconciliation are missing
- **Area:** `apps/api/src/modules/delivery` (Paperfly cases in `courier-client.ts`, `delivery.service.ts`, `seller-couriers.service.ts`, `paperfly-charge.ts`), Admin and Seller delivery screens.
- **Evidence:** `docs/shipping/paperfly-integration-audit-2026-12-26.md` (phase P1 audit). Seller-owned booking, exchange fields, tracking, cancel and webhook dedupe exist. Missing: central Paperfly account row and Admin form/dashboard, webhook monitor, API health rows for Paperfly, scheduled tracking worker, per-event timeline, COD split by account type and remittance evidence. The booking request does not send the documented optional `custAltPhone` and `specialInstruction` (the library type has no fields for them). `mapGenericStatus` maps `parcel.partial` and `parcel.exchange` to UNKNOWN. The library `PaperflyWebhookHandler.verify` and `handleWebhook` read `x-paperfly-webhook-secret` (and Bearer auth), while Paperfly sends the value in `PFL-Courier-Signature`; the library compare is not constant-time.
- **Risk:** A real Paperfly webhook using the documented header is rejected today. An Admin cannot see or test a central account. Partial-delivery and exchange events do not change status. Weight unit (`max_weight` sent in kg) and `packagePrice` meaning are not confirmed by Paperfly.
- **Action:** Rotate the `paperflykey` pasted into the request (call Paperfly 09613300800). Done in P2+P3: optional `custAltPhone` / `specialInstruction` in the booking payload (sent when present; no ANAN source field yet), `PFL-Courier-Signature` accepted with constant-time compare, `parcel.partial` / `parcel.exchange` mapped to DELIVERED, central Paperfly account on `CourierAccount` with test, credential rotation audit, health rows and Admin page `/admin/delivery/paperfly`. Remaining: booking switch to the resolver (P5/P6), webhook monitor (P9), tracking worker and timeline (P8), COD remittance evidence (P10). Ask Paperfly whether the header carries the raw secret or a signature before adding HMAC verification; the document shows no sandbox host, so do not invent one.
- **ID:** KI-102.
- **Fix commit:** this branch (P1 audit, P2 + P3 code changes).
- **Proof:** audit report `docs/shipping/paperfly-integration-audit-2026-12-26.md` §9; `prisma validate`, API `tsc --noEmit`, `nest build`, Jest delivery + COD 14 suites / 117 tests, web `tsc --noEmit` and ESLint on changed files all pass.
- **Verified:** P1 audit + P2/P3 source changes. Not verified: live Paperfly call, migration replay, signed-in browser run.
- **State:** Partly fixed — P1–P12 complete (P4–P12 shipped 2026-12-26: booking validation, webhook inbox, tracking worker, COD remittance evidence). See feature_status.md "Paperfly P4–P12 backend" entry.

### P1 — KI-101 RedX integration: central account, stores, quotes, webhook verification and COD split are missing
- **Area:** `apps/api/src/modules/delivery` (RedX cases in `courier-client.ts`, `delivery.service.ts`, `seller-couriers.service.ts`), Admin and Seller delivery screens.
- **Evidence:** `docs/shipping/redx-integration-audit-2026-12-26.md` (phase R1 audit). A seller-owned RedX path exists, but there is no central RedX account row or Admin management page, no store table, no area cache, no stored price quote, no bilingual immutable tracking timeline, no webhook monitor, no COD split by account type and no scheduled tracking sync. The webhook verifier (`RedXWebhookHandler.verify` and `delivery.service.handleWebhook`) checks the `API-ACCESS-TOKEN` header against the secret, while the supplied RedX document says RedX puts credentials in the callback URL query string (`?token=`).
- **Risk:** A real RedX callback that follows the document is not verified by the current check, and a secret in the query string can reach proxy/access logs unless it is redacted. Admin cannot see or test a central RedX account, and there is no own-data proof of store ownership or area validity at booking time. COD ownership by account type is not yet recorded in settlements.
- **Action:** Rotate the sandbox and production tokens that were pasted into the request (never reuse them). Done in R2: central `CourierAccount` row (encrypted token, test via `GET /pickup/stores`, token health, `RedxStore` sync, Admin page `/admin/delivery/redx`, API health rows) and the RedX webhook check now accepts the documented `?token=` query value (constant-time, query not stored or logged) plus the header; `adminOverview.webhookConfigured` counts env OR saved secret. Remaining: booking switch to the resolver (R5), seller RedX centre (R3), area cache and quote snapshot (R4), bilingual timeline, webhook admin view and Replay test (R6), COD split/remittance (R7), scheduled tracking sync (R8).
- **ID:** KI-101.
- **Fix commit:** this branch (R1 audit only, uncommitted).
- **Proof:** audit report `docs/shipping/redx-integration-audit-2026-12-26.md`; source, schema and `routexpress-bd@1.2.1` reading; repo check for the pasted JWT pattern found only the gitignored `.env.local` key `REDX_API_KEY_SANDBOX`.
- **Verified:** R1 audit + R2 source changes. `prisma validate`/`generate`, API `tsc --noEmit`, `nest build`, delivery + COD Jest suites, web `tsc --noEmit` and ESLint passed. Not verified: migration replay, live RedX call, browser run.
- **State:** Partly fixed — R1 and R2 complete; R3–R10 not started.

### P1 — KI-100 Pathao integration is only at the central-account phase
- **Area:** `apps/api/src/modules/delivery/pathao`, Admin `/admin/delivery/pathao`, Seller Centre Pathao screens.
- **Evidence:** Phase 4 added the central Pathao account row, token lifecycle with refresh rotation under a row lock, store list sync with provider-only approval, API health log and an Admin page. Source reading confirms there is still no `POST /v2/stores`, no city/zone/area cache, no `POST /v2/merchant/price-plan`, no bulk booking, no reverse pickup, no batch tracking with `bulk_item_index` mapping, no `store.created`/`store.updated` handling and no Pathao webhook handshake handler. Booking still calls the RouteXpress client with the server env credentials, so the central account row is not the booking account yet.
- **Risk:** An Admin can now configure and test a central Pathao account and see its stores, but a parcel is still booked with the env credentials. Token rotation is implemented and tested, yet the login path in use returns no refresh token, so in practice the flow re-signs in after the token expires. Anyone reading the feature list could wrongly assume booking moved to the database account.
- **Action:** P5 part done on this branch: booking uses the resolved account (seller account or central `CourierAccount`), the RouteXpress Pathao client is removed and `PathaoHttp` is the single client. Remaining: `POST /v2/stores` with `PENDING_PROVIDER_APPROVAL`, location cache and server-side validation, `price-plan` quote with stored snapshot, bulk booking, reverse pickup, batch tracking, tracking sync and the two-step webhook handshake (202 + secret, then signature on real events), seller Pathao screen.
- **ID:** KI-100.
- **Fix commit:** this branch (Phase 4, uncommitted).
- **Proof:** `docs/shipping/pathao-integration.md`; `pathao-rules.spec.ts`, `pathao-token.spec.ts` (rotation, single refresh for two callers, refusal, login fallback, scope isolation), `pathao-accounts.spec.ts` (no secret in the view, create guards, store row parsing); Jest `src/modules/delivery` + `cod-payout-recon.spec.ts` 7 suites / 68 tests; API `tsc --noEmit` 0, `nest build` 0; web `tsc --noEmit` 0, ESLint 0 on changed files; `prisma validate` 0.
- **Verified:** Local unit tests and type checks only. Not verified: migration `20261229000000_pathao_central_accounts` on a real database, any live Pathao call, signed-in browser, `next build` (OOM on this VM).
- **State:** Open — Phase 4 and the P5 booking wiring are in code on this branch (booking now uses the resolved account; 82 delivery/finance tests pass). The rest of P5–P10 remains. Not verified: any live Pathao login or booking.

### P1 — KI-099 Delivery permission engine and seller-account approval are not implemented
- **Area:** `apps/api/src/modules/delivery`, Admin `/admin/delivery`, Seller `/seller/delivery`.
- **Evidence:** `docs/shipping/delivery-system-audit-2026-12-25.md` (Phase 1 audit of the delivery brief). Source reading shows `SellerCouriersService.bookingAccess()` uses any active seller account, else falls back to the platform env account whenever the provider is enabled; there is no `CourierPermission` table, no global switch for seller-owned credentials, no provider-wise or seller-wise permission, no `CourierAccountApproval` (only the technical `connectionStatus`), no `CourierAccount` row for central accounts, no `accountType`/account snapshot on `CourierShipment`, and no typed booking error codes.
- **Risk:** A seller can connect and book with personal credentials without Admin consent, central fallback cannot be forbidden per seller or per provider, and a permission change cannot be shown to leave old shipments intact because no permission/policy records exist to change. Isolation and refusal paths for delivery have no tests beyond `courier-webhook-replay.spec.ts`.
- **Action:** Phase 2 (engine + API) and Phase 3 (Admin UI) are now in code (see below). Seller-wise override UI (`PUT /admin/delivery/permissions/sellers/:sellerId`) is now in code on the Admin permissions page (`admin-courier-permissions.tsx`, `courier-permissions-ui.ts`). The pickup input is now passed into the resolver in `delivery.service.ts` (pickupAllowed). Next: serviceability input into the resolver (needs a verified provider serviceability endpoint; no endpoint is guessed), then the remaining phases. Do not start bulk booking, health monitoring or the COD account-type split before those two resolver inputs exist.
- **ID:** KI-099.
- **Fix commit:** this branch (Phase 2 and Phase 3, uncommitted).
- **Proof:** Phase 1 audit `docs/shipping/delivery-system-audit-2026-12-25.md`; Phase 2/3 `docs/shipping/courier-permissions.md` with `courier-account-resolver.spec.ts` 21/21, `courier-account-queue.spec.ts` 12/12, Jest `src/modules/delivery` + `cod-payout-recon.spec.ts` 4 suites / 40 tests, API `tsc --noEmit` 0, `nest build` 0, web `tsc --noEmit` 0, web ESLint 0 on changed files, Vitest `courier-permissions-ui.test.ts` 27/27, `prisma validate` 0. `next build` compiled but was OOM-killed during its type-check step on this 4 GB VM (`--no-lint` and a 1024 MB heap also failed), so a full production web build is not verified here.
- **Verified:** Local typecheck, API build and unit tests only. Not verified: migration `20261228000000_courier_permissions_and_approval` on a real database, any live provider call, signed-in browser run of `/admin/delivery/permissions` or `/admin/delivery/approvals`, a completed web production build in this environment.
- **State:** Open — engine, approval API, Admin permission page, Admin approval queue, seller approval display, seller-override UI and pickup input into the resolver shipped on this branch; migration replay, browser/live proof and the resolver's serviceability input still missing.

## KI-106: RESOLVED — shipment-status customer SMS rows have a dispatcher (2026-12-26)

- Evidence: `DeliveryService.applyStatusUpdate` writes a `CustomerNotification`
  row with `status = PENDING` for OUT_FOR_DELIVERY, DELIVERED,
  DELIVERY_FAILED and RETURNED. The only existing sender,
  `CustomerNotificationHandler.notifyOrderPlaced`, handles the order-placed
  message. No worker reads PENDING shipment-status rows.
- Effect: the rows are an accurate queue record, but no SMS leaves the server
  for a shipment status until a dispatcher exists.
- Fix: `CustomerSmsDispatcher` sends PENDING `shipment:` rows each minute.
  Env: `CUSTOMER_SMS_DISPATCH_ENABLED`, `CUSTOMER_SMS_DISPATCH_INTERVAL_MS`,
  `CUSTOMER_SMS_DISPATCH_BATCH`. No provider: SKIPPED; gateway error: FAILED
  and the batch continues. Tests: `customer-sms-dispatcher.spec.ts` (4).

## KI-107: Courier pickup API is not wired

- Evidence: Pathao's published merchant API list has no pickup-request
  endpoint (issue-token, stores, city/zone/area lists, price-plan, orders,
  orders/bulk, order info). A third-party Steadfast npm SDK mentions
  `POST /create_pickup_request`, but it needs panel-side `address_id` and
  `police_station_id` that ANAN does not store, and it is not the official
  guide. Decision record: `docs/shipping/courier-pickup-api-decision.md`.
- Effect: no real courier pickup is scheduled by `POST
  /sellers/me/delivery/pickup-batches` or the handover button.
- Next action: get the official pickup endpoint, auth and body from each
  courier, add a pure payload builder plus mocked HTTP test, then call it from
  a new `requestPickup` step. Never guess the endpoint.

## KI-108: RESOLVED — SMS dispatcher claims a row before send (2026-12-26)

- Evidence: `CustomerSmsDispatcher` sends the SMS, then updates the row to SENT.
  If that update fails, the error is logged and the row stays PENDING, so the
  next tick sends the same text again. Two API instances can also pick the same
  PENDING row because there is no claim step.
- Effect: a rare duplicate SMS. No wrong recipient and no money impact.
- Fix: `CustomerNotificationStatus.SENDING` plus an atomic `updateMany` claim
  (`PENDING` → `SENDING`, count must be 1). A claim older than
  `CUSTOMER_SMS_CLAIM_LEASE_MINUTES` (default 10) returns to `PENDING`.
  Migration: `20270107000000_sms_sending_claim`. Tests: 5 in
  `customer-sms-dispatcher.spec.ts`. Not applied to a database here.

## KI-109: Sundarban manual courier Phase 1+2 is unverified

- Evidence: new models `SundarbanBranch`, `SundarbanBatch`, `SundarbanBatchItem` and migration `20270109000000_sundarban_manual_courier` (applied to Supabase staging, verified via `_prisma_migrations`); seller/admin endpoints and proxies; CSV export with the exact 9 columns; returns (by item/order/CN), tracking import, COD reconciliation, cost calculator. Backend compile checks pass (`prisma validate`, `prisma generate`, API `tsc --noEmit`, `nest build`); Sundarban spec 15 tests pass; web tsc 0, ESLint 0.
- Risk: no seller/admin browser session; no XLSX template fill (no approved library); no handover sheet PDF (no PDF library); Supabase Storage upload not verified live (needs `SUPABASE_SERVICE_ROLE_KEY` on Render).
- Action: run seller/admin browser checks; add approved XLSX/PDF library or keep CSV/manual; set `SUPABASE_SERVICE_ROLE_KEY` on Render and verify upload.
- ID: KI-109.
- Fix commit: this branch.
- Verified: Local typecheck/build/test + migration applied to Supabase staging + Sundarban tables verified via read-only query. Not verified: browser, live upload, staging full QA.
- State: Open (partial — migration applied and verified).

## KI-110: Vercel production build hang (RESOLVED)

- Evidence: Production deploys failed with `ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL` because static prerendering of `/cart`, `/checkout`, `/blog`, `/account`, `/sitemap.xml` hung when SiteHeader fetched categories/CMS navigation from a slow Render backend, exceeding the 60s per-page static-generation limit.
- Fix: mark `/cart`, `/checkout`, `/account`, `/sitemap.xml` `force-dynamic`; add `AbortSignal.timeout(8000)` to category-tree, CMS, blog, stores, digital, sell, social, llms.txt, commerce-policy, platform fetches. Commit `1f062cf` (PR #100) merged to `main`.
- Verified: local web build passes (163 pages); production deployment `dpl_24rf1RAwaJbPjq9hkzApHHa3VMaJ` state READY, readySubstate PROMOTED, aliases assigned (`anan-web.vercel.app`).
- State: Resolved.

## KI-111: Homepage monitor 30s timeout — storefront server fetches had no timeout (RESOLVED IN CODE, DEPLOY PENDING)

- Incident: Better Stack monitor `ANAN Web — Homepage` (`https://anan-web.vercel.app/`, monitor `5442378`) reported `Timeout (no headers received)` at the 30s request limit from Australia, North America and Europe starting 2026-12-26 23:02 GMT+6 (17:02 UTC). Acknowledged 23:05, resolved by the site owner 23:06 GMT+6. Vercel runtime logs were not available to this agent.
- Root cause: `apps/web/src/app/page.tsx` `getJson` called `fetch(..., { cache: "no-store" })` with no abort signal, so a slow or cold Render API stalled the `force-dynamic` homepage SSR until the platform 30s limit. The KI-110 timeout fix missed the homepage and 14 other server-side fetches (categories, deals, products, product detail, digital orders/subscriptions, admin/seller product forms, session and auth helpers).
- Fix: new `apps/web/src/lib/server-fetch.ts` (`serverFetch`, default `AbortSignal.timeout(8000)`, keeps caller options and caller signal). Applied to the homepage and all 14 other server-side fetches.
- Regression tests: `apps/web/src/lib/server-fetch.test.ts` (3) — sends an abort signal, aborts a slow response, keeps a caller signal.
- Verified locally: web `tsc --noEmit` exit 0; Vitest 3/3; ESLint on the 17 changed files exit 0; `next dev` homepage against a local API that stalls 30s returned HTTP 200 in 16.2s steady state and rendered the full page. No pre-fix timing was measured.
- Not verified: Vercel production response after deploy, Vercel function logs, Better Stack recovery check.
- Next action: merge the PR, deploy, and confirm the homepage monitor stays `up` and a stalled API still returns the fallback page before 30s.
- State: Open in production (code fixed and locally verified).

## KI-112: API proxy routes had no upstream timeout (RESOLVED IN CODE, DEPLOY PENDING)

- Evidence: 113 non-streaming `apps/web/src/app/api/**/route.ts` files made 123 upstream API fetches with no abort signal. Existing account, payment and auth-login/OTP/session routes already had explicit 30s or 75s timeouts; streaming routes are separate.
- Risk: a slow or cold API could hold a browser action or same-origin request open until the platform limit, with no readable error from the proxy.
- Fix: new `apps/web/src/lib/proxy-fetch.ts` (`proxyFetch`, default `PROXY_FETCH_TIMEOUT_MS = 30000`) delegates to `serverFetch` and keeps caller options and signals. Applied to all 113 non-streaming route files. Twelve streaming routes (chat SSE, media/image downloads, direct image uploads, seller store upload, cms/social media) stay unchanged because a fixed timeout would cut off an in-progress transfer. Existing explicit timeouts (including 75s auth routes for Render cold starts) were not changed.
- Regression tests: `apps/web/src/lib/proxy-fetch.test.ts` (2), `apps/web/src/lib/api-proxy-timeout.test.ts` (3, scans all route files and allows only the streaming list), existing `server-fetch.test.ts` (3): 8/8 pass.
- Verified locally: web `tsc --noEmit` exit 0; ESLint on all 113 changed route files and the new lib files exit 0; runtime `next dev` with a 30s-stalling local API: `GET /api/catalog/search/suggestions?q=test` returned HTTP 200 fallback after 32.4s (upstream cut at ~30s).
- Not verified: Vercel production behavior; real long-running admin operations (analytics, exports, AI moderation, bulk booking) that may need more than 30s; browser UI error handling when a proxy timeout fires.
- Next action: merge the PR, watch CI and production logs; raise the timeout for a specific route only if a real operation needs it.
- State: Open in production (code fixed and locally verified).

## KI-113: Open Dependabot advisories and missing update config (PARTIAL — high and npm issues fixed, Pillow waits for release)

- Evidence (2026-12-26): open alerts #31 `zod` high, #32/#34 `minimatch` moderate, #33/#167 `glob` moderate, #166/#102 `Pillow` moderate. The `.github/dependabot.yml` draft had an empty `package-ecosystem`, so version-update PRs could not run; the file was absent from `main`.
- Fix: root overrides `zod@3.25.76 -> 4.6.7` (removes the high path `@openuidev/react-ui > @ag-ui/core > zod@3.25.76`) and `glob@13.0.6 -> 14.0.6` (removes `glob@13.0.6` and `minimatch@10.2.6` under `@nestjs/cli`; `glob@14.0.9` and `minimatch@11.0.10` already in the tree). New valid `.github/dependabot.yml` covers the npm root, both pip service directories and GitHub Actions.
- Checks: `pnpm install --frozen-lockfile` exit 0; `pnpm audit --prod` and `pnpm audit` both return "No known vulnerabilities found"; API `tsc --noEmit` 0 and `nest build` 0; web `tsc --noEmit` 0, Vitest 45/45, `next build` 0. `@ag-ui/core@0.0.53` now resolves zod 4.6.7; its `RunAgentInputSchema` parsed a valid sample in a Node smoke check. CI on PR #109 head `1e1b0bc` all SUCCESS.
- After merge: the open Dependabot list contains only #166/#102 Pillow; alerts #31/#32/#33/#34/#167 are closed.
- Remaining: Pillow `<=13.0.0` GHSA-rr9w-vmjp-9cg9 (`ImageMath` division/modulo SIGFPE). Patched version 13.1.0 is scheduled for 2027-01-02 and was not on PyPI on 2026-12-26. Both services pin 13.0.0, but `grep -rn ImageMath services apps` found no use, so the crash needs a future ImageMath call on a mode-I image. Do not dismiss the alerts without a security decision; upgrade both pins after 13.1.0 is published.
- Not verified: live OpenUI assistant browser flow with zod 4 (only a Node schema smoke check); Python service rebuild with a future Pillow release.
- Next action: bump both Pillow pins when 13.1.0 is on PyPI and close #166/#102 after the scan.
- State: Open (Pillow only).
