#!/usr/bin/env node
/**
 * Body-parser and upload-concurrency load check for product image streams.
 *
 *   node scripts/load/body-memory.mjs --url http://127.0.0.1:4000/api/v1 \
 *     --token "$SELLER_TOKEN" --product <productId> --concurrency 4 --requests 20 --size 13000000
 *
 * Each request streams a large raw image body (64 KiB chunks) to the
 * product-image stream route, like the browser does. The body starts with a
 * JPEG marker, so the only expected rejections are:
 *   - HTTP 413 when the image is larger than the 10 MB cap;
 *   - HTTP 503 when the upload concurrency gate is full.
 *
 * `--accept` overrides the list of expected statuses (default "413,503").
 * Any other status, any 5xx and any network error counts as a failure and
 * exits 1.
 *
 * Options:
 *   --route seller|admin   product-image route (default seller)
 *   --product <id>         product id (default load-test); use a real product
 *                          with no colours, or pass --color <colorName>
 *   --color <name>         value for the colorName query parameter
 *   --size <bytes>         image size per request (default 13000000)
 *
 * Authentication: --token, or SELLER_TOKEN (admin route: ADMIN_TOKEN).
 * Memory use must be observed on the API process separately (for example
 * `top -p <pid>` or a container metric); this script only proves whether the
 * limits and the concurrency gate behave.
 */

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  return process.argv[index + 1] ?? fallback;
}

const baseUrl = arg("url", "http://127.0.0.1:4000/api/v1").replace(/\/$/, "");
const concurrency = Number(arg("concurrency", "4"));
const requests = Number(arg("requests", "20"));
const size = Number(arg("size", "13000000"));
const product = arg("product", "load-test");
const route = arg("route", "seller");
const color = arg("color", "");
const accept = new Set(
  String(arg("accept", "413,503"))
    .split(",")
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isInteger(value)),
);
const token = arg("token", route === "admin" ? process.env.ADMIN_TOKEN ?? "" : process.env.SELLER_TOKEN ?? process.env.ADMIN_TOKEN ?? "");

if (!Number.isInteger(concurrency) || concurrency < 1) {
  console.error("--concurrency must be a positive integer.");
  process.exit(2);
}
if (!Number.isInteger(requests) || requests < 1) {
  console.error("--requests must be a positive integer.");
  process.exit(2);
}
if (!Number.isInteger(size) || size < 1) {
  console.error("--size must be a positive integer.");
  process.exit(2);
}
if (!/^[a-zA-Z0-9_-]{1,64}$/.test(product)) {
  console.error("--product must be 1-64 letters, digits, underscores or dashes.");
  process.exit(2);
}
if (route !== "seller" && route !== "admin") {
  console.error("--route must be seller or admin.");
  process.exit(2);
}
if (accept.size === 0) {
  console.error("--accept must list at least one HTTP status code.");
  process.exit(2);
}

const path = route === "admin"
  ? `/admin/products/${product}/images/direct/stream`
  : `/sellers/me/products/${product}/images/direct/stream`;
const query = new URLSearchParams({ altText: "load test" });
if (color) query.set("colorName", color);
const url = `${baseUrl}${path}?${query.toString()}`;

const CHUNK_BYTES = 64 * 1024;
const latencies = [];
const statuses = new Map();
let serverErrors = 0;
let unexpectedStatuses = 0;
let networkErrors = 0;
let next = 0;

// A fresh stream per request; the JPEG marker is only in the first bytes.
function imageBody() {
  let offset = 0;
  return new ReadableStream({
    pull(controller) {
      if (offset >= size) {
        controller.close();
        return;
      }
      const length = Math.min(CHUNK_BYTES, size - offset);
      const chunk = Buffer.allocUnsafe(length);
      chunk.fill(0x41);
      if (offset === 0) {
        chunk[0] = 0xff;
        if (length > 1) chunk[1] = 0xd8;
        if (length > 2) chunk[2] = 0xff;
      }
      offset += length;
      controller.enqueue(chunk);
    },
  });
}

async function one() {
  const start = Date.now();
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "image/jpeg", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: imageBody(),
      duplex: "half",
    });
    const ms = Date.now() - start;
    latencies.push(ms);
    statuses.set(response.status, (statuses.get(response.status) ?? 0) + 1);
    if (response.status >= 500) serverErrors += 1;
    if (!accept.has(response.status)) unexpectedStatuses += 1;
    await response.arrayBuffer();
  } catch {
    networkErrors += 1;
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
const failures = networkErrors + unexpectedStatuses;

console.log(JSON.stringify({
  url,
  route,
  concurrency,
  requests,
  sizeBytes: size,
  acceptedStatuses: [...accept],
  elapsedMs,
  requestsPerSecond: Number((requests / (elapsedMs / 1000)).toFixed(2)),
  statusCounts: Object.fromEntries(statuses),
  latencyMs: { p50: percentile(50), p95: percentile(95), p99: percentile(99), max: Math.max(...latencies, 0) },
  serverErrors,
  unexpectedStatuses,
  networkErrors,
  failures,
}, null, 2));

process.exit(failures > 0 ? 1 : 0);
