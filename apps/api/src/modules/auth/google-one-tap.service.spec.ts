import { UnauthorizedException, ForbiddenException, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { generateKeyPairSync, createSign, type KeyObject } from "node:crypto";
import { GoogleOneTapService } from "./google-one-tap.service";

const CLIENT_ID = "1234567890-test.apps.googleusercontent.com";
const KID = "test-key-1";

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const publicJwk = { ...publicKey.export({ format: "jwk" }), kid: KID, alg: "RS256", use: "sig" };

function signToken(payload: Record<string, unknown>, options: { kid?: string; key?: KeyObject } = {}): string {
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT", kid: options.kid ?? KID })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${body}`);
  signer.end();
  const signature = signer.sign(options.key ?? privateKey).toString("base64url");
  return `${header}.${body}.${signature}`;
}

function validPayload(overrides: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000);
  return {
    iss: "https://accounts.google.com",
    aud: CLIENT_ID,
    sub: "google-user-1",
    email: "Ayesha@Example.com",
    email_verified: true,
    name: "Ayesha Rahman",
    iat: now - 10,
    exp: now + 3600,
    ...overrides,
  };
}

function makePrisma() {
  return {
    user: {
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn().mockResolvedValue({}),
    },
    customerSession: { create: jest.fn().mockResolvedValue({}) },
    authIdentityLog: { create: jest.fn().mockResolvedValue({}) },
    creatorProfile: {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockRejectedValue(new Error("not needed in this test")),
    },
  };
}

function makeService(prisma: ReturnType<typeof makePrisma>, clientId: string | undefined = CLIENT_ID) {
  const config = { get: jest.fn((key: string) => (key === "GOOGLE_CLIENT_ID" ? clientId : undefined)) } as unknown as ConfigService;
  return new GoogleOneTapService(prisma as never, config);
}

describe("GoogleOneTapService", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    global.fetch = jest.fn(async () =>
      new Response(JSON.stringify({ keys: [publicJwk] }), {
        status: 200,
        headers: { "content-type": "application/json", "cache-control": "public, max-age=3600" },
      }),
    ) as unknown as typeof fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("creates a new customer account and issues a session for a valid token", async () => {
    const prisma = makePrisma();
    const created = {
      id: "user-new",
      name: "Ayesha Rahman",
      email: "ayesha@example.com",
      phone: null,
      role: "CUSTOMER",
      isSuperAdmin: false,
      emailVerifiedAt: new Date(),
      phoneVerifiedAt: null,
      isActive: true,
      sellerProfile: null,
    };
    prisma.user.findFirst.mockResolvedValue(null);
    prisma.user.create.mockResolvedValue(created);

    const result = await makeService(prisma).login(signToken(validPayload()), "203.0.113.5");

    expect(prisma.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          email: "ayesha@example.com",
          normalizedEmail: "ayesha@example.com",
          role: "CUSTOMER",
          emailVerifiedAt: expect.any(Date),
        }),
      }),
    );
    expect(prisma.customerSession.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ userId: "user-new", tokenHash: expect.any(String) }) }),
    );
    expect(result.authenticated).toBe(true);
    expect(result.sessionToken).toEqual(expect.any(String));
    expect(result.user.emailVerified).toBe(true);
    expect(result.message).toContain("signed in with Google");
  });

  it("links an existing account by email and marks the email verified", async () => {
    const prisma = makePrisma();
    const existing = {
      id: "user-existing",
      name: "Ayesha",
      email: "ayesha@example.com",
      phone: "+8801712345678",
      role: "CUSTOMER",
      isSuperAdmin: false,
      emailVerifiedAt: null,
      phoneVerifiedAt: new Date(),
      isActive: true,
      sellerProfile: null,
    };
    prisma.user.findFirst.mockResolvedValue(existing);

    const result = await makeService(prisma).login(signToken(validPayload()), "203.0.113.5");

    expect(prisma.user.create).not.toHaveBeenCalled();
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: "user-existing" },
      data: { emailVerifiedAt: expect.any(Date) },
    });
    expect(result.user.id).toBe("user-existing");
    expect(result.requiresPhoneVerification).toBe(false);
  });

  it("refuses an inactive existing account", async () => {
    const prisma = makePrisma();
    prisma.user.findFirst.mockResolvedValue({
      id: "user-blocked",
      name: "Blocked",
      email: "ayesha@example.com",
      phone: null,
      role: "CUSTOMER",
      isSuperAdmin: false,
      emailVerifiedAt: new Date(),
      phoneVerifiedAt: null,
      isActive: false,
      sellerProfile: null,
    });

    await expect(makeService(prisma).login(signToken(validPayload()))).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.customerSession.create).not.toHaveBeenCalled();
  });

  it("rejects a token for another Google client id", async () => {
    const prisma = makePrisma();
    await expect(
      makeService(prisma).login(signToken(validPayload({ aud: "other-client.apps.googleusercontent.com" }))),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(prisma.customerSession.create).not.toHaveBeenCalled();
  });

  it("rejects an expired token", async () => {
    const prisma = makePrisma();
    const past = Math.floor(Date.now() / 1000) - 7200;
    await expect(makeService(prisma).login(signToken(validPayload({ iat: past - 60, exp: past })))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it("rejects a token with a bad signature", async () => {
    const prisma = makePrisma();
    const { privateKey: otherKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    await expect(makeService(prisma).login(signToken(validPayload(), { key: otherKey }))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(prisma.customerSession.create).not.toHaveBeenCalled();
  });

  it("rejects an unverified Google email", async () => {
    const prisma = makePrisma();
    await expect(
      makeService(prisma).login(signToken(validPayload({ email_verified: false }))),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it.each(["ADMIN", "STAFF"])('refuses an existing %s account so admin MFA cannot be bypassed', async (role) => {
    const prisma = makePrisma();
    prisma.user.findFirst.mockResolvedValue({
      id: "user-privileged",
      name: "Privileged",
      email: "ayesha@example.com",
      phone: "+8801712345678",
      role,
      isSuperAdmin: false,
      emailVerifiedAt: new Date(),
      phoneVerifiedAt: new Date(),
      isActive: true,
      sellerProfile: null,
    });

    await expect(makeService(prisma).login(signToken(validPayload()))).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.customerSession.create).not.toHaveBeenCalled();
  });

  it("reuses the account when a concurrent first sign-in creates it first", async () => {
    const prisma = makePrisma();
    const existing = {
      id: "user-raced",
      name: "Ayesha Rahman",
      email: "ayesha@example.com",
      phone: null,
      role: "CUSTOMER",
      isSuperAdmin: false,
      emailVerifiedAt: new Date(),
      phoneVerifiedAt: null,
      isActive: true,
      sellerProfile: null,
    };
    prisma.user.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(existing);
    prisma.user.create.mockRejectedValue(Object.assign(new Error("Unique constraint"), { code: "P2002" }));

    const result = await makeService(prisma).login(signToken(validPayload()));

    expect(result.user.id).toBe("user-raced");
    expect(prisma.customerSession.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ userId: "user-raced" }) }),
    );
  });

  it("answers 503 when no Google client id is configured", async () => {
    const prisma = makePrisma();
    await expect(makeService(prisma, "").login(signToken(validPayload()))).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
