#!/usr/bin/env node
/**
 * Order, payment and stock concurrency check.
 *
 *   node scripts/load/order-concurrency.mjs --url http://127.0.0.1:4000/api/v1 --path /checkout --body-file ./checkout.json --concurrency 20 --requests 50
 *
 * It sends the same request body many times at once and reports status counts.
 * Use it against a staging API with a seeded cart and a demo seller token. A
 * correct stock implementation must never oversell: the number of 2xx
 * responses plus the number of stock-conflict 4xx responses must equal the
 * number of requests, and the final stock must match the starting stock minus
 * the successful orders.
 */

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  return process.argv[index + 1] ?? fallback;
}

const baseUrl = arg("url", "http://127.0.0.1:4000/api/v1").replace(/\/$/, "");
const requestPath = arg("path", "");
const bodyFile = arg("body-file", "");
const concurrency = Number(arg("concurrency", "20"));
const requests = Number(arg("requests", "50"));
const token = arg("token", process.env.ACCESS_TOKEN ?? "");

if (!requestPath.startsWith("/")) {
  console.error("--path must start with /");
  process.exit(2);
}
if (!Number.isInteger(concurrency) || concurrency < 1 || !Number.isInteger(requests) || requests < 1) {
  console.error("--concurrency and --requests must be positive integers.");
  process.exit(2);
}

const { readFileSync } = await import("node:fs");
const body = bodyFile ? readFileSync(bodyFile, "utf8") : "{}";
const url = `${baseUrl}${requestPath}`;
const latencies = [];
const statuses = new Map();
let failures = 0;
let next = 0;

async function one() {
  const start = Date.now();
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body,
    });
    latencies.push(Date.now() - start);
    statuses.set(response.status, (statuses.get(response.status) ?? 0) + 1);
    if (response.status >= 500) failures += 1;
    await response.arrayBuffer();
  } catch {
    failures += 1;
    statuses.set("network-error", (statuses.get("network-error") ?? 0) + 1);
  }
}

async function worker() {
  while (true) {
    const current = next;
    next += 1;
    if (current >= requests) return;
    await one();
  }
}

const startedAt = Date.now();
await Promise.all(Array.from({ length: Math.min(concurrency, requests) }, () => worker()));
const elapsedMs = Date.now() - startedAt;
latencies.sort((a, b) => a - b);
const percentile = (p) => latencies[Math.min(latencies.length - 1, Math.floor((p / 100) * latencies.length))] ?? 0;

console.log(JSON.stringify({
  url,
  concurrency,
  requests,
  elapsedMs,
  requestsPerSecond: Number((requests / (elapsedMs / 1000)).toFixed(2)),
  statusCounts: Object.fromEntries(statuses),
  latencyMs: { p50: percentile(50), p95: percentile(95), p99: percentile(99) },
  serverErrors: failures,
}, null, 2));

process.exit(failures > 0 ? 1 : 0);
