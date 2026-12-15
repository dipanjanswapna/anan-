-- Count staff/admin accounts that do not have TOTP enabled.
SELECT role, count(*) AS accounts_without_mfa
FROM "User"
WHERE role IN ('ADMIN', 'STAFF')
  AND "isActive" = true
  AND "mfaEnabled" = false
GROUP BY role;
