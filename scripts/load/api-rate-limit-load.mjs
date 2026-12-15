#!/usr/bin/env node
/**
 * Small HTTP load test for the API rate-limit path (KI-002 / KI-075).
 * Uses only Node built-ins; no extra dependency.
 *
 * Usage:
 *   node scripts/load/api-rate-limit-load.mjs \
 *     --url http://localhost:4000/api/v1/health/ready \
 *     --requests 2000 --concurrency 50 --header "Authorization: Bearer ..."
 *
 * Run it against staging or a local server built from the branch. It prints
 * requests/second, latency percentiles and the HTTP status counts. It exits 1
 * on any network error or 5xx, so a broken run is not reported as a pass.
 */
const args = process.argv.slice(2);
function option(name, fallback) {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}
const url = option("url", "http://localhost:4000/api/v1/health/ready");
const total = Math.max(1, Number(option("requests", "1000")));
const concurrency = Math.max(1, Math.min(total, Number(option("concurrency", "25"))));
const timeoutMs = Math.max(100, Number(option("timeout-ms", "10000")));
const headers = {};
for (let index = 0; index < args.length; index += 1) {
  if (args[index] === "--header" && args[index + 1]) {
    const [name, ...rest] = args[index + 1].split(":");
    if (name && rest.length > 0) headers[name.trim()] = rest.join(":").trim();
    index += 1;
  }
}

const latencies = [];
const statuses = new Map();
let networkErrors = 0;
let nextIndex = 0;
let startedAt = 0;

async function worker() {
  while (true) {
    const current = nextIndex;
    nextIndex += 1;
    if (current >= total) return;
    const started = performance.now();
    try {
      const response = await fetch(url, {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(timeoutMs),
      });
      await response.arrayBuffer();
      statuses.set(response.status, (statuses.get(response.status) ?? 0) + 1);
    } catch {
      networkErrors += 1;
    } finally {
      latencies.push(performance.now() - started);
    }
  }
}

function percentile(sorted, fraction) {
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1));
  return sorted[index];
}

startedAt = performance.now();
await Promise.all(Array.from({ length: concurrency }, () => worker()));
const elapsedMs = performance.now() - startedAt;
const sorted = latencies.sort((left, right) => left - right);
const failed = networkErrors + [...statuses.entries()].filter(([status]) => status >= 500).reduce((sum, [, count]) => sum + count, 0);

console.log(
  JSON.stringify(
    {
      url,
      requests: total,
      concurrency,
      elapsedMs: Math.round(elapsedMs),
      requestsPerSecond: Math.round((total / elapsedMs) * 1000),
      latencyMs: {
        p50: Math.round(percentile(sorted, 0.5)),
        p95: Math.round(percentile(sorted, 0.95)),
        p99: Math.round(percentile(sorted, 0.99)),
        max: Math.round(sorted[sorted.length - 1] ?? 0),
      },
      statuses: Object.fromEntries([...statuses.entries()].sort(([left], [right]) => left - right)),
      networkErrors,
    },
    null,
    2,
  ),
);
process.exitCode = failed > 0 ? 1 : 0;
