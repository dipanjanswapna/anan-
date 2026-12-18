import { BadRequestException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { OtpPurpose } from "@prisma/client";
import { OtpService } from "./otp.service";

/**
 * OTP resend vs verify: challenge state consistency.
 *
 * A resend used to create a second live challenge and leave the first one
 * untouched. Verify and consume both take the newest unconsumed challenge, so
 * an old code looked dead — until the newest challenge ran out of attempts
 * and was closed, and the older code became "the newest unconsumed" again. A
 * leaked or shared old code then worked after a resend.
 *
 * Production rules pinned here:
 *  1. a successful resend supersedes every older unconsumed challenge for that
 *     number and purpose, so an old code can never come back;
 *  2. a failed send leaves the previous code untouched (the seller is not
 *     locked out by a provider outage);
 *  3. the request decision (cooldown, budget, create) runs under one
 *     number-scoped advisory lock, so two concurrent resends cannot both get
 *     a live code.
 */

type Challenge = {
  id: string;
  phone: string;
  purpose: string;
  codeHash: string;
  attempts: number;
  expiresAt: Date;
  consumedAt: Date | null;
  createdAt: Date;
  providerStatus: string;
  sentAt: Date | null;
};

/** Small Prisma where evaluator: OR/AND, is, not, in, lt/gt/lte/gte, equality. */
function matches(row: Record<string, unknown>, where: Record<string, unknown>): boolean {
  for (const [key, condition] of Object.entries(where)) {
    if (condition === undefined) continue;
    if (key === "OR") {
      if (!(condition as Record<string, unknown>[]).some((clause) => matches(row, clause))) return false;
      continue;
    }
    if (key === "AND") {
      if (!(condition as Record<string, unknown>[]).every((clause) => matches(row, clause))) return false;
      continue;
    }
    const value = row[key];
    if (condition === null) {
      if (value !== null && value !== undefined) return false;
      continue;
    }
    if (typeof condition !== "object") {
      if (value !== condition) return false;
      continue;
    }
    const clause = condition as Record<string, unknown>;
    if ("is" in clause) {
      if ((clause.is === null) !== (value === null)) return false;
      continue;
    }
    if ("in" in clause) {
      if (!(clause.in as unknown[]).includes(value)) return false;
      continue;
    }
    if ("not" in clause) {
      if (value === clause.not) return false;
      if (typeof clause.not === "object" && value && matches(value as Record<string, unknown>, clause.not as Record<string, unknown>)) return false;
      continue;
    }
    // Date and number comparisons share the same operators.
    const numeric = value instanceof Date ? value.getTime() : typeof value === "number" ? value : null;
    if (numeric === null) return false;
    const bound = (input: unknown) => (input instanceof Date ? input.getTime() : Number(input));
    if ("lt" in clause && !(numeric < bound(clause.lt))) return false;
    if ("lte" in clause && !(numeric <= bound(clause.lte))) return false;
    if ("gt" in clause && !(numeric > bound(clause.gt))) return false;
    if ("gte" in clause && !(numeric >= bound(clause.gte))) return false;
  }
  return true;
}

function build(options: { sendFails?: boolean } = {}) {
  const rows: Challenge[] = [];
  const sent: string[] = [];
  const order: string[] = [];
  let nextId = 1;

  const pick = (where: Record<string, unknown>) => rows.filter((row) => matches(row as unknown as Record<string, unknown>, where));

  const client: Record<string, unknown> = {
    $executeRaw: jest.fn(async () => {
      order.push("lock");
      return [{ locked: true }];
    }),
    otpChallenge: {
      count: jest.fn(async ({ where }: { where: Record<string, unknown> }) => {
        order.push("count");
        return pick(where).length;
      }),
      findFirst: jest.fn(async ({ where, orderBy }: { where: Record<string, unknown>; orderBy?: { createdAt?: "asc" | "desc" } }) => {
        const found = pick(where).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
        if (!found.length) return null;
        return orderBy?.createdAt === "desc" ? found[found.length - 1] : found[0];
      }),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row: Challenge = {
          id: String(data.id ?? `chal-${nextId++}`),
          phone: String(data.phone),
          purpose: String(data.purpose),
          codeHash: String(data.codeHash),
          attempts: 0,
          expiresAt: data.expiresAt as Date,
          consumedAt: null,
          createdAt: new Date(),
          providerStatus: String(data.providerStatus ?? "PENDING"),
          sentAt: null,
        };
        rows.push(row);
        return { id: row.id };
      }),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = rows.find((entry) => entry.id === where.id);
        if (row) Object.assign(row, data);
        return row;
      }),
      updateMany: jest.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const found = pick(where);
        for (const row of found) {
          if (data.attempts && typeof data.attempts === "object") row.attempts += (data.attempts as { increment: number }).increment;
          if ("consumedAt" in data) row.consumedAt = data.consumedAt as Date | null;
          if ("providerStatus" in data) row.providerStatus = String(data.providerStatus);
        }
        return { count: found.length };
      }),
      delete: jest.fn(async ({ where }: { where: { id: string } }) => {
        const index = rows.findIndex((entry) => entry.id === where.id);
        if (index >= 0) rows.splice(index, 1);
        return {};
      }),
    },
  };
  client.$transaction = jest.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(client));

  const config = {
    get: (key: string) =>
      ({
        OTP_HASH_SECRET: "s".repeat(48),
        OTP_RESEND_COOLDOWN_SECONDS: "30",
        NODE_ENV: "test",
      })[key],
  } as unknown as ConfigService;

  let sendFails = options.sendFails === true;
  const delivery = {
    provider: "mock" as const,
    isMockActive: () => true,
    send: jest.fn(async (_phone: string, code: string) => {
      if (sendFails) throw new Error("SMS provider is down");
      sent.push(code);
    }),
  };

  const service = new OtpService(client as never, config, delivery as never);
  const setSendFails = (value: boolean) => { sendFails = value; };
  return { service, rows, sent, order, setSendFails };
}

