# Contributing to ANAN

This repository uses a Git + GitHub workflow: every change lands through a Pull Request, CI must pass, and releases are tagged. The full model lives in [version control](docs/development/version-control.md), [branching](docs/development/branching-strategy.md) and [release](docs/development/release-process.md).

Read [agents.md](agents.md) first — it holds the engineering rules for this codebase — then [docs/README.md](docs/README.md) for the map. [AGENTS.md](AGENTS.md) is a short pointer for tools that only look for the uppercase name; the rules live in `agents.md`.

## 1. Set up

```bash
git clone https://github.com/dipanjanswapna/anan-.git
cd anan-
pnpm install
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env
```

Start the stack with `docker compose up --build -d`, or run the pieces separately with `pnpm dev:api` and `pnpm dev:web`. See [docs/development/docker-compose.md](docs/development/docker-compose.md).

## 2. Create a branch

Never commit directly to `main` or `develop`.

```bash
git switch develop
git pull --ff-only origin develop
git switch -c feature/wishlist-sharing
```

| Prefix | Use for |
|---|---|
| `feature/<slug>` | new capability |
| `fix/<slug>` | non-urgent bug fix |
| `hotfix/<slug>` | urgent production fix, branched from `main` |
| `release/<version>` | release preparation from `develop` |
| `docs/<slug>`, `chore/<slug>` | documentation and tooling |

## 3. Commit

Conventional Commits, imperative mood, one logical change per commit:

```bash
git add <paths>
git commit -m "feat(web): add share sheet to product cards"
```

Allowed types: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `ci`, `build`, `perf`, `revert`. The PR title is validated by CI against the same pattern.

Do not commit `.env` files, tokens, keys, database dumps or build output. `.gitignore` covers them; the `Secret scan` workflow fails the build if something slips through.

## 4. Verify before pushing

Run the same checks CI runs, from the repository root:

```bash
pnpm install --frozen-lockfile
pnpm --filter @anan/api prisma:validate
pnpm --filter @anan/api test
pnpm --filter @anan/api typecheck
pnpm --filter @anan/api build
pnpm --filter @anan/web typecheck
pnpm --filter @anan/web lint
pnpm --filter @anan/web test
pnpm --filter @anan/web build
```

Run the focused check while you work (one Jest file, `tsc --noEmit`), then the affected set before pushing. A schema change also needs a committed migration, replayed on an empty PostgreSQL 16 database — see [the migration workflow](docs/database/migration-workflow.md).

### Browser tests

The Playwright smoke suite (`apps/web/e2e/smoke.spec.ts`, the only browser
suite — the demo-era catalogue/accessibility/account/social suites were
removed with the demo data) needs a running API and a running production
build of the storefront (`apps/web/e2e/README.md` has the full sequence,
including pointing it at the live API):

```bash
pnpm --filter @anan/web test:e2e
```

### Tests you add

| Change | Minimum test |
|---|---|
| Pure rule (pricing, commission, GTIN, ranking) | Unit test next to the module |
| Service + database behaviour (order, stock, refund, permission) | Jest suite with the real Prisma model shapes, or an integration run |
| Browser flow (checkout, seller editor, Admin console) | Playwright spec |
| Security or permission change | Both paths: allowed and refused |

A failing test is a signal: fix the cause, do not skip, delete or loosen the assertion. Tests that need provider credentials must skip with a clear reason and be listed as unverified in the PR.

## 5. Open a Pull Request

```bash
git push -u origin feature/wishlist-sharing
```

Open the PR against `develop` (or `main` for `hotfix/*` and `release/*`) and fill in the template: summary, scope, commands actually run, database impact, rollback and the safety checklist.

- Keep the PR focused; split unrelated work.
- A reviewer approval and a green `CI` + `Secret scan` run are required before merge.
- Squash or rebase to keep history linear; the PR title becomes the commit subject.
- Never force-push a shared branch and never rewrite published history.

## 6. After merge

- Delete the feature branch (GitHub does this automatically when enabled).
- Update `feature_status.md`, `known_issues.md` and the owning `docs/` page when behaviour changed.
- Releases are tagged from `main` — see [release process](docs/development/release-process.md).

## Reporting problems

Use the issue forms. For security issues or leaked credentials, use a private security advisory and rotate the credential immediately; never paste the value into an issue, PR or chat.
