# Admin seller application review

## API
All endpoints require a live first-party bearer session (stored token is SHA-256 hashed).

- `GET /api/v1/admin/seller-applications?status=PENDING`
- `PATCH /api/v1/admin/seller-applications/:id/review`

Body: `{ "action": "UNDER_REVIEW", "notes": "Please provide identity documents" }`
Actions: `UNDER_REVIEW`, `APPROVED`, `REJECTED`. Notes are optional, maximum 2,000 characters.

## Authorization
- `ADMIN` has access.
- `STAFF` requires the explicit `SELLER_APPLICATIONS_REVIEW` row in `AdminPermission`.
- Customer and seller sessions are denied.
- Admin/staff accounts and sessions must be provisioned by a trusted operator. No public admin bootstrap endpoint is provided.
- Permission grants must be performed through a privileged operational process.

## Application password
- `POST /api/v1/seller-applications` requires `password` (12–200 characters; upper-case, lower-case, number and symbol; cannot contain the email name or start with a common word). The API stores only an Argon2id hash in `SellerApplication.passwordHash`; no response returns it.
- Before approval there is no seller `User`. A password sign-in with the application email or mobile number checks the stored hash and is refused: pending/under-review applications get "still waiting for ANAN approval", rejected ones get "not approved". A wrong password gets the generic 401.
- On approval the admin review copies `passwordHash` to the new seller `User` (an existing seller account without a password also receives it; an existing password is kept). The seller signs in at `/seller/login` with email or mobile number and that password. The session guard still refuses any `SELLER` whose `SellerProfile.status` is not `APPROVED`.
- Applications submitted before this change have no hash; approval keeps the old phone-OTP path and message.

## Approval and identity
Approval provisions a `SELLER` user and approved `SellerProfile` in one serializable transaction. Existing customer/account collisions are rejected; identities are never silently merged or converted. New applications use the password set during application for seller login. NID/KYC collection and review are not part of this workflow.

## Audit and deployment
Each transition creates an `AdminAuditLog` row. Never store OTPs, session tokens, NID data, or secrets in notes/audit metadata. Apply the versioned migration through the reviewed production migration process; this change does not run a production migration.
