/**
 * Authentication regression tests against a real PostgreSQL server.
 *
 * Run with:
 *   DATABASE_URL=postgresql://... npx tsx --test test/auth-regression.integration.test.ts
 *
 * Each test creates its own users/challenges under random phone numbers and
 * removes them afterwards; nothing global is truncated.
 */
import assert from "node:assert/strict";
import { createHmac, createHash, randomBytes, randomInt } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { ConfigService } from "@nestjs/config";
import { PrismaClient } from "@prisma/client";
import type { PrismaService } from "../src/database/prisma.service";
import { DemoLoginService } from "../src/modules/auth/demo-login.service";
import { OtpService } from "../src/modules/auth/otp.service";
import { SessionService } from "../src/modules/auth/session.service";
import { StoreAuth } from "../src/modules/stores/store-auth.service";

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  throw new Error("DATABASE_URL must point at a disposable PostgreSQL database for this suite.");
}

const OTP_SECRET = "test-only-otp-hash-secret-at-least-32-chars";
const prisma = new PrismaClient({ datasources: { db: { url: DATABASE_URL } } });
const db = prisma as unknown as PrismaService;

// Nest's ConfigService reads process.env *before* the object handed to its
// constructor, so the environment is the only reliable way to pin values here.
const ENV_KEYS = ["NODE_ENV", "OTP_HASH_SECRET", "ANAN_DEMO_LOGIN", "DEMO_LOGIN_ENABLED"] as const;
const originalEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
process.env.OTP_HASH_SECRET = OTP_SECRET;
process.env.NODE_ENV = "test";
delete process.env.ANAN_DEMO_LOGIN;
delete process.env.DEMO_LOGIN_ENABLED;

const config = () => new ConfigService();

async function withEnv<T>(overrides: Record<string, string | undefined>, run: () => Promise<T>): Promise<T> {
  const previous = Object.fromEntries(Object.keys(overrides).map((key) => [key, process.env[key]]));
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return await run();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}
const sessions = new SessionService(db);
const stores = new StoreAuth(db);
const delivery = { send: async () => undefined } as never;

const createdPhones = new Set<string>();
function randomPhone(): string {
  const phone = `017${String(randomInt(10_000_000, 99_999_999))}`;
  createdPhones.add(phone);
  return phone;
}
function digest(challengeId: string, code: string): string {
  return createHmac("sha256", OTP_SECRET).update(`${challengeId}:${code}`).digest("hex");
}
function bearer(token: string): string {
  return `Bearer ${token}`;
}

async function issueSession(userId: string, options: { expiresAt?: Date } = {}) {
  const token = randomBytes(32).toString("base64url");
  await prisma.customerSession.create({
    data: {
      userId,
      tokenHash: createHash("sha256").update(token).digest("hex"),
      expiresAt: options.expiresAt ?? new Date(Date.now() + 60 * 60 * 1000),
    },
  });
  return token;
}

/** Seed a challenge whose code we know, exactly as OtpService.request would. */
async function seedChallenge(phone: string, purpose: "CUSTOMER_LOGIN" | "ADMIN_LOGIN", code = "123456") {
  const id = randomBytes(12).toString("hex");
  await prisma.otpChallenge.create({
    data: {
      id,
      phone,
      purpose,
      codeHash: digest(id, code),
      expiresAt: new Date(Date.now() + 5 * 60 * 1000),
    },
  });
  return code;
}

before(async () => {
  await prisma.$connect();
});

after(async () => {
  if (createdPhones.size) {
    const phones = [...createdPhones];
    // SellerProfile uses onDelete: Restrict, so it must go before the user row.
    await prisma.sellerProfile.deleteMany({ where: { user: { phone: { in: phones } } } });
    await prisma.user.deleteMany({ where: { phone: { in: phones } } });
    await prisma.otpChallenge.deleteMany({ where: { phone: { in: phones } } });
  }
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await prisma.$disconnect();
});

