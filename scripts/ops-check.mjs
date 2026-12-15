#!/usr/bin/env node
/**
 * Production operations check (monitoring + backup freshness).
 *
 *   node scripts/ops-check.mjs
 *
 * It checks the three things a single host can check without a provider
 * account: the API readiness endpoint, the age of the newest database backup,
 * and free disk space on the backup volume. On any failure it POSTs a JSON
 * alert to WATCHDOG_ALERT_WEBHOOK (same format as scripts/watchdog.mjs) and
 * exits 1, so a cron/systemd timer can page an operator.
 *
 * Environment:
 *   ANAN_API_URL              default http://127.0.0.1:4000/api/v1
 *   OPS_HEALTH_PATH           default /health/ready
 *   BACKUP_DIR                default ./backups
 *   BACKUP_MAX_AGE_HOURS      default 7 (one missed 6-hour backup)
 *   OPS_DISK_PATH             default BACKUP_DIR, or /
 *   OPS_MIN_FREE_MB           default 1024
 *   WATCHDOG_ALERT_WEBHOOK    optional; alerts are logged to stderr when unset
 *   WATCHDOG_ALERT_COOLDOWN_MS  default 15 min (shared with the watchdog)
 */

import { readdirSync, statSync, statfsSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";

const config = () => ({
  apiUrl: process.env.ANAN_API_URL ?? "http://127.0.0.1:4000/api/v1",
  healthPath: process.env.OPS_HEALTH_PATH ?? "/health/ready",
  backupDir: process.env.BACKUP_DIR ?? "./backups",
  backupMaxAgeHours: Number(process.env.BACKUP_MAX_AGE_HOURS ?? 7),
  diskPath: process.env.OPS_DISK_PATH ?? process.env.BACKUP_DIR ?? "/",
  minFreeMb: Number(process.env.OPS_MIN_FREE_MB ?? 1024),
  webhook: process.env.WATCHDOG_ALERT_WEBHOOK ?? "",
  cooldownMs: Number(process.env.WATCHDOG_ALERT_COOLDOWN_MS ?? 15 * 60 * 1000),
});

export function newestBackupAgeHours(backupDir, now = Date.now()) {
  let entries;
  try {
    entries = readdirSync(backupDir);
  } catch {
    return Infinity;
  }
  const dumps = entries.filter((name) => /^anan-.*\.dump$/.test(name));
  if (dumps.length === 0) return Infinity;
  const newest = Math.max(...dumps.map((name) => statSync(path.join(backupDir, name)).mtimeMs));
  return (now - newest) / (60 * 60 * 1000);
}

export function diskFreeMb(diskPath) {
  const stats = statfsSync(diskPath);
  return (stats.bavail * stats.bsize) / (1024 * 1024);
}

export function checkApi(apiUrl, healthPath, fetchImpl = fetch, timeoutMs = 4000) {
  const url = `${apiUrl.replace(/\/$/, "")}${healthPath.startsWith("/") ? healthPath : `/${healthPath}`}`;
  return new Promise((resolve) => {
    const client = url.startsWith("https:") ? https : http;
    const req = client.get(url, (res) => {
      res.resume();
      resolve({ ok: res.statusCode === 200, detail: `HTTP ${res.statusCode}` });
    });
    req.on("error", (error) => resolve({ ok: false, detail: error.message }));
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      resolve({ ok: false, detail: "timeout" });
    });
  });
}

export function evaluate(results, thresholds) {
  const failures = [];
  if (!results.api.ok) failures.push(`API readiness failed: ${results.api.detail}`);
  if (!Number.isFinite(results.backupAgeHours)) {
    failures.push("No database backup file was found.");
  } else if (results.backupAgeHours > thresholds.backupMaxAgeHours) {
    failures.push(`Newest backup is ${results.backupAgeHours.toFixed(1)} h old (limit ${thresholds.backupMaxAgeHours} h).`);
  }
  if (results.diskFreeMb < thresholds.minFreeMb) {
    failures.push(`Only ${results.diskFreeMb.toFixed(0)} MB free on ${thresholds.diskPath} (limit ${thresholds.minFreeMb} MB).`);
  }
  return { ok: failures.length === 0, failures };
}

async function sendAlert(webhook, payload) {
  if (!webhook) {
    console.error(`[ops-check] ${payload.text} (set WATCHDOG_ALERT_WEBHOOK to send this elsewhere)`);
    return false;
  }
  return new Promise((resolve) => {
    let target;
    try {
      target = new URL(webhook);
    } catch {
      console.error("[ops-check] WATCHDOG_ALERT_WEBHOOK is not a valid URL.");
      resolve(false);
      return;
    }
    const client = target.protocol === "https:" ? https : http;
    const body = JSON.stringify(payload);
    const req = client.request(
      target,
      { method: "POST", headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body) } },
      (res) => {
        res.resume();
        resolve(res.statusCode >= 200 && res.statusCode < 300);
      },
    );
    req.on("error", () => resolve(false));
    req.setTimeout(5000, () => {
      req.destroy();
      resolve(false);
    });
    req.end(body);
  });
}

async function main() {
  const settings = config();
  const thresholds = {
    backupMaxAgeHours: settings.backupMaxAgeHours,
    minFreeMb: settings.minFreeMb,
    diskPath: settings.diskPath,
  };
  const results = {
    api: await checkApi(settings.apiUrl, settings.healthPath),
    backupAgeHours: newestBackupAgeHours(settings.backupDir),
    diskFreeMb: diskFreeMb(settings.diskPath),
  };
  const { ok, failures } = evaluate(results, thresholds);

  if (ok) {
    console.log(`ops-check passed: API ready, newest backup ${results.backupAgeHours.toFixed(1)} h old, ${results.diskFreeMb.toFixed(0)} MB free.`);
    return 0;
  }

  const text = failures.join(" ");
  console.error(`ops-check FAILED: ${text}`);
  await sendAlert(settings.webhook, { text: `[ANAN ops-check] ${text}`, level: "warning", at: new Date().toISOString() });
  return 1;
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  process.exit(await main());
}
