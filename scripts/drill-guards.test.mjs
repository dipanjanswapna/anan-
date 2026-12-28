import { test } from "node:test";
import assert from "node:assert/strict";
import {
  evaluateLoadTarget,
  evaluateRestoreDrill,
  looksLikeProductionDbTarget,
  parseDbTarget,
  parseS3ListXml,
  summarizeInventory,
} from "./drill-guards.mjs";

const LOCAL_SOURCE = "postgresql://user:secret@localhost:5432/anan_dev?schema=public";
const LOCAL_DRILL = "postgresql://user:secret@localhost:5433/anan_drill";

test("parseDbTarget keeps host/database only, never credentials", () => {
  const target = parseDbTarget(LOCAL_SOURCE);
  assert.deepEqual(target, { host: "localhost", port: "5432", database: "anan_dev" });
  assert.equal(JSON.stringify(target).includes("secret"), false);
  assert.equal(parseDbTarget("mysql://x/y"), null);
  assert.equal(parseDbTarget(""), null);
  assert.equal(parseDbTarget(undefined), null);
});

test("restore drill: dry-run with a local scratch target is allowed", () => {
  const result = evaluateRestoreDrill({ sourceUrl: LOCAL_SOURCE, drillUrl: LOCAL_DRILL, execute: false });
  assert.equal(result.ok, true);
  assert.deepEqual(result.errors, []);
});

test("restore drill: execute requires typing the exact target database name", () => {
  const refused = evaluateRestoreDrill({ sourceUrl: LOCAL_SOURCE, drillUrl: LOCAL_DRILL, execute: true });
  assert.equal(refused.ok, false);
  assert.ok(refused.errors.some((e) => e.includes("--confirm-target anan_drill")));
  const wrong = evaluateRestoreDrill({
    sourceUrl: LOCAL_SOURCE,
    drillUrl: LOCAL_DRILL,
    execute: true,
    confirmTarget: "anan_dev",
  });
  assert.equal(wrong.ok, false);
  const allowed = evaluateRestoreDrill({
    sourceUrl: LOCAL_SOURCE,
    drillUrl: LOCAL_DRILL,
    execute: true,
    confirmTarget: "anan_drill",
  });
  assert.equal(allowed.ok, true);
});

test("restore drill: same database as source is refused", () => {
  const result = evaluateRestoreDrill({ sourceUrl: LOCAL_SOURCE, drillUrl: LOCAL_SOURCE, execute: false });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.includes("same database")));
});

test("restore drill: production-looking targets are refused with no override", () => {
  for (const drillUrl of [
    "postgresql://u:p@db.abc.supabase.co:5432/postgres",
    "postgresql://u:p@aws-0.pooler.supabase.com:6543/postgres",
    "postgresql://u:p@dpg-xyz.render.com:5432/anan",
    "postgresql://u:p@localhost:5432/anan_prod",
    "postgresql://u:p@prod-db.internal:5432/anan",
  ]) {
    const result = evaluateRestoreDrill({
      sourceUrl: LOCAL_SOURCE,
      drillUrl,
      execute: true,
      confirmTarget: parseDbTarget(drillUrl).database,
    });
    assert.equal(result.ok, false, drillUrl);
    assert.ok(result.errors.some((e) => e.includes("looks like production")), drillUrl);
  }
  assert.equal(looksLikeProductionDbTarget(parseDbTarget(LOCAL_DRILL)), false);
  assert.equal(looksLikeProductionDbTarget(null), true);
});

test("load smoke: localhost default bounds are allowed", () => {
  const result = evaluateLoadTarget({
    url: "http://localhost:4000/api/v1/health/ready",
    concurrency: 10,
    durationSeconds: 30,
  });
  assert.equal(result.ok, true);
});

test("load smoke: remote and production hosts need explicit flags", () => {
  const remote = evaluateLoadTarget({ url: "https://staging.example.com/health", concurrency: 5, requests: 100 });
  assert.equal(remote.ok, false);
  assert.ok(remote.errors.some((e) => e.includes("--allow-remote")));

  const staging = evaluateLoadTarget({
    url: "https://staging.example.com/health",
    concurrency: 5,
    requests: 100,
    allowRemote: true,
  });
  assert.equal(staging.ok, true);

  const prod = evaluateLoadTarget({
    url: "https://anan-api.onrender.com/api/v1/health/ready",
    concurrency: 5,
    requests: 100,
    allowRemote: true,
  });
  assert.equal(prod.ok, false);
  assert.ok(prod.errors.some((e) => e.includes("--allow-production")));
});

test("load smoke: bounds are hard-capped", () => {
  for (const input of [
    { concurrency: 51 },
    { concurrency: 0 },
    { concurrency: 5, durationSeconds: 301 },
    { concurrency: 5, requests: 20001 },
  ]) {
    const result = evaluateLoadTarget({ url: "http://localhost:4000/health", ...input });
    assert.equal(result.ok, false, JSON.stringify(input));
  }
});

test("inventory summary counts by prefix without keeping keys", () => {
  const summary = summarizeInventory([
    { key: "products/a.jpg", sizeBytes: 100 },
    { key: "products/b.jpg", sizeBytes: 50 },
    { key: "chat/c.pdf", sizeBytes: 25 },
  ]);
  assert.equal(summary.totalObjects, 3);
  assert.equal(summary.totalBytes, 175);
  assert.deepEqual(summary.byPrefix.products, { objects: 2, bytes: 150 });
  assert.equal(JSON.stringify(summary).includes("a.jpg"), false);
});

test("S3 list XML parsing reads keys, sizes and the continuation token", () => {
  const page = parseS3ListXml(
    `<ListBucketResult><IsTruncated>true</IsTruncated>` +
      `<Contents><Key>products/a&amp;b.jpg</Key><Size>123</Size></Contents>` +
      `<NextContinuationToken>tok-2</NextContinuationToken></ListBucketResult>`,
  );
  assert.deepEqual(page.objects, [{ key: "products/a&b.jpg", sizeBytes: 123 }]);
  assert.equal(page.nextToken, "tok-2");
  const last = parseS3ListXml(`<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>`);
  assert.equal(last.nextToken, null);
});
