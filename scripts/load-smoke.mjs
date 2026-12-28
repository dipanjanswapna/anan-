#!/usr/bin/env node
/**
 * Bounded load smoke script (KI-002).
 *
 * GET-only smoke load against one URL with hard bounds, so a first staging
 * load check cannot accidentally become a production stress test:
 * localhost by default, remote hosts need --allow-remote, production-looking
 * hosts additionally need --allow-production, concurrency <= 50,
 * duration <= 300s, requests <= 20000.
 *
 * Usage:
 *   node scripts/load-smoke.mjs                                   # localhost health, 10 concurrent, 30s
 *   node scripts/load-smoke.mjs --url http://localhost:4000/api/v1/catalog/products --requests 500 --concurrency 20
 *   node scripts/load-smoke.mjs --url https://staging.example.com/api/v1/health/ready --allow-remote --duration-seconds 60
 *   node scripts/load-smoke.mjs --help
 *
 * Prints JSON: requests, rps, latency percentiles, status counts. Exits 1 on
 * any network error or 5xx so a broken run is not reported as a pass.
 * No credentials are accepted or printed; use only public GET routes.
 */
import { evaluateLoadTarget, LOAD_LIMITS } from "./drill-guards.mjs";

const HELP = `Bounded load smoke (KI-002). GET only, public routes only.

Usage:
  node scripts/load-smoke.mjs [--url <url>] [--concurrency <n>]
      [--duration-seconds <n> | --requests <n>] [--timeout-ms <n>]
      [--allow-remote] [--allow-production]

Defaults: --url http://localhost:4000/api/v1/health/ready --concurrency 10
--duration-seconds 30. Hard bounds: concurrency <= ${LOAD_LIMITS.maxConcurrency},
duration <= ${LOAD_LIMITS.maxDurationSeconds}s, requests <= ${LOAD_LIMITS.maxRequests}.
Remote hosts need --allow-remote; production-looking hosts also need
--allow-production. Exits 1 on any network error or 5xx.`;

const args = process.argv.slice(2);
if (args.includes("--help") || args.includes("-h")) {
  console.log(HELP);
  process.exit(0);
}
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};

const url = option("url", "http://localhost:4000/api/v1/health/ready");
const concurrency = Number(option("concurrency", "10"));
const requests = args.includes("--requests") ? Number(option("requests")) : null;
const durationSeconds = requests == null ? Number(option("duration-seconds", "30")) : null;
const timeoutMs = Math.max(100, Math.min(30_000, Number(option("timeout-ms", "10000")) || 10_000));

const verdict = evaluateLoadTarget({
  url,
  concurrency,
  durationSeconds,
  requests,
  allowRemote: args.includes("--allow-remote"),
  allowProduction: args.includes("--allow-production"),
});
if (!verdict.ok) {
  for (const error of verdict.errors) console.error(`REFUSED: ${error}`);
  process.exit(2);
}

const latencies = [];
const statuses = new Map();
let networkErrors = 0;
let issued = 0;
const deadline = durationSeconds == null ? Infinity : performance.now() + durationSeconds * 1000;

async function worker() {
  while (true) {
    if (requests != null && issued >= requests) return;
    if (performance.now() >= deadline) return;
    issued += 1;
    const started = performance.now();
    try {
      const response = await fetch(url, { method: "GET", signal: AbortSignal.timeout(timeoutMs) });
      await response.arrayBuffer();
      statuses.set(response.status, (statuses.get(response.status) ?? 0) + 1);
    } catch {
      networkErrors += 1;
    } finally {
      latencies.push(performance.now() - started);
    }
  }
}

const startedAt = performance.now();
await Promise.all(Array.from({ length: concurrency }, () => worker()));
const elapsedMs = performance.now() - startedAt;
const sorted = latencies.sort((a, b) => a - b);
const percentile = (fraction) =>
  sorted.length === 0
    ? null
    : Math.round(sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1))]);
const serverErrors = [...statuses.entries()]
  .filter(([status]) => status >= 500)
  .reduce((sum, [, count]) => sum + count, 0);

console.log(
  JSON.stringify(
    {
      url,
      concurrency,
      requests: latencies.length,
      elapsedMs: Math.round(elapsedMs),
      requestsPerSecond: Math.round((latencies.length / elapsedMs) * 1000),
      latencyMs: { p50: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99) },
      statuses: Object.fromEntries([...statuses.entries()].sort(([a], [b]) => a - b)),
      networkErrors,
    },
    null,
    2,
  ),
);
if (networkErrors > 0 || serverErrors > 0 || latencies.length === 0) {
  console.error("Load smoke FAILED (network errors, 5xx responses, or no requests completed).");
  process.exit(1);
}
console.log("Load smoke passed (no network errors, no 5xx).");