describe("customer OTP sign-in", () => {
  it("verifies a code, creates a customer and issues a working session", async () => {
    const otp = new OtpService(db, config(), delivery);
    const phone = randomPhone();
    const code = await seedChallenge(phone, "CUSTOMER_LOGIN");

    const result = await otp.verify(phone, "CUSTOMER_LOGIN", code);
    assert.equal(result.authenticated, true);
    assert.equal(result.user.role, "CUSTOMER");
    assert.ok(result.sessionToken.length >= 40);

    const stored = await prisma.customerSession.findFirst({
      where: { tokenHash: createHash("sha256").update(result.sessionToken).digest("hex") },
    });
    assert.ok(stored, "only the token hash is stored");
    assert.equal(stored?.revokedAt, null);

    const current = await sessions.current(bearer(result.sessionToken));
    assert.equal(current.authenticated, true);
    assert.equal(current.user.id, result.user.id);
  });

  it("rejects replay of an already used code", async () => {
    const otp = new OtpService(db, config(), delivery);
    const phone = randomPhone();
    const code = await seedChallenge(phone, "CUSTOMER_LOGIN");
    await otp.verify(phone, "CUSTOMER_LOGIN", code);
    await assert.rejects(otp.verify(phone, "CUSTOMER_LOGIN", code));
  });

  it("locks the challenge after the configured number of wrong attempts", async () => {
    const phone = randomPhone();
    const code = await seedChallenge(phone, "CUSTOMER_LOGIN");
    await withEnv({ AUTH_OTP_MAX_ATTEMPTS: "3" }, async () => {
      const otp = new OtpService(db, config(), delivery);
      for (let attempt = 0; attempt < 3; attempt += 1) {
        await assert.rejects(otp.verify(phone, "CUSTOMER_LOGIN", "000000"));
      }
      await assert.rejects(otp.verify(phone, "CUSTOMER_LOGIN", code), "the correct code must no longer work");
    });
    const challenge = await prisma.otpChallenge.findFirst({ where: { phone } });
    assert.ok(challenge?.consumedAt, "the challenge is consumed once attempts are exhausted");
  });

  it("refuses to sign a non-customer phone into a customer session", async () => {
    const otp = new OtpService(db, config(), delivery);
    const phone = randomPhone();
    await prisma.user.create({ data: { phone, role: "ADMIN", isActive: true } });
    const code = await seedChallenge(phone, "CUSTOMER_LOGIN");
    await assert.rejects(otp.verify(phone, "CUSTOMER_LOGIN", code), /non-customer/);
    assert.equal(await prisma.customerSession.count({ where: { user: { phone } } }), 0);
  });
});

describe("session lifecycle", () => {
  it("revokes on logout and rejects the token afterwards", async () => {
    const user = await prisma.user.create({ data: { phone: randomPhone(), role: "CUSTOMER" } });
    const token = await issueSession(user.id);
    assert.equal((await sessions.current(bearer(token))).authenticated, true);

    const logout = await sessions.revoke(bearer(token));
    assert.equal(logout.revoked, true);
    await assert.rejects(sessions.current(bearer(token)));

    const stored = await prisma.customerSession.findFirst({ where: { userId: user.id } });
    assert.ok(stored?.revokedAt);
  });

  it("rejects expired sessions and malformed tokens", async () => {
    const user = await prisma.user.create({ data: { phone: randomPhone(), role: "CUSTOMER" } });
    const expired = await issueSession(user.id, { expiresAt: new Date(Date.now() - 1000) });
    await assert.rejects(sessions.current(bearer(expired)));
    await assert.rejects(sessions.current(undefined));
    await assert.rejects(sessions.current("Bearer short"));
    // A raw token without the scheme is not accepted either.
    await assert.rejects(sessions.current(expired));
  });

  it("requires an approved seller profile for seller sessions", async () => {
    const user = await prisma.user.create({
      data: {
        phone: randomPhone(),
        role: "SELLER",
        sellerProfile: { create: { storeName: "Pending Store", storeSlug: `pending-${randomInt(1e9)}`, status: "PENDING" } },
      },
    });
    const token = await issueSession(user.id);
    await assert.rejects(sessions.current(bearer(token)), /expired|sign in/i);

    await prisma.sellerProfile.update({ where: { userId: user.id }, data: { status: "APPROVED" } });
    const current = await sessions.current(bearer(token));
    assert.equal(current.user.role, "SELLER");
  });
});

