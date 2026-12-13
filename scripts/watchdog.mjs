#!/usr/bin/env node
/**
 * Lightweight watchdog for self-hosted deployments.
 *
 * It checks the API health endpoint every `WATCHDOG_CHECK_MS` (default 10 s).
 * When the API is not healthy it restarts it, and it alerts a human:
 *
 *   WATCHDOG_ALERT_WEBHOOK   URL that receives a JSON body { text, level, at }
 *                            (Slack, Discord or any webhook that accepts JSON)
 *   WATCHDOG_ALERT_COOLDOWN_MS  minimum gap between two alerts (default 15 min)
 *   WATCHDOG_MAX_RESTARTS_PER_HOUR  stop restarting after this many (default 5)
 *
 * A restart loop that never recovers is worse than a stopped process: it keeps
 * killing in-flight work. After the hourly budget the watchdog stops restarting
 * and alerts again, so an operator must look at it. It never stores secrets;
 * it only reads the same environment the API uses.
 */
import { spawn } from "node:child_process";
import http from "node:http";
import https from "node:https";
import { pathToFileURL } from "node:url";

/** Alert policy, separated from the timers so it can be tested. */
export function shouldAlert(state, now, cooldownMs) {
  return now - state.lastAlertAt >= cooldownMs;
}

export function canRestart(state, now, maxPerHour) {
  const recent = state.restarts.filter((time) => now - time < 60 * 60 * 1000);
  state.restarts = recent;
  return recent.length < maxPerHour;
}

export function alertPayload(level, text, now) {
  const label = level === "critical" ? "CRITICAL" : level === "warning" ? "WARNING" : "INFO";
  return { text: `[ANAN watchdog] ${label}: ${text}`, level, at: new Date(now).toISOString() };
}

const config = () => ({
  apiUrl: process.env.ANAN_API_URL ?? "http://127.0.0.1:4000/api/v1",
  healthPath: process.env.WATCHDOG_HEALTH_PATH ?? "/health",
  apiCwd: process.env.API_CWD ?? "apps/api",
  checkMs: Number(process.env.WATCHDOG_CHECK_MS ?? 10_000),
  cooldownMs: Number(process.env.WATCHDOG_ALERT_COOLDOWN_MS ?? 15 * 60 * 1000),
  maxRestarts: Number(process.env.WATCHDOG_MAX_RESTARTS_PER_HOUR ?? 5),
  webhook: process.env.WATCHDOG_ALERT_WEBHOOK ?? "",
});

function healthOk(url, timeoutMs = 4000) {
  return new Promise((resolve) => {
    const client = url.startsWith("https:") ? https : http;
    const req = client.get(url, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on("error", () => resolve(false));
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      resolve(false);
    });
  });
}

function sendAlert(webhook, payload) {
  if (!webhook) {
    console.error(`[watchdog] ${payload.text} (set WATCHDOG_ALERT_WEBHOOK to send this elsewhere)`);
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    let target;
    try {
      target = new URL(webhook);
    } catch {
      console.error("[watchdog] WATCHDOG_ALERT_WEBHOOK is not a valid URL; the alert was only logged.");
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

export async function runWatchdog() {
  const settings = config();
  const healthUrl = `${settings.apiUrl.replace(/\/$/, "")}${settings.healthPath}`;
  const state = { child: null, lastAlertAt: 0, restarts: [], stopped: false, downSince: null };

  async function alert(level, text, now = Date.now()) {
    if (!shouldAlert(state, now, settings.cooldownMs)) return;
    state.lastAlertAt = now;
    await sendAlert(settings.webhook, alertPayload(level, text, now));
  }

  function startApi() {
    state.child = spawn("node", ["--enable-source-maps", "dist/main"], {
      cwd: settings.apiCwd,
      env: process.env,
      stdio: "inherit",
      detached: false,
    });
    state.child.on("exit", (code, signal) => {
      console.log(`[watchdog] API exited (code ${code}, signal ${signal})`);
      state.child = null;
    });
  }

  async function tick() {
    if (state.stopped) return;
    const ok = await healthOk(healthUrl);
    const now = Date.now();
    if (ok) {
      if (state.downSince) {
        const seconds = Math.round((now - state.downSince) / 1000);
        console.log(`[watchdog] API healthy again after ${seconds}s`);
        await alert("info", `API is healthy again after ${seconds}s.`);
        state.downSince = null;
      }
      return;
    }
    if (!state.downSince) {
      state.downSince = now;
      console.log(`[watchdog] health check failed at ${healthUrl}`);
      await alert("warning", `Health check failed at ${healthUrl}.`);
    }
    if (state.child) return; // our child is starting or hung; do not spawn a second one
    if (!canRestart(state, now, settings.maxRestarts)) {
      state.stopped = true;
      console.error(`[watchdog] restart budget of ${settings.maxRestarts}/hour is used; stopping restarts`);
      state.lastAlertAt = 0;
      await alert("critical", `API stayed down and ${settings.maxRestarts} restarts were already used in the last hour. Automatic restarts stopped; check the API process and logs.`);
      return;
    }
    state.restarts.push(now);
    console.log("[watchdog] starting API");
    startApi();
    await alert("warning", `API was not healthy; a restart was started (${state.restarts.length} in the last hour).`);
  }

  console.log(`[watchdog] started; checking ${healthUrl} every ${settings.checkMs}ms`);
  if (!settings.webhook) {
    console.warn("[watchdog] WATCHDOG_ALERT_WEBHOOK is not set; alerts are logged to stderr only.");
  }
  const timer = setInterval(() => void tick(), settings.checkMs);
  timer.unref?.();
  await tick();
  return timer;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await runWatchdog();
}
