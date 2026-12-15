import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { diskFreeMb, evaluate, newestBackupAgeHours } from "./ops-check.mjs";

test("newestBackupAgeHours is Infinity when there is no backup", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ops-"));
  try {
    assert.equal(newestBackupAgeHours(dir), Infinity);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("newestBackupAgeHours uses the newest dump mtime", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ops-"));
  try {
    const oldFile = path.join(dir, "anan-old.dump");
    const newFile = path.join(dir, "anan-new.dump");
    writeFileSync(oldFile, "x");
    writeFileSync(newFile, "x");
    const now = Date.now();
    utimesSync(oldFile, new Date(now - 10 * 60 * 60 * 1000), new Date(now - 10 * 60 * 60 * 1000));
    utimesSync(newFile, new Date(now - 1 * 60 * 60 * 1000), new Date(now - 1 * 60 * 60 * 1000));
    const age = newestBackupAgeHours(dir, now);
    assert.ok(age > 0.9 && age < 1.1, `expected ~1h, got ${age}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("diskFreeMb returns a positive number for a real path", () => {
  assert.ok(diskFreeMb(tmpdir()) > 0);
});

test("evaluate passes when every check is healthy", () => {
  const result = evaluate(
    { api: { ok: true, detail: "HTTP 200" }, backupAgeHours: 2, diskFreeMb: 2048 },
    { backupMaxAgeHours: 7, minFreeMb: 1024, diskPath: "/backups" },
  );
  assert.equal(result.ok, true);
  assert.deepEqual(result.failures, []);
});

test("evaluate reports every failed check", () => {
  const result = evaluate(
    { api: { ok: false, detail: "HTTP 503" }, backupAgeHours: Infinity, diskFreeMb: 100 },
    { backupMaxAgeHours: 7, minFreeMb: 1024, diskPath: "/backups" },
  );
  assert.equal(result.ok, false);
  assert.equal(result.failures.length, 3);
});
