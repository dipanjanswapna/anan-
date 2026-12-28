#!/usr/bin/env node
/**
 * Read-only media bucket inventory (KI-091).
 *
 * Lists object counts and bytes per top-level prefix for the configured
 * media storage — public bucket and private bucket — without downloading,
 * modifying or deleting anything, and without printing individual object
 * keys (chat/CMS keys are private). Use it before/after a bucket split,
 * backfill or sweep dry-run to prove what actually exists where.
 *
 * Usage:
 *   node scripts/media-bucket-inventory.mjs          # human summary
 *   node scripts/media-bucket-inventory.mjs --json   # machine-readable
 *   node scripts/media-bucket-inventory.mjs --help
 *
 * Environment (same names as the API; values are never printed):
 *   S3/R2:    AWS_S3_BUCKET, AWS_REGION, AWS_ACCESS_KEY_ID,
 *             AWS_SECRET_ACCESS_KEY, optional S3_ENDPOINT_URL,
 *             PRIVATE_S3_BUCKET, PRIVATE_S3_ENDPOINT_URL
 *   Supabase: SUPABASE_URL, SUPABASE_MEDIA_BUCKET,
 *             SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEY),
 *             SUPABASE_PRIVATE_MEDIA_BUCKET
 *   Local:    MEDIA_LOCAL_DIR (used when no object driver is configured)
 *
 * Exit codes: 0 inventory complete, 1 a listing failed, 2 bad usage.
 */
import { createHash, createHmac } from "node:crypto";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { parseS3ListXml, summarizeInventory } from "./drill-guards.mjs";

const HELP = `Read-only media bucket inventory (KI-091). Counts/bytes per prefix; no keys printed.

Usage:
  node scripts/media-bucket-inventory.mjs [--json] [--max-pages <n>]

Environment (names only): AWS_S3_BUCKET, AWS_REGION, AWS_ACCESS_KEY_ID,
AWS_SECRET_ACCESS_KEY, S3_ENDPOINT_URL, PRIVATE_S3_BUCKET,
PRIVATE_S3_ENDPOINT_URL — or SUPABASE_URL, SUPABASE_MEDIA_BUCKET,
SUPABASE_SERVICE_ROLE_KEY, SUPABASE_PRIVATE_MEDIA_BUCKET — or MEDIA_LOCAL_DIR
for the local fallback. Nothing is modified or deleted.`;

const args = process.argv.slice(2);
if (args.includes("--help") || args.includes("-h")) {
  console.log(HELP);
  process.exit(0);
}
const asJson = args.includes("--json");
const maxPagesIndex = args.indexOf("--max-pages");
const maxPages = Math.max(1, Math.min(100, Number(args[maxPagesIndex + 1]) || 20));

const env = process.env;
const filled = (key) => typeof env[key] === "string" && env[key].trim().length > 0;

const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const hmac = (key, value) => createHmac("sha256", key).update(value).digest();

async function listS3Bucket({ bucket, endpoint }) {
  const region = env.AWS_REGION;
  const host = endpoint ? new URL(endpoint).host : `${bucket}.s3.${region}.amazonaws.com`;
  const basePath = endpoint ? `/${bucket}` : "";
  const objects = [];
  let token = null;
  for (let page = 0; page < maxPages; page += 1) {
    const query = { "list-type": "2", "max-keys": "1000" };
    if (token) query["continuation-token"] = token;
    const canonicalQuery = Object.entries(query)
      .map(([k, v]) => [encodeURIComponent(k), encodeURIComponent(v)])
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}=${v}`)
      .join("&");
    const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
    const dateStamp = amzDate.slice(0, 8);
    const scope = `${dateStamp}/${region}/s3/aws4_request`;
    const canonicalHeaders = `host:${host}\nx-amz-content-sha256:UNSIGNED-PAYLOAD\nx-amz-date:${amzDate}\n`;
    const canonicalRequest = [
      "GET",
      basePath || "/",
      canonicalQuery,
      canonicalHeaders,
      "host;x-amz-content-sha256;x-amz-date",
      "UNSIGNED-PAYLOAD",
    ].join("\n");
    const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonicalRequest)].join("\n");
    const signingKey = hmac(
      hmac(hmac(hmac(`AWS4${env.AWS_SECRET_ACCESS_KEY}`, dateStamp), region), "s3"),
      "aws4_request",
    );
    const signature = createHmac("sha256", signingKey).update(stringToSign).digest("hex");
    const response = await fetch(`https://${host}${basePath || "/"}?${canonicalQuery}`, {
      headers: {
        Authorization:
          `AWS4-HMAC-SHA256 Credential=${env.AWS_ACCESS_KEY_ID}/${scope}, ` +
          `SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=${signature}`,
        "x-amz-content-sha256": "UNSIGNED-PAYLOAD",
        "x-amz-date": amzDate,
      },
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`ListObjectsV2 failed with status ${response.status}.`);
    const parsed = parseS3ListXml(await response.text());
    objects.push(...parsed.objects);
    token = parsed.nextToken;
    if (!token) return { objects, truncated: false };
  }
  return { objects, truncated: true };
}

