import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ipInCidr, normalizeIp, parseCidr, resolveClientIp } from "../src/modules/auth/client-ip";

const TRUSTED_LB = ["10.0.0.0/8"];

describe("normalizeIp", () => {
  it("accepts plain IPv4 and strips a port", () => {
    assert.equal(normalizeIp("203.0.113.9"), "203.0.113.9");
    assert.equal(normalizeIp("203.0.113.9:55123"), "203.0.113.9");
    assert.equal(normalizeIp("  203.0.113.9  "), "203.0.113.9");
  });

  it("handles IPv6 forms", () => {
    assert.equal(normalizeIp("[2001:db8::1]:443"), "2001:db8::1");
    assert.equal(normalizeIp("2001:DB8::1"), "2001:db8::1");
    assert.equal(normalizeIp("fe80::1%eth0"), "fe80::1");
    assert.equal(normalizeIp("::ffff:203.0.113.9"), "203.0.113.9");
  });

  it("rejects anything that is not an address", () => {
    for (const value of ["", null, undefined, "unknown", "example.com", "999.1.1.1", "1.2.3", "::gg"]) {
      assert.equal(normalizeIp(value), null, `${String(value)} should be rejected`);
    }
  });
});

describe("parseCidr / ipInCidr", () => {
  it("matches IPv4 ranges exactly at the prefix boundary", () => {
    const cidr = parseCidr("10.0.0.0/8");
    assert.ok(cidr);
    assert.equal(ipInCidr("10.0.0.1", cidr), true);
    assert.equal(ipInCidr("10.255.255.255", cidr), true);
    assert.equal(ipInCidr("11.0.0.1", cidr), false);
    assert.equal(ipInCidr("::ffff:10.1.2.3", cidr), true);
  });

  it("supports host routes, /0 and IPv6", () => {
    const host = parseCidr("203.0.113.9/32");
    assert.ok(host);
    assert.equal(ipInCidr("203.0.113.9", host), true);
    assert.equal(ipInCidr("203.0.113.10", host), false);

    const everything = parseCidr("0.0.0.0/0");
    assert.ok(everything);
    assert.equal(ipInCidr("8.8.8.8", everything), true);

    const v6 = parseCidr("2001:db8::/32");
    assert.ok(v6);
    assert.equal(ipInCidr("2001:db8::5", v6), true);
    assert.equal(ipInCidr("2001:db9::5", v6), false);
  });

  it("rejects malformed CIDRs", () => {
    for (const value of ["10.0.0.0/33", "10.0.0.0/-1", "10.0.0.0/x", "999.0.0.0/8", "not-a-cidr"]) {
      assert.equal(parseCidr(value), null, `${value} should be rejected`);
    }
  });
});

describe("resolveClientIp", () => {
  it("ignores X-Forwarded-For when no proxy is configured (default)", () => {
    assert.equal(
      resolveClientIp("198.51.100.7", "1.1.1.1", { trustedProxyCidrs: [], trustedProxyHops: 0 }),
      "198.51.100.7",
    );
    assert.equal(resolveClientIp("198.51.100.7", "1.1.1.1"), "198.51.100.7");
  });

  it("does not trust headers from a peer outside the trusted ranges", () => {
    assert.equal(
      resolveClientIp("198.51.100.7", "1.1.1.1", { trustedProxyCidrs: TRUSTED_LB, trustedProxyHops: 1 }),
      "198.51.100.7",
    );
  });

  it("reads the nearest forwarded hop when the peer is a trusted proxy", () => {
    assert.equal(
      resolveClientIp("10.0.0.5", "203.0.113.9", { trustedProxyCidrs: TRUSTED_LB, trustedProxyHops: 1 }),
      "203.0.113.9",
    );
    // A left-hand entry is attacker controlled and must not win at hops=1.
    assert.equal(
      resolveClientIp("10.0.0.5", "6.6.6.6, 203.0.113.9", { trustedProxyCidrs: TRUSTED_LB, trustedProxyHops: 1 }),
      "203.0.113.9",
    );
  });

  it("walks two trusted hops and rejects an untrusted intermediate hop", () => {
    assert.equal(
      resolveClientIp("10.0.0.5", "1.1.1.1, 203.0.113.9, 10.0.0.6", {
        trustedProxyCidrs: TRUSTED_LB,
        trustedProxyHops: 2,
      }),
      "203.0.113.9",
    );
    assert.equal(
      resolveClientIp("10.0.0.5", "1.1.1.1, 203.0.113.9, 198.51.100.3", {
        trustedProxyCidrs: TRUSTED_LB,
        trustedProxyHops: 2,
      }),
      "10.0.0.5",
    );
  });

  it("falls back to the socket peer for short or malformed chains", () => {
    assert.equal(
      resolveClientIp("10.0.0.5", "", { trustedProxyCidrs: TRUSTED_LB, trustedProxyHops: 1 }),
      "10.0.0.5",
    );
    assert.equal(
      resolveClientIp("10.0.0.5", "not-an-ip", { trustedProxyCidrs: TRUSTED_LB, trustedProxyHops: 1 }),
      "10.0.0.5",
    );
    assert.equal(
      resolveClientIp(null, "203.0.113.9", { trustedProxyCidrs: TRUSTED_LB, trustedProxyHops: 1 }),
      null,
    );
  });

  it("accepts repeated header values and IPv6 chains", () => {
    assert.equal(
      resolveClientIp("10.0.0.5", ["203.0.113.9"], { trustedProxyCidrs: TRUSTED_LB, trustedProxyHops: 1 }),
      "203.0.113.9",
    );
    assert.equal(
      resolveClientIp("10.0.0.5", "2001:db8::9", { trustedProxyCidrs: TRUSTED_LB, trustedProxyHops: 1 }),
      "2001:db8::9",
    );
  });
});
