# Dependency Audit

Date: 2026-12-13

Command: pnpm audit --prod

Result: 27 vulnerabilities found (2 low, 11 moderate, 14 high).

Notable transitive issues:
- body-parser (high) via express
- multer (low/moderate) via @nestjs/platform-express

Recommendation:
- Upgrade framework versions in a dedicated branch with full regression tests.
- Do not deploy with known high vulnerabilities without mitigation.