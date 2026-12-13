#!/usr/bin/env node
/**
 * Lightweight watchdog for self-hosted deployments.
 *
 * It checks the API health endpoint every 10 seconds. If the API is down, it
 * restarts it. It never stores secrets: it only reads the same .env the API
 * uses. Run it with `node scripts/watchdog.mjs` under a process manager or
 * `nohup`.
 */
import { spawn } from "node:child_process";
import http from "node:http";

const API_URL = process.env.ANAN_API_URL ?? "http://127.0.0.1:4000/api/v1";
const HEALTH_URL = `${API_URL.replace(/\/$/, "")}/health`;
const API_CWD = process.env.API_CWD ?? "apps/api";
const CHECK_MS = Number(process.env.WATCHDOG_CHECK_MS ?? 10_000);
const RESTART_COOLDOWN_MS = Number(process.env.WATCHDOG_RESTART_COOLDOWN_MS ?? 5_000);

let child = null;
let lastRestart = 0;

function healthOk() {
  return new Promise((resolve) => {
    const req = http.get(HEALTH_URL, (res) => {
      resolve(res.statusCode === 200);
      res.resume();
    });
    req.on("error", () => resolve(false));
    req.setTimeout(4_000, () => {
      req.destroy();
      resolve(false);
    });
  });
}

function startApi() {
  if (Date.now() - lastRestart < RESTART_COOLDOWN_MS) return;
  lastRestart = Date.now();
  console.log("[watchdog] starting API");
  child = spawn("node", ["--enable-source-maps", "dist/main"], {
    cwd: API_CWD,
    env: process.env,
    stdio: "inherit",
    detached: false,
  });
  child.on("exit", (code) => {
    console.log(`[watchdog] API exited with code ${code}`);
    child = null;
  });
}

async function tick() {
  const ok = await healthOk();
  if (ok) return;
  if (!child) startApi();
}

console.log("[watchdog] started");
setInterval(() => void tick(), CHECK_MS);
void tick();