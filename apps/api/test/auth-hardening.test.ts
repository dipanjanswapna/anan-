import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Logger } from "@nestjs/common";
import { auditAuth, maskPhone } from "../src/modules/auth/auth-audit";
import { demoAccountDecision } from "../src/modules/auth/demo-account-guard";
import { demoLoginEnabled } from "../../web/src/lib/demo";

describe("demo account guard", () => {
  it("creates a missing account and reuses a matching one", () => {
    assert.equal(demoAccountDecision(null, "CUSTOMER"), "create");
    assert.equal(demoAccountDecision(undefined, "CUSTOMER"), "create");
    assert.equal(demoAccountDecision({ role: "CUSTOMER" }, "CUSTOMER"), "reuse");
    assert.equal(demoAccountDecision({ role: "ADMIN" }, "ADMIN"), "reuse");
  });

  it("refuses to relabel an existing account with another role", () => {
    // The demo ADMIN phone must never promote a real customer to ADMIN.
    assert.equal(demoAccountDecision({ role: "CUSTOMER" }, "ADMIN"), "reject");
    assert.equal(demoAccountDecision({ role: "STAFF" }, "ADMIN"), "reject");
    assert.equal(demoAccountDecision({ role: "SELLER" }, "CUSTOMER"), "reject");
    assert.equal(demoAccountDecision({ role: "ADMIN" }, "CUSTOMER"), "reject");
  });
});

describe("auth audit logging", () => {
  it("masks phone numbers", () => {
    assert.equal(maskPhone("01700000002"), "***0002");
    assert.equal(maskPhone("+880 170 000 0002"), "***0002");
    assert.equal(maskPhone("12"), "***");
    assert.equal(maskPhone(null), "unknown");
    assert.equal(maskPhone(undefined), "unknown");
  });

  it("never logs tokens, codes, hashes or passwords", () => {
    const original = Logger.prototype.log;
    const lines: string[] = [];
    Logger.prototype.log = ((message: unknown) => {
      lines.push(String(message));
    }) as typeof Logger.prototype.log;
    try {
      auditAuth(new Logger("test"), "otp.verify", "failure", {
        phone: "01700000001",
        reason: "incorrect-code",
        code: "123456",
        sessionToken: "super-secret-token",
        tokenHash: "abc123",
        password: "hunter2",
        authorization: "Bearer abc",
      });
    } finally {
      Logger.prototype.log = original;
    }

    assert.equal(lines.length, 1);
    const record = JSON.parse(lines[0]) as Record<string, unknown>;
    assert.equal(record.audit, "auth");
    assert.equal(record.event, "otp.verify");
    assert.equal(record.outcome, "failure");
    assert.equal(record.reason, "incorrect-code");
    assert.equal(record.phoneMasked, "***0001");
    const serialized = JSON.stringify(record);
    for (const secret of ["123456", "super-secret-token", "abc123", "hunter2", "Bearer abc", "01700000001"]) {
      assert.ok(!serialized.includes(secret), `audit line leaked ${secret}`);
    }
    for (const key of ["code", "sessionToken", "tokenHash", "password", "authorization", "phone"]) {
      assert.equal(record[key], undefined, `audit line kept ${key}`);
    }
  });
});

describe("shared demo login flag", () => {
  it("is disabled in production unless explicitly enabled", () => {
    const originalDemo = process.env.ANAN_DEMO_LOGIN;
    const originalEnv = process.env.NODE_ENV;
    try {
      delete process.env.ANAN_DEMO_LOGIN;
      process.env.NODE_ENV = "production";
      assert.equal(demoLoginEnabled(), false);

      process.env.ANAN_DEMO_LOGIN = "false";
      assert.equal(demoLoginEnabled(), false);

      process.env.ANAN_DEMO_LOGIN = "true";
      assert.equal(demoLoginEnabled(), true);

      delete process.env.ANAN_DEMO_LOGIN;
      process.env.NODE_ENV = "development";
      assert.equal(demoLoginEnabled(), true);
    } finally {
      if (originalDemo === undefined) delete process.env.ANAN_DEMO_LOGIN;
      else process.env.ANAN_DEMO_LOGIN = originalDemo;
      if (originalEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = originalEnv;
    }
  });
});
