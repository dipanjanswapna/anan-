# ANAN — AI coding agent instructions

These instructions are mandatory for every AI coding session. The current repository source, migrations, open PRs and CI evidence are authoritative. Chat history and old handoff notes are not authoritative.

## Session-start protocol

1. Read `agents.md`, `project_spec.md`, `feature_status.md`, and `known_issues.md` in that order.
2. Read [the repository map](docs/architecture/repository-map.md) and [documentation index](docs/README.md).
3. Inspect current `main` HEAD, open PRs, their base/head SHAs and CI. Never assume a remembered branch or SHA is current.
4. Inspect the target source, route/controller, DTO/API contract, Prisma model/migrations, tests and feature docs.
5. State feature ownership, paths, shared dependencies, schema impact, acceptance criteria and exclusions before making changes.
6. Update relevant docs and status in the same PR. Remove stale instructions rather than appending another dated contradictory handoff.

## Architecture and ownership

ANAN is a modular monolith: one Next.js web app, one NestJS API and an isolated media worker. Do not introduce microservices or move folders without a demonstrated need and regression coverage.

Current physical map:
- Web: `apps/web/src/app` (routes and same-origin proxies), `components`, `lib`, `public`.
- API: `apps/api/src/main.ts`, `app.module.ts`, `database/`, and `modules/{auth,categories,catalog,chat,cms,commission,customers,delivery,digital,finance,health,meta-ads,outbox,payments,platform,preorder,promotions,reviews,sellers,social-studio,stores}`.
- `payments/` owns SSLCommerz, bKash merchant, personal mobile money, provider refunds and unused-order sweeps; `finance/` owns commission, seller ledger, payouts and PaymentJournal proofs. Money paths need tests at the `finance`/`payments` level, not only a UI check.
- Database: `apps/api/prisma/schema.prisma`, append-only `migrations/`, `seed.ts`.
- Worker: `services/social-media-worker/app.py`, Docker/entrypoint/dependencies and tests.
- Docs and operations: `docs/`, `.github/workflows/`, root Docker/PNPM files.

See [repository-map.md](docs/architecture/repository-map.md) for route groups, module responsibilities and shared-file ownership.

The current `sellers` module contains seller onboarding/orders/products, product media and Admin operations; `customers` contains profile, commerce and loyalty. These are mixed logical boundaries. Refactor incrementally with tests; do not assume the target clean-architecture folder structure already exists.

## Isolation rules

- One agent owns one feature boundary and its tests/docs.
- Never overwrite another active branch or edit its owned files without coordination.
- Shared hot spots: `apps/api/prisma/schema.prisma`, `apps/api/src/app.module.ts`, `apps/api/src/modules/sellers/sellers.module.ts`, `apps/api/src/modules/customers/customers.module.ts`, `apps/web/src/app/layout.tsx`, root package/workspace files and CI.
- List every shared-file change in the PR and keep it minimal.
- Do not import another feature's private service/repository. Use explicit exported contracts or documented events.
- Avoid circular dependencies and dumping-ground `common` folders.
- Web must call API boundaries; never access Prisma from web code.
- Enforce role, permission, ownership and state transitions in backend services, not only UI.
- Cross-feature workflows must be explicit transactional orchestration.

## Database and money

- Prisma schema is shared/high-conflict; coordinate all changes.
- Add one timestamped migration per coherent feature increment. Migrations are append-only; never edit an applied migration.
- Review SQL, indexes, constraints, locks, data volume and rollback. Use expand/backfill/switch/contract for destructive changes.
- Never use `prisma db push` in staging/production. Production migrations run once via a controlled release job using reviewed `prisma migrate deploy`.
- Money uses integer paisa/BigInt or approved precise decimal; serialize BigInt safely.
- Stock, order, payment, loyalty, return and payout transitions require transaction boundaries, concurrency strategy and idempotency.
- Never claim a migration is deployed unless a real target database run is evidenced.

## API and security

- Validate external input with DTOs/schemas and safe errors.
- Protected mutations require authentication, permission checks and resource ownership.
- Never trust client amount, price, stock, sellerId, role, refund result or payment status.
- Preserve `/api/v1`; update API consumers and docs with contract changes.
- Bound pagination and expensive query inputs.
- Verify webhook signatures, replay protection and idempotency.
- Keep raw bearer tokens out of browser JavaScript; use HttpOnly cookies and server proxies.
- Never log secrets, OTPs, session tokens, payment credentials or unnecessary personal data.
- Social quarantine media is never publishable. Media processing success is not human moderation approval.

## UI and brand

- Mobile-first, accessible keyboard/focus behavior, Bangla/English readiness.
- The current design system is [brand guidelines v2](docs/brand/brand-guidelines.md): white canvas, pink/magenta accent `#FF3F6C`, charcoal text `#282C3F`, 4px radii, uppercase bold CTAs. The `brand` Tailwind scale and `--color-*`/`--anan-*` tokens are the only colour source; never add page-level hexes for brand colour.
- Storefront, Social Studio, Seller Centre and Admin share those tokens. Do not reintroduce the retired purple v1 palette.
- Include loading, empty, error and success states. Never invent ratings, review counts, delivery dates or urgency.
- Do not claim success before server confirmation.
- Validate external URLs and safely render user content.