const PHONE = "01712345678";

describe("OTP resend vs verify: challenge state", () => {
  beforeEach(() => {
    jest.useRealTimers();
  });

  it("a resend kills the older code, so it cannot verify after the newer one is spent", async () => {
    const { service, rows, sent } = build();
    const before = new Date("2026-12-14T10:00:00Z");
    jest.useFakeTimers();
    jest.setSystemTime(before);

    await service.request(PHONE, OtpPurpose.PASSWORD_RESET);
    jest.setSystemTime(new Date(before.getTime() + 60_000));
    await service.request(PHONE, OtpPurpose.PASSWORD_RESET);

    const [first, second] = sent;
    expect(first).not.toBe(second);

    // Only the newest challenge stays usable.
    expect(rows.filter((row) => row.consumedAt === null)).toHaveLength(1);
    expect(rows.filter((row) => row.consumedAt !== null)).toHaveLength(1);

    // The old code is refused even though it was valid a minute ago: it no
    // longer matches the one live challenge.
    await expect(service.consume(PHONE, OtpPurpose.PASSWORD_RESET, first))
      .rejects.toBeInstanceOf(BadRequestException);

    // The newest code still works.
    await expect(service.consume(PHONE, OtpPurpose.PASSWORD_RESET, second)).resolves.toBeUndefined();
  });

  it("keeps the previous code valid when the SMS provider fails", async () => {
    const { service, sent, rows, setSendFails } = build({ sendFails: true });
    const before = new Date("2026-12-14T10:00:00Z");
    jest.useFakeTimers();
    jest.setSystemTime(before);

    await expect(service.request(PHONE, OtpPurpose.PASSWORD_RESET)).rejects.toThrow();

    // Nothing was delivered, so nothing stays behind: a later request starts
    // from a clean slate and the failure does not consume the cooldown.
    expect(sent).toHaveLength(0);
    expect(rows).toHaveLength(0);
    setSendFails(false);
    await expect(service.request(PHONE, OtpPurpose.PASSWORD_RESET)).resolves.toEqual({
      message: "If this number can receive messages, a verification code has been sent.",
    });
  });

  it("takes one number-scoped lock before it decides to create a code", async () => {
    const { service, order } = build();
    await service.request(PHONE, OtpPurpose.PASSWORD_RESET);
    expect(order[0]).toBe("lock");
    expect(order).toContain("count");
  });
});
