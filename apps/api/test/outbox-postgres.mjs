/**
 * Outbox behaviour against a real PostgreSQL database.
 *
 * Unit tests prove the policy (backoff, dead-letter budget, error text). This
 * script proves the SQL that the policy depends on:
 *   - a dedupe key enqueues one row, no matter how many retries race;
 *   - an enqueue inside a rolled-back transaction leaves neither the domain
 *     row nor the event behind (transactional outbox atomicity);
 *   - two dispatchers claim with FOR UPDATE SKIP LOCKED and never share a row;
 *   - an event in backoff (availableAt in the future) is invisible to claims;
 *   - an expired lease returns a crashed worker's event to PENDING;
 *   - a claim counts the attempt and an ack from a lost lease is refused;
 *   - a dead-lettered event can be replayed exactly once under concurrency;
 *   - the handler's dedupe-key upsert is idempotent under replay.
 *
 * Run against a migrated database:
 *   DATABASE_URL=postgresql://... node apps/api/test/outbox-postgres.mjs
 * Checks are numbered in the file: 1 dedupe, 2 concurrent claim, 3 lease
 * reclaim, 4 stale-owner ack, 5 dead letters, 6 rollback atomicity,
 * 7 backoff visibility, 8 replay race, 9 handler idempotency.
 * Exit codes: 0 all checks passed, 1 a check failed, 2 no database reachable.
 * The script removes every row it creates.
 */
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";

const prisma = new PrismaClient();
const prefix = `integration-${randomUUID().slice(0, 8)}`;
let pass = 0;
let fail = 0;

