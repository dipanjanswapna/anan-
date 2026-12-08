# Version control and GitHub workflow

ANAN is versioned with Git and hosted on GitHub. This page is the operator's manual: what the repository looks like today, how a change travels from a branch to `main`, which checks must pass, and how to undo a mistake safely.

> Version control protects code, not data. Database backups, uploaded-media backups and deployment rollback are separate systems — see [the last section](#what-git-does-not-back-up).

## 1. Current setup (audited 2026-12-08)

| Item | Value |
|---|---|
| Remote | `origin` → `https://github.com/dipanjanswapna/anan-.git` |
| Default branch | `main` |
| Integration branch | `develop` (created with this workflow) |
| Branches in use | `main`, `develop`, short-lived `feature/*` `fix/*` `hotfix/*` `release/*`, and agent branches `freebuff/<chat-id>` |
| Tags before this workflow | none |
| Baseline tag | `v0.1.0`, matching `package.json` version |
| CI | `.github/workflows/ci.yml` — one `repository-checks` job: frozen install, Prisma validate/generate/migrate/drift gates, API Jest, API build, web typecheck/build, Docker Compose + image builds, media-worker and Python service tests |
| Security | `.github/workflows/secret-scan.yml` (gitleaks), `.github/workflows/pr-title.yml` (Conventional Commits) |
| Release | `.github/workflows/release.yml` — tag push publishes a GitHub Release with generated notes |
| Review rules | `.github/CODEOWNERS`, `.github/pull_request_template.md`, `.github/ISSUE_TEMPLATE/*` |

The audit found a clean working tree, no untracked source files, and `main` in sync with the remote. Build output (`node_modules/`, `dist/`, `.next/`, `*.tsbuildinfo`), local media (`apps/api/.media/`), logs and environment files are ignored on purpose.

## 2. Branch model in one screen

```text
main      stable, tagged, deployable
  └── develop        integration; PR target for features and fixes
        ├── feature/*   new capability
        ├── fix/*       normal bug fix
        ├── docs/*  chore/*  ci/*
        ├── release/x.y.z   stabilisation, merges to main
        └── hotfix/*        from main, merges to main + develop
```

Full rules, lifetimes and diagrams: [branching strategy](branching-strategy.md).

## 3. Everyday commands

```bash
# Clone and install
git clone https://github.com/dipanjanswapna/anan-.git
cd anan-
pnpm install

# Start a change
git switch develop && git pull --ff-only origin develop
git switch -c feature/social-story-polls

# Work, then stage only what belongs to this change
git add apps/web/src/components/story-polls.tsx docs/social-studio.md
git commit -m "feat(social): add story polls with one-vote enforcement"

# Push and open a pull request into develop
git push -u origin feature/social-story-polls

# Keep the branch current with develop
git fetch origin && git merge --no-edit origin/develop
```

## 4. Pull request workflow

1. Open the PR against `develop` (`release/*` and `hotfix/*` target `main`).
2. Fill the template: summary, scope, commands actually run, database impact, rollback, safety checklist.
3. Wait for `CI`, `Secret scan` and `PR title` to pass. Do not merge on a red or skipped check.
4. Get one approving review from a code owner (`@dipanjanswapna`).
5. Merge with squash or rebase so history stays linear; the PR title becomes the commit subject.
6. Delete the branch. Update `feature_status.md`, `known_issues.md` and the owning `docs/` page in the same PR when behaviour changed.

Urgent fix that cannot wait for `develop`: `hotfix/*` from `main` → PR into `main` → tag a patch release → merge `main` back into `develop`.

## 5. Commit message standard

Conventional Commits, imperative mood, one logical change per commit:

```text
<type>(<optional scope>): <subject>

<optional body: why, trade-offs, what was verified>
```

| Type | Use for |
|---|---|
| `feat` | user-visible capability |
| `fix` | bug fix |
| `docs` | documentation only |
| `refactor` | internal change without behaviour change |
| `test` | tests only |
| `chore` | tooling, dependencies, housekeeping |
| `ci` | pipeline changes |
| `build` | build system or container images |
| `perf` | measurable performance work |
| `revert` | revert of an earlier commit |

Use `!` or a `BREAKING CHANGE:` footer when a contract changes. `pr-title.yml` rejects non-conforming PR titles; direct commits are reviewed by a human.

## 6. Release and tags

Semantic versioning: `MAJOR.MINOR.PATCH` (`v1.0.0`, `v1.1.0`, `v1.1.1`). Tags are annotated and pushed explicitly; the tag push triggers `.github/workflows/release.yml`, which publishes a GitHub Release with generated notes.

```bash
git switch main && git pull --ff-only origin main
git tag -a v0.2.0 -m "v0.2.0"
git push origin v0.2.0
```

Step-by-step checklist and rollback: [release process](release-process.md).

## 7. Undo recipes (no history rewrite)

```bash
# Throw away unstaged edits to one file
git restore apps/web/src/app/page.tsx

# Unstage but keep the edits
git restore --staged apps/web/src/app/page.tsx

# Undo the last commit, keeping the changes staged
git reset --soft HEAD~1

# Undo a pushed commit safely (creates a new revert commit)
git revert <sha>
git push origin develop

# Recover a branch or commit you think is lost
git reflog
git switch -c rescue/<name> <sha>
```

`git reset --hard`, `git push --force` and history rewriting are not part of this workflow. If a secret was committed, rotate the credential first, then remove it with a reviewed plan — rewriting history needs explicit owner authorization and coordination with every clone.

## 8. Security and repository hygiene

- `.gitignore` blocks `.env` and `.env.*` (except `.env.example`), `node_modules/`, `dist/`, `build/`, `.next/`, `coverage/`, `*.tsbuildinfo`, `*.log`, `apps/api/.media/`, `__pycache__/`, private keys and certificates.
- Never print secret values in logs, issues, PRs or chat. `.env.example` documents required variables with placeholders only.
- `Secret scan` runs gitleaks over the full history on every PR, on pushes to `main`/`develop`, and weekly. Findings fail the workflow with values redacted.
- Enable GitHub secret scanning and push protection as well (owner action, below); it blocks a secret before it leaves the developer machine.

## 9. GitHub settings that only the owner can change

CI files and CODEOWNERS do not enforce anything on their own. The repository owner must apply branch protection (Settings → Branches → `main`, then `develop`), or run:

```bash
gh api -X PUT repos/dipanjanswapna/anan-/branches/main/protection \
  -f 'required_status_checks[strict]=true' \
  -f 'required_status_checks[contexts][]=CI' \
  -f 'required_status_checks[contexts][]=Secret scan' \
  -f 'required_status_checks[contexts][]=PR title' \
  -f 'enforce_admins=true' \
  -f 'required_pull_request_reviews[required_approving_review_count]=1' \
  -f 'required_pull_request_reviews[dismiss_stale_reviews]=true' \
  -f 'required_pull_request_reviews[require_code_owner_reviews]=true' \
  -f 'allow_force_pushes=false' \
  -f 'allow_deletions=false'
```

Also worth enabling in Settings:

- General → *Automatically delete head branches*.
- Code security → *Secret scanning*, *Push protection*, *Dependabot alerts* and *Dependabot security updates*.
- Actions → *Require approval for first-time contributors*.
- Squash merge only, with *Default to pull request title* for the squash message.

The agent that created this workflow had no `gh` CLI and no GitHub API token, so these settings and any repository-level secrets remain manual owner steps.

## 10. What Git does not back up

A complete recovery plan needs all four layers:

| Layer | Tool | Status |
|---|---|---|
| Source code history | Git + GitHub remote | covered by this workflow |
| PostgreSQL data | scheduled `pg_dump`/base backups with restore drills | not covered here — see [database reliability](../database/postgresql-reliability-performance.md) |
| Uploaded media (S3 or local `.media/`) | bucket versioning or object backup | not covered here — see [product media](../media/product-image-management.md) |
| Deployment rollback | redeploy the previous image/tag | procedure documented in [release process](release-process.md); a real rollback drill is still required |
