import { test } from "node:test";
import assert from "node:assert/strict";
import { checkCouriers } from "./courier-check.mjs";

test("passes when no courier is configured", () => {
  const result = checkCouriers({});
  assert.deepEqual(result.errors, []);
});

test("requires all Steadfast credentials together", () => {
  const result = checkCouriers({ STEADFAST_API_KEY: "key" });
  assert.ok(result.errors.some((error) => error.includes("STEADFAST_API_SECRET")));
});

test("requires HTTPS for the public API URL", () => {
  const result = checkCouriers({ ANAN_PUBLIC_API_URL: "http://example.com" });
  assert.ok(result.errors.some((error) => error.includes("HTTPS")));
});
