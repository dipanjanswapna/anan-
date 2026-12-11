#!/usr/bin/env node
/**
 * Staging acceptance smoke check.
 *
 * Usage:
 *   API_URL=https://anan-api-staging.onrender.com/api/v1 node scripts/staging-smoke.mjs
 *
 * Optional:
 *   EXPECT_DEMO_DISABLED=true   fail if demo sign-in is reachable (default true)
 *   ALLOW_COLD_START=true       wait up to 120s for a sleeping free Render instance
 *
 * The script only reads public endpoints. It creates no data and prints no
 * secrets.
 */

const API_URL = (process.env.API_URL ?? "http://127.0.0.1:4000/api/v1").replace(/\/+$/, "");
const EXPECT_DEMO_DISABLED = (process.env.EXPECT_DEMO_DISABLED ?? "true") === "true";
const ALLOW_COLD_START = (process.env.ALLOW_COLD_START ?? "true") === "true";
const WAKE_TIMEOUT_MS = ALLOW_COLD_START ? 120_000 : 15_000;

let failures = 0;

function pass(name, detail = "") {
  console.log(`PASS ${name}${detail ? ` ${detail}` : ""}`);
}

function fail(name, detail = "") {
  failures += 1;
  console.log(`FAIL ${name}${detail ? ` ${detail}` : ""}`);
}

async function request(path, init) {
  const response = await fetch(`${API_URL}${path}`, { ...init, signal: AbortSignal.timeout(30_000) });
  const text = await response.text();
  let body;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: response.status, body };
}

async function waitForReady() {
  const started = Date.now();
  let last = "";
  while (Date.now() - started < WAKE_TIMEOUT_MS) {
    try {
      const response = await request("/health/ready");
      if (response.status === 200) return { ok: true, waitedMs: Date.now() - started };
      last = `status ${response.status}`;
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 5_000));
  }
  return { ok: false, waitedMs: Date.now() - started, last };
}

console.log(`Staging smoke against ${API_URL}`);

const ready = await waitForReady();
if (ready.ok) {
  pass("health/ready", `after ${Math.round(ready.waitedMs / 1000)}s`);
} else {
  fail("health/ready", ready.last ?? "no response");
}

try {
  const live = await request("/health/live");
  if (live.status === 200) pass("health/live");
  else fail("health/live", `status ${live.status}`);
} catch (error) {
  fail("health/live", error instanceof Error ? error.message : String(error));
}

try {
  const platform = await request("/platform");
  if (platform.status === 200 && platform.body && typeof platform.body === "object") pass("platform read");
  else fail("platform read", `status ${platform.status}`);
} catch (error) {
  fail("platform read", error instanceof Error ? error.message : String(error));
}

if (EXPECT_DEMO_DISABLED) {
  try {
    const demo = await request("/auth/demo", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ role: "CUSTOMER" }),
    });
    if (demo.status === 404) pass("demo sign-in disabled");
    else fail("demo sign-in disabled", `expected 404, got ${demo.status}`);
  } catch (error) {
    fail("demo sign-in disabled", error instanceof Error ? error.message : String(error));
  }
}

if (failures) {
  console.log(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log("\nAll staging checks passed.");
