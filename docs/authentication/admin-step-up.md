# Admin step-up authentication (privileged actions)

Status: infrastructure implemented on 2026-12-20. Endpoint enforcement and web
UI wiring are done for refund review and payout review; deeper anomaly checks
and device fingerprinting added 2026-12-20. Browser/production verification
remains open (KI-093).

## Purpose

A signed-in admin can perform sensitive actions (record a refund, approve or
mark a payout paid, change roles or permissions) only after a fresh
re-authentication. This is a separate, short-lived proof on top of the
normal session, so a stolen session alone cannot move money or change access.

## Endpoints

- `POST /api/v1/auth/admin/step-up` — re-authenticate and issue a step-up
  token. Body: `{ password?: string; code?: string }`.
  - Password accounts must supply the current password.
  - Google-only accounts must supply a current TOTP code or an unused
    recovery code.
  - Returns `{ stepUpToken, expiresAt }`. The token is valid for 10 minutes.

## Request contract for privileged endpoints

A protected endpoint requires the header:

```
X-Admin-Step-Up: <stepUpToken>
```

in addition to the normal `Authorization: Bearer <session>` header. The
backend verifies the token's HMAC signature, expiry and that its embedded
user id matches the session user.

## Guard usage

NestJS controllers can apply the guard:

```ts
import { UseGuards } from "@nestjs/common";
import { AdminStepUpGuard } from "../auth/admin-step-up.guard";

@Patch(":id/review")
@UseGuards(AdminStepUpGuard)
review(...) { ... }
```

`AdminStepUpGuard` is exported from `AuthModule` and depends on
`AdminStepUpService`, which is also exported.

## Implementation files

- `apps/api/src/modules/auth/admin-step-up.service.ts`
- `apps/api/src/modules/auth/admin-step-up.controller.ts`
- `apps/api/src/modules/auth/admin-step-up.guard.ts`
- `apps/api/src/modules/auth/dto/admin-step-up.dto.ts`
- `apps/api/src/modules/auth/admin-step-up.spec.ts` (5 tests)

## Still open

- Wire the guard into any new privileged endpoints (role/permission changes
  have none yet).
- Update the web admin clients to obtain a step-up token (password or code
  prompt) before those actions (done for returns and settlements).
- Device fingerprint / IP comparison and new-device security notifications
  (composite IP + user agent fingerprint; new-device email alert in place).
- Suspicious-login rate-limit and anomaly checks (account lockout, distributed
  attack and credential-stuffing detection in place).

Tracked in `known_issues.md` as KI-093.

## Google-only accounts

Accounts without a password (Google sign-in only) re-authenticate with a
current TOTP code or an unused recovery code. The web client sends the
entered value as both `password` and `code`; the backend picks the right
path based on whether a password hash exists. Recovery codes are spent on
use.

## Enforcement tests

`admin-step-up.guard.spec.ts` covers allow/block paths of the guard.
