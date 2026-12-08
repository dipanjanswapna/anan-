# ANAN branch strategy

This page defines which branches exist, what may merge where, and who may push. It follows a simplified Git Flow: `main` is the only branch that represents production, `develop` integrates daily work, and short-lived branches carry one change each.

## Long-lived branches

| Branch | Purpose | Direct pushes | Accepts merges from |
|---|---|---|---|
| `main` | Release-ready code. Every commit here is deployable and tagged `vX.Y.Z`. | Maintainers only, via hotfix or release PR | `release/*`, `hotfix/*` |
| `develop` | Integration branch for the next release. CI must stay green. | No | `feature/*`, `fix/*`, `docs/*`, `chore/*` |

`develop` was created from `main` at the commit that introduced this workflow. Earlier history was built directly on `main`; from here on, normal work integrates through `develop`.

## Short-lived branches

| Branch | Branched from | Merges into | Lifetime |
|---|---|---|---|
| `feature/<slug>` | `develop` | `develop` | until the feature is complete |
| `fix/<slug>` | `develop` | `develop` | usually hours to days |
| `docs/<slug>`, `chore/<slug>`, `ci/<slug>` | `develop` | `develop` | one commit to a few |
| `hotfix/<slug>` | `main` | `main`, then back-merged into `develop` | hours |
| `release/<version>` | `develop` | `main`, then back-merged into `develop` | days |
| `freebuff/<chat-id>` | `main` or `develop` | `develop` via PR, or `main` when the owner asks for a direct merge | one agent session |

Rules:

- One logical change per branch. Rename a branch only before anyone has reviewed it.
- Never branch a `feature/*` from `main`; that bypasses `develop` and makes the next release merge harder.
- Never force-push `main`, `develop`, `release/*` or any branch with an open PR.
- Short-lived branches are deleted after merge; the commit stays in history.

## Flow

```text
feature/*  fix/*  docs/*  chore/*
        \      |      /
         v     v     v
           develop  ---------> release/x.y.z ---> main ---> tag vX.Y.Z
              ^                                      |
              |                                      v
              +---------- hotfix/* <-----------------+
```

- Normal change: branch from `develop` → PR into `develop` → CI + review → merge.
- Release: cut `release/x.y.z` from `develop` → stabilise → PR into `main` → tag → back-merge into `develop`.
- Urgent production bug: branch `hotfix/*` from `main` → PR into `main` → tag a patch release → merge `main` back into `develop` so the fix is not lost.

## Keeping branches current

```bash
# Update develop
git switch develop
git pull --ff-only origin develop

# Bring develop into your feature branch (preferred over rebasing shared work)
git switch feature/wishlist-sharing
git merge --no-edit develop

# Push the update
git push
```

Fast-forward-only pulls (`--ff-only`) are used everywhere so a local pull can never create an accidental merge commit on a long-lived branch.

## Naming

- Lowercase, hyphen-separated: `feature/social-story-polls`, `fix/payment-ipn-timeout`.
- Include the area when it helps review: `feat(web)`, `fix(api)` in commits; `feature/web-*` only if the slug alone is ambiguous.
- Reference the issue number when one exists: `fix/checkout-total-142`.

## Protection expectations

Branch protection is applied in GitHub settings, not in this repository. `main` and `develop` should require:

- a pull request before merging (no direct pushes),
- at least one approving review from a code owner,
- green `CI`, `Secret scan` and `PR title` checks,
- conversation resolution,
- linear history,
- no force pushes and no branch deletion.

The exact settings and the `gh` commands to apply them are in [version control](version-control.md#github-settings-that-only-the-owner-can-change).
