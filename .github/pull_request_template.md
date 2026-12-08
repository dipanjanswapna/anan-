<!--
Title must follow Conventional Commits, e.g. "feat(web): add wishlist shares".
Keep this description short; reviewers read the diff too.
-->

## Summary

<!-- What changed and why. One or two sentences. -->

## Type of change

- [ ] `feat` — new capability
- [ ] `fix` — bug fix
- [ ] `docs` — documentation only
- [ ] `refactor` — no behaviour change
- [ ] `test` — tests only
- [ ] `chore` / `ci` — tooling, dependencies, pipeline
- [ ] Breaking change (describe the migration path below)

## Scope

<!-- Tick the areas touched. -->
- [ ] `apps/api`
- [ ] `apps/web`
- [ ] `apps/api/prisma` (schema or migration)
- [ ] `services/*`
- [ ] `docs` / repository configuration

## How it was verified

<!-- Commands actually run and their result. Do not claim a check you did not run. -->

```text
pnpm --filter @anan/api test
pnpm --filter @anan/api build
pnpm --filter @anan/web typecheck
pnpm --filter @anan/web lint
pnpm --filter @anan/web build
```

## Database and data impact

- [ ] No schema or migration change
- [ ] Migration added; applied and replayed locally on an empty database
- [ ] Backfill or data change required (describe the plan and rollback)

## Safety checklist

- [ ] No secrets, tokens, credentials, private keys or real customer data added
- [ ] `.env.example` updated if a new environment variable is required
- [ ] `docs/` updated where behaviour, contracts or operations changed
- [ ] Rollback plan is possible with `git revert` (no history rewrite)
- [ ] Existing unrelated work was left untouched

## Rollback

<!-- How to undo this safely: revert the commit, redeploy the previous tag, disable a flag, etc. -->

## Linked issues

<!-- Closes #123 -->
