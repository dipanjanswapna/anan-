#!/usr/bin/env node
/**
 * Worker shutdown audit.
 *
 *   node scripts/worker-audit.mjs
 *
 * Every background worker must either implement OnModuleDestroy or use the
 * shared WorkerRunner, otherwise a rolling deploy can cut a job in half. This
 * script scans the worker and scheduler files and reports any that do neither.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

export function listWorkerFiles(root = "apps/api/src") {
  const result = [];
  function walk(dir) {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      const stats = statSync(full);
      if (stats.isDirectory()) walk(full);
      else if (/\.(worker|schedule)\.ts$/.test(name) && !/\.spec\.ts$/.test(name)) result.push(full);
    }
  }
  walk(root);
  return result.sort();
}

export function audit(files = listWorkerFiles()) {
  const findings = [];
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    const safe = /onModuleDestroy|OnModuleDestroy|WorkerRunner/.test(text);
    if (!safe) findings.push(file);
  }
  return { files, findings, ok: findings.length === 0 };
}

function main() {
  const result = audit();
  console.log(`Checked ${result.files.length} worker/scheduler files.`);
  if (result.findings.length) {
    console.error("Workers without a shutdown guard:");
    for (const file of result.findings) console.error(`  ${file}`);
    return 1;
  }
  console.log("All worker/scheduler files have a shutdown guard.");
  return 0;
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  process.exit(main());
}
