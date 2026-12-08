# Release process

Every release is a commit on `main` with an annotated semantic-version tag and a published GitHub Release. This page is the checklist to follow and the way back if a release goes wrong.

## Version numbers

`MAJOR.MINOR.PATCH`, prefixed with `v` in tags and release names.

| Change | Bump | Example |
|---|---|---|
| Breaking API, schema or contract change | `MAJOR` | `v2.0.0` |
| New backwards-compatible capability | `MINOR` | `v1.2.0` |
| Backwards-compatible bug or security fix | `PATCH` | `v1.2.1` |

`v0.y.z` marks the pre-1.0 platform: minor releases may still change contracts. `package.json` carries the workspace version and should be bumped in the release PR so the tag and the code agree.

## Release checklist

1. **Freeze scope.** Merge everything intended for this release into `develop`; open a `release/x.y.z` branch from it.
2. **Bump the version** in the root `package.json` (and the workspace packages when they publish their own version).
3. **Update documentation.** `feature_status.md`, `known_issues.md`, and the owning pages under `docs/`. Record what is still unverified rather than implying it works.
4. **Verify locally** with the same commands CI runs:

   ```bash
   pnpm install --frozen-lockfile
   pnpm --filter @anan/api prisma:validate
   pnpm --filter @anan/api test
   pnpm --filter @anan/api build
   pnpm --filter @anan/web typecheck
   pnpm --filter @anan/web lint
   pnpm --filter @anan/web test
   pnpm --filter @anan/web build
   ```

5. **Open a PR** `release/x.y.z` → `main`. CI, Secret scan and PR title must be green and a code owner must approve.
6. **Merge** the PR (squash or rebase; never force-push `main`).
7. **Tag `main`** and push the tag:

   ```bash
   git switch main && git pull --ff-only origin main
   git tag -a v0.2.0 -m "v0.2.0 — <one line summary>"
   git push origin v0.2.0
   ```

   The tag push runs `.github/workflows/release.yml`, which creates the GitHub Release with generated notes.
8. **Back-merge** `main` into `develop` so the version bump and any release-only fix are not lost:

   ```bash
   git switch develop && git pull --ff-only origin develop
   git merge --no-edit main && git push origin develop
   ```

9. **Deploy** the tagged commit through the deployment pipeline. Database migrations run as one controlled `prisma migrate deploy` step — never `db push` in production.

## Release notes

The GitHub Release body is generated from commits merged since the previous tag, grouped by Conventional Commit type. Keep commit subjects meaningful (`fix(payments): reject replayed IPN` beats `fix bug`); if a release needs context the generated notes miss, edit the release description afterwards instead of rewriting history.

## Rollback

Choose the smallest action that restores service, then fix forward.

| Situation | Action |
|---|---|
| Bad commit on `develop`, not released | `git revert <sha>` on a `fix/*` branch → PR into `develop` |
| Bad release, code only | Deploy the previous tag (`v0.1.0`) using the same pipeline; then revert the offending commit on `develop` and ship a patch |
| Bad release, database migration involved | Stop the rollout. Do **not** delete the migration row blindly. Prefer a forward fix migration; if the migration must be undone, write a reviewed down-migration and test it on a restored copy first — see [migration workflow](../database/migration-workflow.md) |
| Secret leaked in a release | Rotate the credential first, then remove it from code in a normal PR and follow the [secret procedure](version-control.md#7-undo-recipes-no-history-rewrite) |

Rollback is a redeploy of a known-good commit, not a history rewrite: `main` keeps both the bad commit and its revert so the timeline stays auditable.

## Before production: what a tag does not give you

A tag proves which code was released. It does not restore data. A release is only reversible when:

- a recent PostgreSQL backup exists and a restore has been drilled,
- uploaded media (S3 bucket versioning or `.media/` backup) is recoverable,
- the previous container image or commit is still deployable,
- migration rollback has been rehearsed on a restored database copy.

Record the release tag, the migration list applied, and the backup timestamp in the deployment ticket for every release.
