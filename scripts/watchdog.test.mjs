import { test } from "node:test";
import assert from "node:assert/strict";
import { alertPayload, canRestart, shouldAlert } from "./watchdog.mjs";

test("alert cooldown blocks a second alert inside the window", () => {
  const state = { lastAlertAt: 0 };
  assert.equal(shouldAlert(state, 15 * 60 * 1000, 15 * 60 * 1000), true);
  state.lastAlertAt = 10_000;
  assert.equal(shouldAlert(state, 20_000, 15 * 60 * 1000), false);
  assert.equal(shouldAlert(state, 10_000 + 15 * 60 * 1000, 15 * 60 * 1000), true);
});

test("restart budget is per rolling hour", () => {
  const state = { restarts: [] };
  const now = 60 * 60 * 1000 * 10;
  assert.equal(canRestart(state, now, 2), true);
  state.restarts.push(now);
  assert.equal(canRestart(state, now + 1000, 2), true);
  state.restarts.push(now + 1000);
  assert.equal(canRestart(state, now + 2000, 2), false);
  // An hour later the old attempts no longer count.
  assert.equal(canRestart(state, now + 60 * 60 * 1000 + 1, 2), true);
});

test("restart budget drops attempts outside the hour", () => {
  const state = { restarts: [0] };
  assert.equal(canRestart(state, 2 * 60 * 60 * 1000, 1), true);
  assert.deepEqual(state.restarts, []);
});

test("alert payload is JSON with a readable prefix", () => {
  const payload = alertPayload("critical", "API down", 1_700_000_000_000);
  assert.equal(payload.level, "critical");
  assert.match(payload.text, /^\[ANAN watchdog\] CRITICAL: API down$/);
  assert.equal(payload.at, new Date(1_700_000_000_000).toISOString());
  assert.doesNotThrow(() => JSON.parse(JSON.stringify(payload)));
});