describe("seller and admin authorization", () => {
  it("scopes seller context to the session owner", async () => {
    const first = await prisma.user.create({
      data: {
        phone: randomPhone(),
        role: "SELLER",
        sellerProfile: { create: { storeName: "First", storeSlug: `first-${randomInt(1e9)}`, status: "APPROVED" } },
      },
      include: { sellerProfile: true },
    });
    const second = await prisma.user.create({
      data: {
        phone: randomPhone(),
        role: "SELLER",
        sellerProfile: { create: { storeName: "Second", storeSlug: `second-${randomInt(1e9)}`, status: "APPROVED" } },
      },
      include: { sellerProfile: true },
    });
    const token = await issueSession(first.id);
    const context = await stores.seller(bearer(token));
    assert.equal(context.id, first.sellerProfile?.id);
    assert.notEqual(context.id, second.sellerProfile?.id);
    assert.equal(context.userId, first.id);
  });

  it("requires ADMIN or an explicit permission for admin context", async () => {
    const admin = await prisma.user.create({ data: { phone: randomPhone(), role: "ADMIN" } });
    const staff = await prisma.user.create({ data: { phone: randomPhone(), role: "STAFF" } });
    const customer = await prisma.user.create({ data: { phone: randomPhone(), role: "CUSTOMER" } });

    const adminToken = await issueSession(admin.id);
    assert.equal((await stores.admin(bearer(adminToken))).userId, admin.id);

    const staffToken = await issueSession(staff.id);
    await assert.rejects(stores.admin(bearer(staffToken)), /permission/i);

    await prisma.adminPermission.create({ data: { userId: staff.id, permission: "STORE_MANAGE" } });
    assert.equal((await stores.admin(bearer(staffToken))).userId, staff.id);

    const customerToken = await issueSession(customer.id);
    await assert.rejects(stores.admin(bearer(customerToken)));
  });
});

describe("demo sign-in isolation", () => {
  const demoPhones = ["01700000000", "01700000001", "01700000002"];
  before(async () => {
    // The demo accounts may be left over from a previous run; start from a known
    // state so the assertions are about behaviour, not residue.
    await prisma.user.deleteMany({ where: { phone: { in: demoPhones } } });
  });
  after(async () => {
    await prisma.customerSession.deleteMany({ where: { user: { phone: { in: demoPhones } } } });
    await prisma.user.deleteMany({ where: { phone: { in: demoPhones } } });
  });

  it("is refused in production unless explicitly enabled", async () => {
    await withEnv({ NODE_ENV: "production", ANAN_DEMO_LOGIN: undefined, DEMO_LOGIN_ENABLED: undefined }, async () => {
      const disabled = new DemoLoginService(db, config());
      await assert.rejects(disabled.signIn("CUSTOMER"), /Not found/);
      assert.equal(await prisma.user.count({ where: { phone: demoPhones[0] } }), 0);
    });

    await withEnv({ NODE_ENV: "production", ANAN_DEMO_LOGIN: "true", DEMO_LOGIN_ENABLED: undefined }, async () => {
      const result = await new DemoLoginService(db, config()).signIn("CUSTOMER");
      assert.equal(result.user.role, "CUSTOMER");
    });

    // The legacy API-only switch still works on its own…
    await withEnv({ NODE_ENV: "production", ANAN_DEMO_LOGIN: undefined, DEMO_LOGIN_ENABLED: "true" }, async () => {
      assert.equal((await new DemoLoginService(db, config()).signIn("CUSTOMER")).authenticated, true);
    });

    // …but an explicit false anywhere fails safe, even next to an explicit true.
    await withEnv({ NODE_ENV: "production", ANAN_DEMO_LOGIN: "true", DEMO_LOGIN_ENABLED: "false" }, async () => {
      await assert.rejects(new DemoLoginService(db, config()).signIn("CUSTOMER"), /Not found/);
    });
  });

  it("never relabels an existing real account that owns a demo phone", async () => {
    await prisma.user.create({ data: { phone: demoPhones[1], role: "CUSTOMER", name: "Real Shopper" } });
    await withEnv({ NODE_ENV: "development", ANAN_DEMO_LOGIN: "true" }, async () => {
      await assert.rejects(new DemoLoginService(db, config()).signIn("ADMIN"), /Not found/);
    });
    const unchanged = await prisma.user.findUnique({ where: { phone: demoPhones[1] } });
    assert.equal(unchanged?.role, "CUSTOMER", "a demo request must never promote a real account");
    assert.equal(unchanged?.name, "Real Shopper");
  });
});
