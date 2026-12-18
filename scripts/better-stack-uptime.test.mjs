import { test } from "node:test";
import assert from "node:assert/strict";
import { desiredMonitors, planSync, syncMonitors } from "./better-stack-uptime.mjs";

test("desiredMonitors builds the web and API readiness checks from env", () => {
  const monitors = desiredMonitors({ ANAN_PUBLIC_WEB_URL: "https://web.example.com/", ANAN_PUBLIC_API_URL: "https://api.example.com/api/v1/" });
  assert.equal(monitors.length, 2);
  const web = monitors.find((item) => item.key === "web-homepage");
  const api = monitors.find((item) => item.key === "api-readiness");
  assert.equal(web.body.url, "https://web.example.com/");
  assert.equal(web.body.monitor_type, "status");
  assert.equal(api.body.url, "https://api.example.com/api/v1/health/ready");
  assert.equal(api.body.monitor_type, "keyword");
  assert.equal(api.body.required_keyword, '"database":"ok"');
  assert.equal(api.body.email, true);
});

test("planSync creates missing monitors, updates changed fields and keeps matching ones", () => {
  const desired = desiredMonitors({ ANAN_PUBLIC_WEB_URL: "https://web.example.com", ANAN_PUBLIC_API_URL: "https://api.example.com/api/v1" });
  const existing = [
    { id: "1", attributes: { url: "https://web.example.com/", pronounceable_name: "Old name", monitor_type: "status", http_method: "get", check_frequency: 180, confirmation_period: 120, recovery_period: 180, request_timeout: 30, regions: ["as", "au", "eu", "us"], follow_redirects: true, verify_ssl: true, email: true, paused: false } },
  ];
  const plans = planSync(existing, desired);
  const web = plans.find((plan) => plan.key === "web-homepage");
  const api = plans.find((plan) => plan.key === "api-readiness");
  assert.equal(web.action, "update");
  assert.equal(web.id, "1");
  assert.deepEqual(web.body, { pronounceable_name: "ANAN Web — Homepage" });
  assert.equal(api.action, "create");
  assert.equal(api.body.url, "https://api.example.com/api/v1/health/ready");
});

test("planSync reports unchanged when the existing monitor already matches", () => {
  const desired = desiredMonitors({ ANAN_PUBLIC_WEB_URL: "https://web.example.com" });
  const web = desired[0].body;
  const existing = [{ id: "1", attributes: { ...web, http_method: "get", regions: [...web.regions].reverse() } }];
  const [plan] = planSync(existing, [desired[0]]);
  assert.equal(plan.action, "unchanged");
  assert.equal(plan.id, "1");
});

test("syncMonitors creates and patches through the Better Stack API", async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, method: options.method ?? "GET", body: options.body ? JSON.parse(options.body) : null });
    if (url.includes("/monitors?")) return { ok: true, json: async () => ({ data: [], pagination: { next: null } }) };
    return { ok: true, json: async () => ({ data: { id: "new-id" } }) };
  };
  const results = await syncMonitors({
    env: { BETTER_STACK_API_TOKEN: "test-token", ANAN_PUBLIC_WEB_URL: "https://web.example.com", ANAN_PUBLIC_API_URL: "https://api.example.com/api/v1" },
    fetchImpl,
    log: () => {},
  });
  assert.equal(results.length, 2);
  assert.ok(results.every((row) => row.action === "create"));
  assert.equal(calls.filter((call) => call.method === "POST").length, 2);
  assert.ok(calls.every((call) => call.method === "GET" || call.body));
});

test("syncMonitors dry run writes nothing", async () => {
  const methods = [];
  const fetchImpl = async (url, options = {}) => {
    methods.push(options.method ?? "GET");
    if (url.includes("/monitors?")) return { ok: true, json: async () => ({ data: [], pagination: { next: null } }) };
    return { ok: true, json: async () => ({ data: {} }) };
  };
  const results = await syncMonitors({
    env: { BETTER_STACK_API_TOKEN: "test-token", UPTIME_DRY_RUN: "true" },
    fetchImpl,
    log: () => {},
  });
  assert.equal(results.length, 2);
  assert.ok(results.every((row) => row.dryRun === true));
  assert.deepEqual(methods, ["GET"]);
});

test("syncMonitors refuses to run without the API token", async () => {
  await assert.rejects(() => syncMonitors({ env: {}, fetchImpl: async () => ({ ok: true, json: async () => ({}) }) }), /BETTER_STACK_API_TOKEN/);
});