async function listSupabaseBucket(bucket) {
  const base = env.SUPABASE_URL.replace(/\/+$/, "");
  const key = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SECRET_KEY;
  const objects = [];
  const queue = [""];
  let folders = 0;
  while (queue.length > 0 && folders < 500) {
    const prefix = queue.shift();
    folders += 1;
    const response = await fetch(`${base}/storage/v1/object/list/${encodeURIComponent(bucket)}`, {
      method: "POST",
      headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ prefix, limit: 1000, offset: 0 }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`Supabase list failed with status ${response.status}.`);
    for (const entry of await response.json()) {
      const fullKey = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.id == null) queue.push(fullKey); // folder placeholder
      else objects.push({ key: fullKey, sizeBytes: Number(entry.metadata?.size ?? 0) });
    }
  }
  return { objects, truncated: queue.length > 0 };
}

async function listLocal(root) {
  const objects = [];
  async function walk(dir) {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const target = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(target);
      else if (entry.isFile()) {
        objects.push({
          key: path.relative(root, target).split(path.sep).join("/"),
          sizeBytes: (await stat(target)).size,
        });
      }
    }
  }
  await walk(root);
  return { objects, truncated: false };
}

async function inventory() {
  const report = { driver: "local", buckets: {} };
  const s3Configured =
    filled("AWS_S3_BUCKET") && filled("AWS_REGION") &&
    filled("AWS_ACCESS_KEY_ID") && filled("AWS_SECRET_ACCESS_KEY");
  const supabaseConfigured =
    filled("SUPABASE_URL") && filled("SUPABASE_MEDIA_BUCKET") &&
    (filled("SUPABASE_SERVICE_ROLE_KEY") || filled("SUPABASE_SECRET_KEY"));

  if (s3Configured) {
    report.driver = "s3";
    const endpoint = filled("S3_ENDPOINT_URL") ? env.S3_ENDPOINT_URL.replace(/\/+$/, "") : null;
    report.buckets.public = summarizeInventory(
      (await listS3Bucket({ bucket: env.AWS_S3_BUCKET, endpoint })).objects,
    );
    if (filled("PRIVATE_S3_BUCKET") && env.PRIVATE_S3_BUCKET !== env.AWS_S3_BUCKET) {
      const privateEndpoint = filled("PRIVATE_S3_ENDPOINT_URL")
        ? env.PRIVATE_S3_ENDPOINT_URL.replace(/\/+$/, "")
        : endpoint;
      report.buckets.private = summarizeInventory(
        (await listS3Bucket({ bucket: env.PRIVATE_S3_BUCKET, endpoint: privateEndpoint })).objects,
      );
    } else {
      report.buckets.private = "same as public (PRIVATE_S3_BUCKET unset or equal)";
    }
  } else if (supabaseConfigured) {
    report.driver = "supabase";
    report.buckets.public = summarizeInventory(
      (await listSupabaseBucket(env.SUPABASE_MEDIA_BUCKET)).objects,
    );
    if (filled("SUPABASE_PRIVATE_MEDIA_BUCKET") &&
        env.SUPABASE_PRIVATE_MEDIA_BUCKET !== env.SUPABASE_MEDIA_BUCKET) {
      report.buckets.private = summarizeInventory(
        (await listSupabaseBucket(env.SUPABASE_PRIVATE_MEDIA_BUCKET)).objects,
      );
    } else {
      report.buckets.private = "same as public (SUPABASE_PRIVATE_MEDIA_BUCKET unset or equal)";
    }
  } else {
    const root = path.resolve(env.MEDIA_LOCAL_DIR || path.resolve(process.cwd(), ".media"));
    report.buckets.local = summarizeInventory((await listLocal(root)).objects);
    report.note =
      "No object driver configured (AWS_* / SUPABASE_* incomplete); inventoried the local media directory only. In production this state is degraded — see media-storage-preflight.";
  }
  return report;
}

try {
  const report = await inventory();
  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`Media inventory (driver: ${report.driver}, read-only)`);
    for (const [name, summary] of Object.entries(report.buckets)) {
      if (typeof summary === "string") {
        console.log(`  ${name}: ${summary}`);
        continue;
      }
      console.log(`  ${name}: ${summary.totalObjects} objects, ${summary.totalBytes} bytes`);
      for (const [prefix, counts] of Object.entries(summary.byPrefix).sort()) {
        console.log(`    ${prefix}/  ${counts.objects} objects, ${counts.bytes} bytes`);
      }
    }
    if (report.note) console.log(`Note: ${report.note}`);
  }
} catch (error) {
  console.error(`Inventory failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
