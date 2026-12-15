import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateOutbox } from "./outbox-health.mjs";

test("passes when there are no dead letters and the queue is fresh", () => {
  const result = evaluateOutbox({ deadLetterCount: 0, oldestPending: { ageSeconds: 10 } }, { deadLetterThreshold: 0, maxPendingAgeSeconds: 900 });
  assert.equal(result.ok, true);
});

test("fails on dead letters and an old pending event", () => {
  const result = evaluateOutbox({ deadLetterCount: 2, oldestPending: { ageSeconds: 1000 } }, { deadLetterThreshold: 0, maxPendingAgeSeconds: 900 });
  assert.equal(result.ok, false);
  assert.equal(result.failures.length, 2);
});