const check = (name, ok, detail = "") => {
  if (ok) {
    pass += 1;
    console.log(`PASS ${name}${detail ? ` — ${detail}` : ""}`);
  } else {
    fail += 1;
    console.log(`FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
};

function enqueue(dedupeKey, eventType = "integration.check") {
  return prisma.outboxEvent.upsert({
    where: { dedupeKey },
    create: { eventType, aggregateType: "Integration", aggregateId: dedupeKey, dedupeKey, payload: { prefix } },
    update: {},
  });
}

/** The same claim query the dispatcher runs, so this test breaks if it breaks. */
async function claim(workerId, limit) {
  return prisma.$queryRaw`
    WITH claimed AS (
      SELECT "id" FROM "OutboxEvent"
      WHERE "status" = 'PENDING'::"OutboxStatus"
        AND "availableAt" <= now()
        AND "dedupeKey" LIKE ${`${prefix}%`}
      ORDER BY "availableAt" ASC, "createdAt" ASC
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    UPDATE "OutboxEvent" AS event
    SET "status" = 'PROCESSING'::"OutboxStatus",
        "lockedAt" = now(),
        "lockedBy" = ${workerId},
        "attempts" = event."attempts" + 1,
        "updatedAt" = now()
    FROM claimed
    WHERE event."id" = claimed."id"
    RETURNING event."id", event."dedupeKey", event."attempts"`;
}

async function main() {
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch (error) {
    console.log(`BLOCKED no database: ${error instanceof Error ? error.message : "unknown error"}`);
    process.exit(2);
  }

  try {
    // 1. Dedupe: the same key enqueued four times (as four concurrent retries
    // would) must leave exactly one event.
    const key = `${prefix}:dedupe`;
    await Promise.all([enqueue(key), enqueue(key), enqueue(key), enqueue(key)]);
    const dupes = await prisma.outboxEvent.count({ where: { dedupeKey: key } });
    check("dedupe key enqueues one row", dupes === 1, `rows=${dupes}`);

    // 2. Two dispatchers claim 10 events at the same time. SKIP LOCKED means
    // nine and one, not ten and ten.
    await prisma.outboxEvent.deleteMany({ where: { dedupeKey: { startsWith: prefix } } });
    for (let i = 0; i < 10; i += 1) await enqueue(`${prefix}:c${i}`);
    const [first, second] = await Promise.all([claim("worker-a", 7), claim("worker-b", 7)]);
    const ids = [...first, ...second].map((row) => row.id);
    const unique = new Set(ids);
    check("no event is claimed twice", unique.size === ids.length, `claimed=${ids.length} unique=${unique.size}`);
    check("both workers together claim the batch", unique.size === 10, `unique=${unique.size}`);
    check("every claim counts an attempt", [...first, ...second].every((row) => Number(row.attempts) === 1));

    // 3. A claim whose worker died keeps the item PROCESSING until the lease
    // expires; the release query then hands it back.
    const old = new Date(Date.now() - 10 * 60 * 1000);
    await prisma.$executeRaw`
      UPDATE "OutboxEvent" SET "lockedAt" = ${old}
      WHERE "dedupeKey" LIKE ${`${prefix}%`} AND "status" = 'PROCESSING'::"OutboxStatus"`;
    const released = await prisma.$executeRaw`
      UPDATE "OutboxEvent"
      SET "status" = 'PENDING'::"OutboxStatus", "lockedAt" = NULL, "lockedBy" = NULL, "updatedAt" = now()
      WHERE "status" = 'PROCESSING'::"OutboxStatus" AND "lockedAt" IS NOT NULL
        AND "lockedAt" < now() - interval '120 seconds'
        AND "dedupeKey" LIKE ${`${prefix}%`}`;
    check("expired leases return to PENDING", Number(released) === 10, `released=${released}`);

    // 4. An acknowledgement from a worker that lost its lease must not win.
    const [stolen] = await claim("worker-c", 1);
    const ack = await prisma.outboxEvent.updateMany({
      where: { id: stolen.id, status: "PROCESSING", lockedBy: "worker-c" },
      data: { status: "PROCESSED", processedAt: new Date(), lockedAt: null, lockedBy: null },
    });
    const lateAck = await prisma.outboxEvent.updateMany({
      where: { id: stolen.id, status: "PROCESSING", lockedBy: "worker-b" },
      data: { status: "PROCESSED", processedAt: new Date(), lockedAt: null, lockedBy: null },
    });
    check("the lease owner can acknowledge", ack.count === 1);
    check("a stale owner cannot acknowledge", lateAck.count === 0);
    const final = await prisma.outboxEvent.findUnique({ where: { id: stolen.id } });
    check("the acknowledged event is PROCESSED", final.status === "PROCESSED", `status=${final.status}`);

    // 5. Dead letters stay put: a terminal row is never claimed again.
    await prisma.outboxEvent.deleteMany({ where: { dedupeKey: { startsWith: prefix }, id: { not: stolen.id } } });
    await prisma.outboxEvent.update({
      where: { id: stolen.id },
      data: { status: "DEAD_LETTER", attempts: 8, lastError: "integration test" },
    });
    const afterDeadLetter = await claim("worker-d", 5);
    check("a dead-lettered event is not claimed", afterDeadLetter.length === 0, `claimed=${afterDeadLetter.length}`);

    // 6. Atomicity: an enqueue inside a transaction that rolls back must
    // leave neither the domain row nor the outbox event behind. This is the
    // whole point of the transactional outbox.
    const rollbackKey = `${prefix}:rollback`;
    const domainId = `${prefix}-domain`;
    let rollbackThrew = false;
    try {
      await prisma.$transaction(async (tx) => {
        await tx.adminNotification.create({
          data: {
            type: "INTEGRATION_ROLLBACK",
            title: "rollback probe",
            message: "must not survive",
            targetType: "OUTBOX_EVENT",
            targetId: domainId,
            dedupeKey: rollbackKey,
          },
        });
        await tx.outboxEvent.upsert({
          where: { dedupeKey: rollbackKey },
          create: { eventType: "integration.check", aggregateType: "Integration", aggregateId: domainId, dedupeKey: rollbackKey, payload: { prefix } },
          update: {},
        });
        throw new Error("forced rollback");
      });
    } catch {
      rollbackThrew = true;
    }
    const [domainRows, eventRows] = await Promise.all([
      prisma.adminNotification.count({ where: { dedupeKey: rollbackKey } }),
      prisma.outboxEvent.count({ where: { dedupeKey: rollbackKey } }),
    ]);
    check("a rolled-back transaction leaves no domain row", rollbackThrew && domainRows === 0, `rows=${domainRows}`);
    check("a rolled-back transaction leaves no outbox event", eventRows === 0, `rows=${eventRows}`);

    // 7. Backoff: an event whose availableAt is in the future must be
    // invisible to the claim query until its time arrives.
    const backoffKey = `${prefix}:backoff`;
    await enqueue(backoffKey);
    await prisma.outboxEvent.update({
      where: { dedupeKey: backoffKey },
      data: { availableAt: new Date(Date.now() + 60_000) },
    });
    const duringBackoff = await claim("worker-e", 5);
    check("an event in backoff is not claimed early", duringBackoff.length === 0, `claimed=${duringBackoff.length}`);
    await prisma.outboxEvent.update({
      where: { dedupeKey: backoffKey },
      data: { availableAt: new Date(Date.now() - 1_000) },
    });
    const afterBackoff = await claim("worker-e", 5);
    check("the event becomes claimable when backoff expires", afterBackoff.length === 1 && afterBackoff[0].dedupeKey === backoffKey, `claimed=${afterBackoff.length}`);

    // 8. Replay: the operator replay update (DEAD_LETTER -> PENDING, attempts
    // reset) must win exactly once when two operators race.
    const [raced, racedToo] = await Promise.all([
      prisma.outboxEvent.updateMany({
        where: { id: stolen.id, status: "DEAD_LETTER" },
        data: { status: "PENDING", attempts: 0, availableAt: new Date(), lockedAt: null, lockedBy: null, processedAt: null, lastError: null },
      }),
      prisma.outboxEvent.updateMany({
        where: { id: stolen.id, status: "DEAD_LETTER" },
        data: { status: "PENDING", attempts: 0, availableAt: new Date(), lockedAt: null, lockedBy: null, processedAt: null, lastError: null },
      }),
    ]);
    const replayWins = raced.count + racedToo.count;
    check("exactly one racing replay wins", replayWins === 1, `wins=${replayWins}`);
    const replayedRow = await prisma.outboxEvent.findUnique({ where: { id: stolen.id } });
    check("the replayed event is PENDING with a fresh budget", replayedRow.status === "PENDING" && replayedRow.attempts === 0, `status=${replayedRow.status} attempts=${replayedRow.attempts}`);

    // 9. Handler idempotency under replay: the exact upsert the ORDER_PLACED /
    // PAYMENT_CONFIRMED handlers (and the dead-letter alert) run must leave
    // one notification no matter how many times the event is redelivered.
    // A raw concurrent upsert can throw P2002 (read-then-write race); the
    // handlers wrap it in upsertByDedupeKey, which retries once. The probe
    // below mirrors that production helper rather than the raw call.
    const alertKey = `${prefix}:alert`;
    const alertWrite = () => prisma.adminNotification.upsert({
      where: { dedupeKey: alertKey },
      create: {
        type: "OUTBOX_DEAD_LETTER",
        title: "Outbox event needs attention",
        message: "integration probe",
        targetType: "OUTBOX_EVENT",
        targetId: stolen.id,
        dedupeKey: alertKey,
      },
      update: {},
    });
    const upsertByDedupeKey = async (write) => {
      try {
        return await write();
      } catch (error) {
        if (error?.code !== "P2002") throw error;
      }
      try {
        return await write();
      } catch (error) {
        if (error?.code === "P2002") return null;
        throw error;
      }
    };
    await Promise.all([upsertByDedupeKey(alertWrite), upsertByDedupeKey(alertWrite), upsertByDedupeKey(alertWrite)]);
    const alerts = await prisma.adminNotification.count({ where: { dedupeKey: alertKey } });
    check("redelivered handler writes leave one notification", alerts === 1, `rows=${alerts}`);
    await prisma.adminNotification.deleteMany({ where: { dedupeKey: { startsWith: prefix } } });
  } finally {
    await prisma.adminNotification.deleteMany({ where: { dedupeKey: { startsWith: prefix } } }).catch(() => undefined);
    await prisma.outboxEvent.deleteMany({ where: { dedupeKey: { startsWith: prefix } } });
    await prisma.$disconnect();
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch(async (error) => {
  console.error(error);
  await prisma.adminNotification.deleteMany({ where: { dedupeKey: { startsWith: prefix } } }).catch(() => undefined);
  await prisma.outboxEvent.deleteMany({ where: { dedupeKey: { startsWith: prefix } } }).catch(() => undefined);
  await prisma.$disconnect().catch(() => undefined);
  process.exit(1);
});
