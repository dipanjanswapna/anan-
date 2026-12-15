import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateStorage } from "./storage-check.mjs";

test("passes when free space is above the floor", () => {
  const result = evaluateStorage(2 * 1024 * 1024 * 1024, 1024 * 1024 * 1024);
  assert.equal(result.ok, true);
});

test("fails when free space is below the floor", () => {
  const result = evaluateStorage(512 * 1024 * 1024, 1024 * 1024 * 1024);
  assert.equal(result.ok, false);
});
