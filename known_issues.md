# ANAN — Known issues, risks and launch blockers

> Updated 2026-11-29. Evidence-based risk register. Keep items open until the code fix is merged and verified. “Not verified” is not proof of failure.

## Severity

- **P0 Critical:** data loss, unauthorized access, financial/security incident or launch-stopping outage.
- **P1 High:** production launch blocker or major workflow risk.
- **P2 Medium:** important quality, operations or maintainability gap.
- **P3 Low:** cleanup/non-blocking improvement.

## Open risks

### P1 — No verified production deployment or recovery exercise
- **Area:** Infrastructure/operations.
- **Evidence:** Repository has local Compose and target AWS architecture; no deployed ECS/RDS/CloudFront environment or backup/restore/DR exercise is recorded.
- **Impact:** Do not call ANAN production-launched or claim availability SLOs.
- **Action:** Select provider; implement network/security, compute, managed DB, secrets, monitoring, backups, restore/DR and controlled migration release.
- **State:** Open; production not verified.

### P1 — Online payment integration absent
- **Area:** Payments/finance.
- **Evidence:** COD is the initial path; bKash/Nagad/SSLCommerz integration, signed webhooks, reconciliation and provider refunds are not verified.
- **Action:** Payment intent/provider adapter, sandbox, signature/replay protection, idempotent webhook inbox, ledger and reconciliation.
- **State:** Open; planned.

### P1 — Admin privileged account lifecycle and MFA incomplete
- **Area:** Identity/Admin.
- **Evidence:** Admin/Staff authorization and permission checks exist; secure provisioning, authenticator 2FA, recovery and complete permission-management lifecycle are not verified.
- **Action:** Break-glass bootstrap, MFA, recovery, session/device revocation and audit.
- **State:** Open.

### P1 — Media safety and production storage configuration
- **Area:** Product media/Social Studio.
- **Evidence:** Product image upload foundation verifies object metadata/size but does not by itself prove safe decoded content. Social worker scans/normalizes quarantine media; production S3/IAM/bucket/CDN configuration is not verified.
- **Impact:** A successful upload or processing job does not prove public-delivery safety or human content approval.
- **Action:** Private quarantine and approved origins, least-privilege IAM, decode/re-encode, scanner signature refresh, quotas, orphan/retention cleanup, exact-origin CORS and sandbox S3 security tests.
- **State:** Open; code foundation exists, operational configuration incomplete.

### P1 — Courier tracking is seller/Admin-entered
- **Area:** Shipping.
- **Evidence:** Shipment/tracking records exist; no live carrier adapter or verified carrier webhook.
- **Action:** Provider adapters, signed webhooks, replay protection, event dedupe, retry/DLQ and reconciliation.
- **State:** Open; partial.

### P1 — Return/refund records do not move money
- **Area:** Returns/finance.
- **Evidence:** Admin can record manual/external refund method, amount and reference. No provider refund or full finance ledger is verified.
- **Action:** Explicit UI wording; finance ledger, provider adapters, reconciliation and evidence.
- **State:** Open; partial.

### P1 — Production migration workflow and clean database evidence
- **Area:** Database/CI.
- **Evidence:** Local Compose runs `prisma db push`; CI now includes migration replay and schema/integrity checks, but no production migration execution is recorded. Confirm latest run and current migration baseline before launch.
- **Action:** Maintain disposable PostgreSQL migration replay in CI; production uses reviewed `prisma migrate deploy` once per release, never `db push`.
- **State:** CI foundation improved; production workflow remains open.

### P1 — Loyalty refund/return clawback and redemption rules incomplete
- **Area:** Customer retention/finance.
- **Evidence:** Points are credited on delivered orders; redemption, expiry and reversal for refunds/returns are not implemented.
- **Impact:** Do not enable point redemption until reversal and ledger reconciliation are complete.
- **Action:** Define policy and add idempotent compensating ledger entries tied to return/refund transitions.
- **State:** Open; points earn foundation merged.

### P2 — Durable general-purpose event dispatcher absent
- **Area:** Background processing.
- **Evidence:** PR #53 protects the seller-order expiry sweep with a PostgreSQL advisory lock. PR #54 proposes an outbox table and enqueue service but is not merged at this snapshot and has no dispatcher/handlers.
- **Impact:** Do not describe general asynchronous jobs as durable or claim exactly-once delivery.
- **Action:** Merge reviewed foundation, then implement atomic claims, leases, retry/backoff, dead-letter handling, idempotent handlers and producer integration.
- **State:** Open; outbox foundation under PR #54.

### P2 — CI dependency installation is not frozen
- **Area:** Reproducibility.
- **Evidence:** Inspect `.github/workflows/ci.yml` and lockfile policy; frozen install is not yet recorded as enforced.
- **Action:** Commit pnpm lockfile and use `pnpm install --frozen-lockfile`.
- **State:** Open pending verification.

### P2 — Critical-flow test coverage not complete
- **Area:** QA.
- **Evidence:** CI covers schema/migrations, API unit tests/build, web typecheck/build, Compose/container and worker tests. Broad customer/seller/Admin E2E, provider integration, security, load and accessibility suites are not demonstrated.
- **Action:** Disposable PostgreSQL integration tests; auth matrix; race/idempotency tests; browser E2E; security/load/accessibility scans.
- **State:** Open; baseline CI exists.

### P2 — API modules have mixed feature ownership
- **Area:** Architecture/AI parallelism.
- **Evidence:** `apps/api/src/modules/sellers` contains seller and Admin operations; `customers` contains profile, commerce and loyalty workflows.
- **Impact:** Shared module/schema/service edits can conflict.
- **Action:** Follow `agents.md`; extract bounded modules incrementally with contract/regression tests.
- **State:** Open; ownership map documented.

### P2 — Social Studio Trust & Safety operations incomplete
- **Area:** User-generated content.
- **Evidence:** Creator posts, reporting, blocking and moderation UI/API foundations exist. Age assurance, appeals, evidence-retention policy, escalation/staffing and full operational controls are not verified.
- **Impact:** Do not enable 18+ or claim public UGC safety operations are launch-ready.
- **Action:** Keep 18+ disabled; implement age assurance, appeals, evidence retention, abuse escalation, staffed moderation and audited policies.
- **State:** Open; partial implementation.

### P2 — Product media workflow and SEO configuration need production validation
- **Area:** Catalog/media/SEO.
- **Evidence:** Product media needs full safe processing and gallery workflow verification. SEO canonical domain/locale URLs must be checked against an owned production domain; current domain ownership is not verified.
- **Action:** Complete seller product-media workflow, gallery controls, owned domain, localized URLs, sitemap/robots/structured-data checks.
- **State:** Open.

## Not verified — do not claim

- Production AWS credentials, S3 bucket, CloudFront distribution, SMS provider or courier credentials are configured.
- Production database migrations have been applied.
- Real online payment collection or automated refunds work.
- Backup restore, DR, availability SLO, load testing or formal security audit passed.
- Windows local runtime or Docker startup was exercised by this documentation change.
- A CI success is not production deployment or browser/UAT evidence.

## Resolution policy

Keep a concise resolved record with former issue/severity, PR/commit, exact CI/tests and any remaining operational action. Do not erase risk history without evidence.
