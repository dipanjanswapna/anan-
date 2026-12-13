# AGENTS.md

The full engineering rules for this repository are in [agents.md](agents.md).
Read that file before any change. This file exists only because some coding
agents look for the uppercase name; it is not a second rule set. Change the
rules in `agents.md` and keep this file a short pointer.

## Non-negotiable rules

1. **Read first.** `agents.md`, `project_spec.md`, `feature_status.md`,
   `known_issues.md`, then the source, migration, test and doc of the area you
   will touch. The code and CI are authoritative; chat history is not.
2. **Test at the right level.** Unit for a pure rule, Jest/integration for
   service + database behaviour, Playwright for a browser flow. Money, stock,
   permission, payment and migration changes start with a failing test.
3. **Never skip a failing test.** Do not delete, loosen or disable it to get a
   green run. Find the root cause, fix it, and run only that check again.
4. **Run the checks that cover the change.** Owning Jest suites, `tsc
   --noEmit`, `next build`, Playwright when a browser flow changed, lint when
   JSX or style changed. Report the exact commands and their result.
5. **Check security in both directions.** Every protected change needs proof
   of the allowed path and the refused path: wrong role, missing permission,
   another account's resource, revoked session.
6. **Never call unfinished work complete.** Draft code, skipped tests, pending
   CI, an unapplied migration or an unconfigured provider means "not
   verified". Name what is missing.
7. **Migrations are append-only.** One timestamped migration per change,
   generated diff reviewed, replayed on an empty database, never edited after
   it has been applied.
8. **No secrets anywhere.** No credential, token, OTP or key in code, logs,
   tests, commits or chat. Provider values live in environment variables.
9. **Shared files stay minimal.** `schema.prisma`, `app.module.ts`, module
   files, root workspace files and CI are shared: list every change to them.
10. **Handoff is part of the work.** Update `feature_status.md`,
    `known_issues.md` and the owning `docs/` page, and state the evidence, the
    unverified parts and the next task.

## Where things live

| File | Purpose |
|---|---|
| `agents.md` | Canonical AI coding rules and PR checklist |
| `AGENTS.md` | This pointer, for tools that look for the uppercase name |
| `CONTRIBUTING.md` | Human development and contribution guide |
| `feature_status.md` | What is shipped, partial or missing, with evidence |
| `known_issues.md` | Open problems, their evidence and next action |
| `project_spec.md` | Product scope and intended behaviour |
