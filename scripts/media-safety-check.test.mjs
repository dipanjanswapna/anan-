import { test } from "node:test";
import assert from "node:assert/strict";
import { checkMediaSafety } from "./media-safety-check.mjs";

test("passes with local storage and no scanner", () => {
  const result = checkMediaSafety({});
  assert.deepEqual(result.errors, []);
});

test("requires a scanner URL when scanning is enabled", () => {
  const result = checkMediaSafety({ MEDIA_SCAN_ENABLED: "true" });
  assert.ok(result.errors.some((error) => error.includes("MEDIA_SCANNER_URL")));
});

test("requires HTTPS for a configured scanner", () => {
  const result = checkMediaSafety({ MEDIA_SCANNER_URL: "http://scanner.example.com" });
  assert.ok(result.errors.some((error) => error.includes("HTTPS")));
});
