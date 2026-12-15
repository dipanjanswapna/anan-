#!/usr/bin/env node
/**
 * Outbox backlog and dead-letter check.
 *
 *   node scripts/outbox-health.mjs --url http://127.0.0.1:4000/api/v1 --token <admin bearer>
 *
 * Reads /admin/outbox/stats and fails when dead letters exist or the oldest
 * pending event is older than the configured age.
 */

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  return process.argv[index + 1] ?? fallback;
}

export function evaluateOutbox(stats, thresholds = {}) {
  const failures = [];
  const deadLetterThreshold = thresholds.deadLetterThreshold ?? 0;
  const maxPendingAgeSeconds = thresholds.maxPendingAgeSeconds ?? 900;
  const deadLetters = stats?.deadLetterCount ?? 0;
  if (deadLetters > deadLetterThreshold) {
    failures.push(`${deadLetters} dead-letter event(s) need attention.`);
  }
  const oldestAge = stats?.oldestPending?.ageSeconds;
  if (typeof oldestAge === "number" && oldestAge > maxPendingAgeSeconds) {
    failures.push(`Oldest pending event is ${oldestAge}s old (limit ${maxPendingAgeSeconds}s).`);
  }
  return { ok: failures.length === 0, failures };
}

async function main() {
  const apiUrl = arg("url", process.env.ANAN_API_URL ?? "http://127.0.0.1:4000/api/v1").replace(/\/$/, "");
  const token = arg("token", process.env.ADMIN_TOKEN ?? "");
  const thresholds = {
    deadLetterThreshold: Number(arg("dead-letter-threshold", process.env.OUTBOX_DEAD_LETTER_THRESHOLD ?? 0)),
    maxPendingAgeSeconds: Number(arg("max-pending-age", process.env.OUTBOX_MAX_PENDING_AGE_SECONDS ?? 900)),
  };
  if (!token) {
    console.error("Pass --token <admin bearer token> (or set ADMIN_TOKEN).");
    return 2;
  }
  const response = await fetch(`${apiUrl}/admin/outbox/stats`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    console.error(`stats request failed: HTTP ${response.status}`);
    return 1;
  }
  const stats = await response.json();
  const result = evaluateOutbox(stats, thresholds);
  console.log(JSON.stringify({ stats, result }, null, 2));
  if (!result.ok) {
    for (const failure of result.failures) console.error(failure);
    return 1;
  }
  console.log("Outbox health check passed.");
  return 0;
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  process.exit(await main());
}
