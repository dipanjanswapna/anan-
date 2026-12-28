#!/usr/bin/env node
/**
 * Guarded database backup + restore drill (KI-001).
 *
 * Dumps SOURCE_DATABASE_URL with pg_dump and restores it into the scratch
 * DRILL_DATABASE_URL, then compares row counts of the tables that matter.
 * This is the guarded successor to scripts/backup-restore-test.sh: dry-run
 * by default, explicit --execute plus a hand-typed target confirmation, and
 * production-looking restore targets are always refused (no override).
 *
 * Usage:
 *   SOURCE_DATABASE_URL=<...> DRILL_DATABASE_URL=<...> \
 *     node scripts/db-backup-restore-drill.mjs            # dry-run plan only
 *   SOURCE_DATABASE_URL=<...> DRILL_DATABASE_URL=<...> \
 *     node scripts/db-backup-restore-drill.mjs --execute --confirm-target <drill-db-name>
 *
 * Environment (names only; values are never printed):
 *   SOURCE_DATABASE_URL  database to dump (may be a backup of production)
 *   DRILL_DATABASE_URL   scratch database to restore into; its public schema
 *                        is dropped and recreated. Never production.
 *   DRILL_TABLES         optional space-separated table list for row counts
 *
 * Exit codes: 0 pass / dry-run ok, 1 drill mismatch or tool failure,
 * 2 refused by a guard or a required tool/URL is missing.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { evaluateRestoreDrill } from "./drill-guards.mjs";

const HELP = `Guarded database backup + restore drill (KI-001). Dry-run by default.

Usage:
  SOURCE_DATABASE_URL=<...> DRILL_DATABASE_URL=<...> node scripts/db-backup-restore-drill.mjs
  SOURCE_DATABASE_URL=<...> DRILL_DATABASE_URL=<...> node scripts/db-backup-restore-drill.mjs --execute --confirm-target <drill-db-name>

Flags:
  --execute                 actually dump + restore (default: print the plan only)
  --confirm-target <name>   exact drill database name, required with --execute
  --help                    this text

The drill target must be a scratch database: production-looking or managed
cloud hosts are refused with no override. URL values are never printed.`;

const args = process.argv.slice(2);
if (args.includes("--help") || args.includes("-h")) {
  console.log(HELP);
  process.exit(0);
}
const execute = args.includes("--execute");
const confirmIndex = args.indexOf("--confirm-target");
const confirmTarget = confirmIndex >= 0 ? args[confirmIndex + 1] : undefined;

const sourceUrl = process.env.SOURCE_DATABASE_URL;
const drillUrl = process.env.DRILL_DATABASE_URL;
const verdict = evaluateRestoreDrill({ sourceUrl, drillUrl, execute, confirmTarget });
if (!verdict.ok) {
  for (const error of verdict.errors) console.error(`REFUSED: ${error}`);
  process.exit(2);
}

const tables = (process.env.DRILL_TABLES ??
  "User Product Order SellerOrder OrderItem DigitalOrder DigitalOrderItem OutboxEvent AdminAuditLog")
  .split(/\s+/)
  .filter(Boolean);

console.log(`Source:      ${verdict.source.host}:${verdict.source.port}/${verdict.source.database} (SOURCE_DATABASE_URL)`);
console.log(`Drill target: ${verdict.target.host}:${verdict.target.port}/${verdict.target.database} (DRILL_DATABASE_URL)`);
console.log(`Row-count tables: ${tables.join(" ")}`);

if (!execute) {
  console.log(
    [
      "",
      "DRY RUN — nothing was dumped, dropped or restored. With --execute this drill would:",
      "  1. pg_dump --format=custom the source into a temp file (fails if < 1024 bytes)",
      "  2. DROP + recreate the public schema of the drill target only",
      "  3. pg_restore --exit-on-error into the drill target",
      "  4. Compare row counts per table + applied _prisma_migrations count",
      "",
      `To run it: node scripts/db-backup-restore-drill.mjs --execute --confirm-target ${verdict.target.database}`,
    ].join("\n"),
  );
  process.exit(0);
}

for (const tool of ["pg_dump", "pg_restore", "psql"]) {
  if (spawnSync(tool, ["--version"], { stdio: "ignore" }).status !== 0) {
    console.error(`${tool} is not installed or not on PATH.`);
    process.exit(2);
  }
}

// libpq rejects Prisma's ?schema=public; the drill always covers the whole DB.
const libpq = (url) => url.split("?")[0];
const source = libpq(sourceUrl);
const drill = libpq(drillUrl);

function run(tool, toolArgs, { capture = false } = {}) {
  const result = spawnSync(tool, toolArgs, {
    encoding: "utf8",
    stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit",
  });
  return result;
}

const tmp = mkdtempSync(path.join(tmpdir(), "anan-restore-drill-"));
try {
  const dump = path.join(tmp, "drill.dump");
  console.log("1/4 Dumping the source database");
  if (run("pg_dump", ["--format=custom", "--no-owner", "--no-privileges", "--file", dump, source]).status !== 0) {
    console.error("pg_dump failed.");
    process.exit(1);
  }
  const size = statSync(dump).size;
  if (size <= 1023) {
    console.error(`The dump is only ${size} bytes; treating the backup as failed.`);
    process.exit(1);
  }
  console.log(`Dump written (${size} bytes).`);

  console.log("2/4 Emptying the drill database (public schema)");
  const emptied = run("psql", [
    drill,
    "-v",
    "ON_ERROR_STOP=1",
    "-c",
    "DROP SCHEMA public CASCADE; CREATE SCHEMA public;",
  ]);
  if (emptied.status !== 0) {
    console.error("Could not empty the drill database.");
    process.exit(1);
  }

  console.log("3/4 Restoring into the drill database");
  // A dump made by the owning role carries CREATE SCHEMA public, which
  // collides with step 2; drop that one entry, keep --exit-on-error for all
  // other statements so a partial restore cannot pass.
  const list = run("pg_restore", ["--list", dump], { capture: true });
  if (list.status !== 0) {
    console.error("pg_restore cannot read the dump.");
    process.exit(1);
  }
  const restoreList = path.join(tmp, "restore.list");
  writeFileSync(
    restoreList,
    list.stdout.split("\n").filter((line) => !line.includes(" SCHEMA - public ")).join("\n"),
  );
  const restored = run("pg_restore", [
    "--no-owner",
    "--no-privileges",
    "--exit-on-error",
    "--use-list",
    restoreList,
    "--dbname",
    drill,
    dump,
  ]);
  if (restored.status !== 0) {
    console.error("pg_restore failed; the backup does not restore cleanly.");
    process.exit(1);
  }

  console.log("4/4 Comparing row counts");
  const count = (url, sql) => {
    const result = run("psql", [url, "-Atc", sql], { capture: true });
    return result.status === 0 ? result.stdout.trim() : "missing";
  };
  let failed = false;
  for (const table of tables) {
    const sql = `SELECT count(*) FROM "${table.replace(/"/g, "")}"`;
    const sourceCount = count(source, sql);
    const drillCount = count(drill, sql);
    if (sourceCount === "missing" && drillCount === "missing") {
      console.log(`SKIP ${table} (not in this database)`);
    } else if (sourceCount === drillCount) {
      console.log(`PASS ${table} rows: ${sourceCount}`);
    } else {
      console.error(`FAIL ${table} rows: source ${sourceCount}, restored ${drillCount}`);
      failed = true;
    }
  }
  const migrationSql =
    'SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL';
  const sourceMigrations = count(source, migrationSql);
  const drillMigrations = count(drill, migrationSql);
  if (sourceMigrations === drillMigrations) {
    console.log(`PASS applied migrations: ${sourceMigrations}`);
  } else {
    console.error(`FAIL applied migrations: source ${sourceMigrations}, restored ${drillMigrations}`);
    failed = true;
  }
  if (failed) {
    console.error("Restore drill FAILED.");
    process.exit(1);
  }
  console.log("Restore drill passed. The backup restores and the counts match.");
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
