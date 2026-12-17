#!/usr/bin/env node
/**
 * Repeatable full-app review runner.
 *
 * Runs the same checks as the repository CI (typecheck, lint, unit tests,
 * builds, security scan, ops script tests, Python service tests) and writes a
 * timestamped JSON summary to docs/reviews/auto-review-last.json.
 *
 * Usage:
 *   node scripts/auto-review.mjs              # full run (includes builds)
 *   node scripts/auto-review.mjs --no-build   # skip API and web builds
 *   PNPM_BIN=/path/to/pnpm PYTHON_BIN=/path/to/python node scripts/auto-review.mjs
 *
 * Exit code is 0 only when every executed step passed. A skipped step (missing
 * tool) is reported as "skipped", never as "pass".
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = new Set(process.argv.slice(2));
const skipBuild = args.has("--no-build");
const pnpm = process.env.PNPM_BIN || "pnpm";
const python = process.env.PYTHON_BIN || "python3";

const steps = [
  { name: "api-typecheck", cmd: pnpm, args: ["--filter", "@anan/api", "typecheck"] },
  { name: "api-tests", cmd: pnpm, args: ["--filter", "@anan/api", "exec", "jest", "--runInBand"] },
  { name: "api-build", cmd: pnpm, args: ["--filter", "@anan/api", "build"], build: true },
  { name: "web-typecheck", cmd: pnpm, args: ["--filter", "@anan/web", "typecheck"] },
  { name: "web-lint", cmd: pnpm, args: ["--filter", "@anan/web", "lint"] },
  { name: "web-tests", cmd: pnpm, args: ["--filter", "@anan/web", "test"] },
  { name: "web-build", cmd: pnpm, args: ["--filter", "@anan/web", "build"], build: true },
  { name: "security-scan", cmd: process.execPath, args: ["scripts/security-scan.mjs"] },
  {
    name: "ops-script-tests",
    cmd: process.execPath,
    args: [
      "--test",
      "scripts/watchdog.test.mjs",
      "scripts/prod-preflight.test.mjs",
      "scripts/ops-check.test.mjs",
      "scripts/outbox-health.test.mjs",
      "scripts/db-connection-budget.test.mjs",
      "scripts/storage-check.test.mjs",
      "scripts/payment-gateway-check.test.mjs",
      "scripts/courier-check.test.mjs",
      "scripts/mfa-check.test.mjs",
      "scripts/media-safety-check.test.mjs",
    ],
  },
  { name: "worker-tests", cmd: python, args: ["-m", "unittest", "discover", "-s", "tests"], cwd: "services/social-media-worker" },
  { name: "social-ai-tests", cmd: python, args: ["-m", "unittest", "discover", "-s", "tests"], cwd: "services/social-ai" },
  { name: "autopromotion-tests", cmd: python, args: ["-m", "unittest", "discover", "-s", "tests"], cwd: "services/autopromotion-engine" },
];

function gitHead() {
  const result = spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" });
  return result.status === 0 ? result.stdout.trim() : null;
}

const results = [];
for (const step of steps) {
  if (step.build && skipBuild) {
    results.push({ name: step.name, status: "skipped", reason: "--no-build" });
    process.stdout.write(`SKIP ${step.name} (--no-build)\n`);
    continue;
  }
  const cwd = step.cwd ? resolve(root, step.cwd) : root;
  const startedAt = Date.now();
  process.stdout.write(`RUN  ${step.name}\n`);
  const result = spawnSync(step.cmd, step.args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const durationMs = Date.now() - startedAt;
  if (result.error && result.error.code === "ENOENT") {
    results.push({ name: step.name, status: "skipped", reason: `missing command: ${step.cmd}`, durationMs });
    process.stdout.write(`SKIP ${step.name} (missing command: ${step.cmd})\n`);
    continue;
  }
  const status = result.status === 0 ? "pass" : "fail";
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  results.push({
    name: step.name,
    status,
    exitCode: result.status,
    durationMs,
    tail: output.split("\n").slice(-6).join("\n").trim(),
  });
  process.stdout.write(`${status === "pass" ? "PASS" : "FAIL"} ${step.name} (exit ${result.status})\n`);
}

const failed = results.filter((step) => step.status === "fail");
const report = {
  generatedAt: new Date().toISOString(),
  gitHead: gitHead(),
  skippedBuild: skipBuild,
  failed: failed.length,
  results,
};
const outFile = resolve(root, "docs/reviews/auto-review-last.json");
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, `${JSON.stringify(report, null, 2)}\n`);
process.stdout.write(`\nReport: ${outFile}\nFailed steps: ${failed.length}\n`);
process.exit(failed.length === 0 ? 0 : 1);
