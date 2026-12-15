import { test } from "node:test";
import assert from "node:assert/strict";
import { checkMfa } from "./mfa-check.mjs";

test("fails without an MFA secret", () => {
  const result = checkMfa({});
  assert.ok(result.errors.length > 0);
});

test("passes with a long OTP hash secret", () => {
  const result = checkMfa({ OTP_HASH_SECRET: "a".repeat(40) });
  assert.deepEqual(result.errors, []);
});

test("fails with a short secret", () => {
  const result = checkMfa({ OTP_HASH_SECRET: "short" });
  assert.ok(result.errors.some((error) => error.includes("32 characters")));
});