## Catalogue categories

- Categories are a three-level tree (mother category → category → subcategory) stored in `Category` (`parentId`, `sortOrder`); see [category hierarchy](docs/catalog/category-hierarchy.md).
- Never hardcode a category list in a page or component. Read `/api/v1/catalog/categories` through `apps/web/src/lib/category-tree.ts`.
- Product listings must include descendants when filtering by a category slug; mother categories aggregate child counts.
- Admin category CRUD lives in `apps/api/src/modules/categories/` (create, edit, archive, restore, move, delete, attributes) with its screen at `/admin/categories`. Every change is audited in `CategoryAuditLog`; never edit category rows by hand or add an ad-hoc second table or tag list.
- `Product.slug` stays unique and stable: a rename may add a `CategoryRedirect`, never a duplicate slug.

## Testing and verification

- Write the test at the level that can fail for the right reason: a unit test for a pure rule, an integration/Jest suite for service + database behaviour, a Playwright test for a browser flow. Pick the smallest level that proves the change, and add the wider level only when the change crosses that boundary.
- Behaviour changes start with a failing test. Money, stock, permission, payment and migration changes always need one before the fix.
- A failing test is a signal, never an obstacle. Do not skip, delete, loosen or `--forceExit` a test to get green. Find the root cause, fix it, then run only that check again.
- Run the checks that cover the change: the owning Jest suites, `tsc --noEmit`, `next build`, and Playwright when a browser flow changed. Run lint when style or JSX changed. Do not run a broad suite when a focused one covers it.
- Security and permission work needs both directions: prove the allowed path and the refused path (wrong role, missing permission, another account's resource, stale session).
- A green build is not proof of behaviour. Say exactly what you ran and what you could not run (no credentials, no provider, no browser).

## Git, CI and merge

1. Start from latest main; work on a feature/fix/docs branch, not directly on main.
2. One coherent scope per PR.
3. Do not force-push or discard other agents' work.
4. Report only commands/checks actually executed. CI evidence must match the exact PR head SHA.
5. Do not merge pending/failing CI or stale/unmergeable PRs.
6. Before merge, verify open + mergeable + exact head SHA and use expected-head guard.
7. After merge, verify merged=true, merge commit SHA and new main HEAD.
8. A successful build is not proof of feature correctness, production deployment or UAT.

## PR checklist

- [ ] Scope, owner, acceptance criteria and owned paths stated.
- [ ] Shared file changes coordinated.
- [ ] Validation, auth, permissions, ownership and concurrency addressed.
- [ ] Success/failure/unauthorized/idempotency tests added where relevant.
- [ ] Migration reviewed; no historical migration edited.
- [ ] UI states/mobile/accessibility handled.
- [ ] Feature docs and docs index updated.
- [ ] Root `feature_status.md` and `known_issues.md` updated honestly.
- [ ] CI green on exact PR head.
- [ ] Merge SHA verified if merged.

## End-of-session handoff

Update canonical context files whenever understanding/status changes. Record:
- current main SHA, branch, PR and exact head SHA;
- files/modules changed;
- implementation and test/CI evidence;
- migration/provider/deployment steps not performed;
- open risks and the single best next task.

Never say “done” if code is draft-only, CI pending, migration unapplied, a test is skipped, or an external service is unconfigured. Say “not verified” and name the missing piece.

In-progress and known-broken work belongs in `known_issues.md` with its evidence and the single next action. Partial work is never described as complete in `feature_status.md`.

## Installed agent skills (2026-12-08)

Skill packs live in the Claude-compatible layout at `~/.claude/skills/<name>/SKILL.md`
(121 skills; provenance in `~/.claude/skills/INSTALLED.md`). Sources: ponytail,
superpowers, addyosmani/agent-skills and gstack.

- **ponytail** (Freebuff account skill): the smallest complete change, no
  unrequested features, and one closing line naming what was skipped, not
  checked or risky. Apply on every coding task.
- **test-driven-development** and **verification-before-completion** (Freebuff
  account skills): failing test first for behavioral changes, and fresh command
  output before any claim that work passes or is complete.
- **superpowers** process skills (`brainstorming`, `writing-plans`,
  `systematic-debugging`, `requesting-code-review`, `finishing-a-development-branch`)
  and **agent-skills** guidance are on disk for non-trivial work; read the
  relevant `SKILL.md` before starting.
- **gstack** commands (`/review`, `/qa`, `/gstack-ship`) require Bun and its
  hooks. Bun, Claude Code and Codex CLIs are not installed in this environment,
  so do not claim to have run gstack or plugin-marketplace commands.
