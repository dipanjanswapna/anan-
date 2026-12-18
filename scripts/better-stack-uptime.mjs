#!/usr/bin/env node
/**
 * Better Stack uptime monitor sync (idempotent, env-driven).
 *
 *   BETTER_STACK_API_TOKEN=... node scripts/better-stack-uptime.mjs
 *   UPTIME_DRY_RUN=true BETTER_STACK_API_TOKEN=... node scripts/better-stack-uptime.mjs
 *
 * It reads the live services from `ANAN_PUBLIC_WEB_URL` and
 * `ANAN_PUBLIC_API_URL`, then creates or updates one Better Stack monitor per
 * service: the storefront home page and the API readiness check (keyword
 * `"database":"ok"`, so a 200 without a working database is still down).
 * Nothing is hardcoded and nothing is duplicated: an existing monitor is
 * matched by URL or name and only the fields that differ are sent.
 *
 * Environment:
 *   BETTER_STACK_API_TOKEN     required Uptime API token (Bearer)
 *   BETTER_STACK_API_URL       default https://uptime.betterstack.com/api/v2
 *   ANAN_PUBLIC_WEB_URL        default https://anan-web.vercel.app
 *   ANAN_PUBLIC_API_URL        default https://anan-api.onrender.com/api/v1
 *   UPTIME_DRY_RUN=true        print the plan, write nothing
 */

import { pathToFileURL } from "node:url";

const DEFAULT_WEB_URL = "https://anan-web.vercel.app";
const DEFAULT_API_URL = "https://anan-api.onrender.com/api/v1";
const DEFAULT_API_BASE = "https://uptime.betterstack.com/api/v2";

const trimSlash = (value) => value.replace(/\/+$/, "");

/** The monitors ANAN expects, built from the public service URLs. */
export function desiredMonitors(env = process.env) {
  const webUrl = trimSlash(env.ANAN_PUBLIC_WEB_URL || DEFAULT_WEB_URL);
  const apiUrl = trimSlash(env.ANAN_PUBLIC_API_URL || DEFAULT_API_URL);

  return [
    {
      key: "web-homepage",
      body: {
        pronounceable_name: "ANAN Web — Homepage",
        url: `${webUrl}/`,
        monitor_type: "status",
        http_method: "GET",
        check_frequency: 180,
        confirmation_period: 120,
        recovery_period: 180,
        request_timeout: 30,
        regions: ["eu", "us", "as", "au"],
        follow_redirects: true,
        verify_ssl: true,
        email: true,
        paused: false,
      },
    },
    {
      key: "api-readiness",
      body: {
        pronounceable_name: "ANAN API — Readiness",
        url: `${apiUrl}/health/ready`,
        monitor_type: "keyword",
        required_keyword: '"database":"ok"',
        http_method: "GET",
        check_frequency: 300,
        confirmation_period: 120,
        recovery_period: 180,
        request_timeout: 60,
        regions: ["as", "eu", "us"],
        follow_redirects: true,
        verify_ssl: true,
        email: true,
        paused: false,
      },
    },
  ];
}

function normalize(field, value) {
  if (field === "http_method" && typeof value === "string") return value.toLowerCase();
  if (Array.isArray(value)) return JSON.stringify([...value].sort());
  return value;
}

function sameValue(field, left, right) {
  return JSON.stringify(normalize(field, left)) === JSON.stringify(normalize(field, right));
}

/** Compare existing monitors with the desired ones; never duplicate a URL or name. */
export function planSync(existingMonitors, desired) {
  return desired.map(({ key, body }) => {
    const existing =
      existingMonitors.find((monitor) => monitor.attributes.url === body.url) ??
      existingMonitors.find((monitor) => monitor.attributes.pronounceable_name === body.pronounceable_name);

    if (!existing) return { key, action: "create", body };

    const changes = {};
    for (const field of Object.keys(body)) {
      if (!sameValue(field, existing.attributes[field], body[field])) changes[field] = body[field];
    }
    if (Object.keys(changes).length === 0) return { key, action: "unchanged", id: existing.id };
    return { key, action: "update", id: existing.id, body: changes };
  });
}

async function listMonitors(baseUrl, token, fetchImpl) {
  const monitors = [];
  let page = 1;
  for (;;) {
    const response = await fetchImpl(`${baseUrl}/monitors?per_page=100&page=${page}`, {
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    });
    if (!response.ok) throw new Error(`Better Stack list monitors failed: HTTP ${response.status}`);
    const payload = await response.json();
    monitors.push(...(payload.data ?? []));
    if (!payload.pagination?.next) break;
    page += 1;
  }
  return monitors;
}

/** Apply the plan to Better Stack and return one result row per monitor. */
export async function syncMonitors({ env = process.env, fetchImpl = fetch, log = console.log } = {}) {
  const token = env.BETTER_STACK_API_TOKEN || "";
  const baseUrl = trimSlash(env.BETTER_STACK_API_URL || DEFAULT_API_BASE);
  const dryRun = /^(1|true|yes)$/i.test(env.UPTIME_DRY_RUN || "");

  if (!token) {
    throw new Error("BETTER_STACK_API_TOKEN is not set. Set the Uptime API token first.");
  }

  const desired = desiredMonitors(env);
  const existing = await listMonitors(baseUrl, token, fetchImpl);
  const plans = planSync(existing, desired);
  const results = [];

  for (const plan of plans) {
    if (plan.action === "unchanged") {
      log(`[better-stack] unchanged: ${plan.key} (${plan.id})`);
      results.push({ key: plan.key, action: "unchanged", id: plan.id });
      continue;
    }
    if (dryRun) {
      log(`[better-stack] dry run ${plan.action}: ${plan.key} ${JSON.stringify(plan.body)}`);
      results.push({ key: plan.key, action: plan.action, dryRun: true, ...(plan.id ? { id: plan.id } : {}) });
      continue;
    }

    const url = plan.action === "create" ? `${baseUrl}/monitors` : `${baseUrl}/monitors/${plan.id}`;
    const method = plan.action === "create" ? "POST" : "PATCH";
    const response = await fetchImpl(url, {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(plan.body),
    });
    if (!response.ok) {
      throw new Error(`Better Stack ${plan.action} ${plan.key} failed: HTTP ${response.status} ${await response.text()}`);
    }
    const payload = await response.json();
    const id = payload.data?.id ?? plan.id;
    log(`[better-stack] ${plan.action}: ${plan.key} (${id})`);
    results.push({ key: plan.key, action: plan.action, id });
  }

  return results;
}

async function main() {
  try {
    await syncMonitors();
    return 0;
  } catch (error) {
    console.error(`[better-stack] ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(await main());
}
