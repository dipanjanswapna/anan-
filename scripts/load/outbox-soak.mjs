#!/usr/bin/env node
/**
 * Outbox soak / load check.
 *
 * Inserts a batch of synthetic PENDING events, drives the dispatcher through
 * the admin endpoint, and reports how long it takes to drain them. Run against
 * a migrated database and a running API:
 *
 *   DATABASE_URL=postgresql://... \\
 *   node scripts/load/outbox-soak.mjs --url http://127.0.0.1:4000/api/v1 --token <admin bearer> --count 1000
 *
 * The synthetic handler is not registered, so every event dead-letters after
 * the first attempt. That is deliberate: it exercises the claim, dispatch,
 * failure and dead-letter path without depending on a provider. A real soak
 * with a registered handler needs a temporary handler and is tracked separately.
 *
 * Exit codes: 0 drained within the timeout, 1 timeout or error.
 */
import { PrismaClient } from "@prisma/client";

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  return process.argv[index + 1] ?? fallback;
}

const apiUrl = arg("url", process.env.ANAN_API_URL ?? "http://127.0.0.1:4000/api/v1").replace(/\/$/, "");
const token = arg("token", process.env.ADMIN_TOKEN ?? "");
const count = Number(arg("count", "1000"));
const timeoutMs = Number(arg("timeout", "120000"));
const prefix = `soak-${Date.now()}`;

if (!token) {
  console.error("Pass --token <admin bearer token> (or set ADMIN_TOKEN).");
  process.exit(2);
}
if (!Number.isInteger(count) || count < 1) {
  console.error("--count must be a positive integer.");
  process.exit(2);
}

const prisma = new PrismaClient();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function insertEvents() {
  const batchSize = 100;
  for (let done = 0; done < count; done += batchSize) {
    const size = Math.min(batchSize, count - done);
    await prisma.outboxEvent.createMany({
      data: Array.from({ length: size }, (_, index) => ({
        eventType: "integration.soak",
        aggregateType: "Integration",
        aggregateId: `${prefix}-${done + index}`,
        dedupeKey: `${prefix}-${done + index}`,
        payload: { prefix, index: done + index },
        status: "PENDING",
        availableAt: new Date(),
      })),
    });
  }
}

async function runSweep() {
  const response = await fetch(`${apiUrl}/admin/outbox/run`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error(`run failed: HTTP ${response.status}`);
  return response.json();
}

async function readStats() {
  const response = await fetch(`${apiUrl}/admin/outbox/stats`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error(`stats failed: HTTP ${response.status}`);
  return response.json();
}

async function main() {
  const startedAt = Date.now();
  console.log(`Inserting ${count} synthetic outbox events (${prefix}).`);
  await insertEvents();

  let processed = 0;
  let deadLettered = 0;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await runSweep();
    const stats = await readStats();
    const queued = stats.counts?.PENDING ?? 0;
    const processing = stats.counts?.PROCESSING ?? 0;
    deadLettered = stats.counts?.DEAD_LETTER ?? deadLettered;
    if (queued === 0 && processing === 0) {
      processed = stats.counts?.PROCESSED ?? count;
      break;
    }
    await sleep(100);
  }

  const elapsedMs = Date.now() - startedAt;
  const finalStats = await readStats();
  console.log(JSON.stringify({
    prefix,
    inserted: count,
    elapsedMs,
    eventsPerSecond: Number((count / (elapsedMs / 1000)).toFixed(2)),
    finalCounts: finalStats.counts,
    deadLetterCount: finalStats.deadLetterCount,
  }, null, 2));

  await prisma.outboxEvent.deleteMany({ where: { dedupeKey: { startsWith: prefix } } });
  await prisma.$disconnect();

  const remaining = (finalStats.counts?.PENDING ?? 0) + (finalStats.counts?.PROCESSING ?? 0);
  if (remaining > 0) {
    console.error(`Soak did not drain: ${remaining} event(s) remain.`);
    process.exit(1);
  }
  console.log(`Soak passed in ${elapsedMs} ms.`);
}

main().catch(async (error) => {
  console.error(error instanceof Error ? error.stack : String(error));
  await prisma.outboxEvent.deleteMany({ where: { dedupeKey: { startsWith: prefix } } }).catch(() => undefined);
  await prisma.$disconnect().catch(() => undefined);
  process.exit(1);
});
