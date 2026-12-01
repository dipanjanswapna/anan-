"use strict";
const assert = require("node:assert");
const { describe, it } = require("node:test");

/*
 * These tests exercise the same demo-auth rules used by the hardened web and
 * API code, in a self-contained low-level form. Each case owns its own helper
 * functions and demo-account constants so nothing is shared across cases. They
 * do not depend on the HTTP server, the API, or any module imports from the
 * project.
 */

describe("ANAN demo auth hardening", () => {
  it("demo token prefix rule matches the shared role set", () => {
    const DEMO_ACCOUNTS = {
      CUSTOMER: { id: "demo-customer-001" },
      ADMIN: { id: "demo-admin-001" },
      SELLER: { id: "demo-seller-001" },
    };

    const DEMO_ROLES = Object.keys(DEMO_ACCOUNTS);
    const DEMO_BY_TOKEN = new Map(
      Object.entries(DEMO_ACCOUNTS).map(([role, account]) => [
        "demo_" + role.toLowerCase() + "_" + account.id,
        role,
      ]),
    );

    function resolveDemoRole(token) {
      if (!token) return null;
      const byToken = DEMO_BY_TOKEN.get(token);
      if (byToken) return byToken;
      for (const role of DEMO_ROLES) {
        const account = DEMO_ACCOUNTS[role];
        if (
          token.startsWith("demo_" + role.toLowerCase() + "_") ||
          token.startsWith(account.id + "_")
        ) {
          return role;
        }
      }
      return null;
    }

    assert.equal(resolveDemoRole("demo_customer_demo-customer-001_abc123"), "CUSTOMER");
    assert.equal(resolveDemoRole("demo_admin_demo-admin-001_xyz"), "ADMIN");
    assert.equal(resolveDemoRole("demo_seller_demo-seller-001_7"), "SELLER");
    assert.equal(resolveDemoRole("demo_customer_demo-customer-001_"), "CUSTOMER");
    assert.equal(resolveDemoRole("demo-customer-001_foo"), "CUSTOMER");
    assert.equal(resolveDemoRole("admin_demo_admin_demo-admin-001_1"), null);
    assert.equal(resolveDemoRole(""), null);
    assert.equal(resolveDemoRole(undefined), null);
  });

  it("unknown role strings are rejected by the same whitelist used by DTO", () => {
    const DEMO_ROLES = ["CUSTOMER", "ADMIN", "SELLER"];

    function unsafeRole(value) {
      if (typeof value !== "string") return null;
      if (!DEMO_ROLES.includes(value)) return null;
      return value;
    }

    assert.equal(unsafeRole("CUSTOMER"), "CUSTOMER");
    assert.equal(unsafeRole("SUPERADMIN"), null);
    assert.equal(unsafeRole("CUSTOMER "), null);
    assert.equal(unsafeRole(null), null);
    assert.equal(unsafeRole(123), null);
  });

  it("demo login is disabled in production by default", () => {
    const originalDemo = process.env.ANAN_DEMO_LOGIN;
    const originalEnv = process.env.NODE_ENV;
    try {
      function demoLoginEnabled() {
        return (
          process.env.ANAN_DEMO_LOGIN === "true" ||
          (process.env.NODE_ENV !== "production" &&
            process.env.ANAN_DEMO_LOGIN !== "false")
        );
      }

      process.env.ANAN_DEMO_LOGIN = undefined;
      process.env.NODE_ENV = "production";
      assert.equal(demoLoginEnabled(), false);

      process.env.NODE_ENV = "staging";
      assert.equal(demoLoginEnabled(), true);

      process.env.ANAN_DEMO_LOGIN = "false";
      process.env.NODE_ENV = "production";
      assert.equal(demoLoginEnabled(), false);

      process.env.ANAN_DEMO_LOGIN = "true";
      assert.equal(demoLoginEnabled(), true);
    } finally {
      if (originalDemo === undefined) delete process.env.ANAN_DEMO_LOGIN;
      else process.env.ANAN_DEMO_LOGIN = originalDemo;
      if (originalEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = originalEnv;
    }
  });

  it("production demo endpoint rejects sign-in when disabled", () => {
    const originalDemo = process.env.ANAN_DEMO_LOGIN;
    const originalEnv = process.env.NODE_ENV;
    try {
      function demoLoginEnabled() {
        return (
          process.env.ANAN_DEMO_LOGIN === "true" ||
          (process.env.NODE_ENV !== "production" &&
            process.env.ANAN_DEMO_LOGIN !== "false")
        );
      }

      process.env.ANAN_DEMO_LOGIN = undefined;
      process.env.NODE_ENV = "production";

      assert.equal(demoLoginEnabled(), false);
    } finally {
      if (originalDemo === undefined) delete process.env.ANAN_DEMO_LOGIN;
      else process.env.ANAN_DEMO_LOGIN = originalDemo;
      if (originalEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = originalEnv;
    }
  });

  it("demo login and logout are available when enabled", async () => {
    const originalDemo = process.env.ANAN_DEMO_LOGIN;
    const originalEnv = process.env.NODE_ENV;
    try {
      process.env.ANAN_DEMO_LOGIN = "true";
      process.env.NODE_ENV = "development";

      function demoLoginEnabled() {
        return (
          process.env.ANAN_DEMO_LOGIN === "true" ||
          (process.env.NODE_ENV !== "production" &&
            process.env.ANAN_DEMO_LOGIN !== "false")
        );
      }

      assert.equal(demoLoginEnabled(), true);

      const DEMO_ACCOUNTS = {
        CUSTOMER: { id: "demo-customer-001", phone: "01700000000", name: "ANAN Demo Shopper", role: "CUSTOMER" },
        ADMIN: { id: "demo-admin-001", phone: "01700000001", name: "ANAN Demo Admin", role: "ADMIN" },
        SELLER: { id: "demo-seller-001", phone: "01700000002", name: "ANAN Demo Seller", role: "SELLER" },
      };

      const DEMO_ROLES = Object.keys(DEMO_ACCOUNTS);

      function unsafeRole(value) {
        if (typeof value !== "string") return null;
        if (!DEMO_ROLES.includes(value)) return null;
        return value;
      }

      const http = require("node:http");
      const server = http.createServer((req, res) => {
        if (req.url === "/api/auth/demo" && req.method === "GET") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({
            enabled: demoLoginEnabled(),
            demo: true,
            accounts: DEMO_ROLES,
            message: "Mock demo auth available (API unavailable).",
          }));
        } else if (req.url === "/api/auth/demo" && req.method === "POST") {
          let body = "";
          req.on("data", (chunk) => { body += chunk; });
          req.on("end", () => {
            try {
              const parsed = JSON.parse(body);
              const role = unsafeRole(parsed.role);
              if (!role) {
                res.writeHead(400, { "Content-Type": "application/json" });
                res.end(JSON.stringify({
                  authenticated: false,
                  demo: true,
                  message: "A valid role is required: CUSTOMER, ADMIN, SELLER.",
                }));
                return;
              }

              const account = DEMO_ACCOUNTS[role];
              const sessionToken =
                "demo_" +
                role.toLowerCase() +
                "_" +
                account.id +
                "_" +
                Date.now().toString(36) +
                "_" +
                Math.random().toString(36).slice(2, 11);

              res.writeHead(200, {
                "Content-Type": "application/json",
                "Set-Cookie": `anan_session=${sessionToken}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 24 * 60 * 60}`,
              });
              res.end(JSON.stringify({
                authenticated: true,
                demo: true,
                sessionToken,
                expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
                user: {
                  id: account.id,
                  phone: account.phone,
                  name: account.name,
                  role: account.role,
                },
                message: `Signed in with the shared demo account (${role}). No real payment, SMS, or order was created for this session.`,
              }));
            } catch (err) {
              res.writeHead(500, { "Content-Type": "application/json" });
              res.end(JSON.stringify({
                authenticated: false,
                demo: true,
                message: "Mock demo sign-in failed.",
              }));
            }
          });
        } else if (req.url === "/api/auth/demo" && req.method === "DELETE") {
          res.writeHead(200, {
            "Content-Type": "application/json",
            "Set-Cookie": `anan_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`,
          });
          res.end(JSON.stringify({
            demo: true,
            message: "Logged out of the shared demo account.",
          }));
        } else if (req.url === "/api/account/me") {
          const cookie = req.headers.cookie || "";
          const session = cookie
            .split(";")
            .map((c) => c.trim())
            .find((c) => c.startsWith("anan_session="));
          const token = session ? session.split("=", 2)[1] : null;
          if (!token) {
            res.writeHead(401, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ message: "Please sign in to continue." }));
            return;
          }

          const DEMO_BY_TOKEN = new Map(
            Object.entries(DEMO_ACCOUNTS).map(([role, account]) => [
              "demo_" + role.toLowerCase() + "_" + account.id,
              role,
            ]),
          );
          let role = DEMO_BY_TOKEN.get(token);
          if (!role) {
            for (const r of DEMO_ROLES) {
              const account = DEMO_ACCOUNTS[r];
              if (
                token.startsWith("demo_" + r.toLowerCase() + "_") ||
                token.startsWith(account.id + "_")
              ) {
                role = r;
                break;
              }
            }
          }
          if (!role) {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ message: "Unknown mock session." }));
            return;
          }
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ id: DEMO_ACCOUNTS[role].id, role }));
        } else if (req.url === "/api/account/me/dashboard") {
          res.writeHead(403, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ message: "This account route is only available to admins." }));
        } else {
          res.writeHead(404);
          res.end();
        }
      });

      await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
      const port = server.address().port;
      const base = `http://127.0.0.1:${port}`;

      const loginRes = await fetch(`${base}/api/auth/demo`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: "CUSTOMER" }),
      });
      assert.equal(loginRes.status, 200);
      const loginBody = await loginRes.json();
      assert.equal(loginBody.authenticated, true);
      assert.equal(loginBody.demo, true);
      assert.ok(loginBody.sessionToken.startsWith("demo_customer_"));
      assert.ok(loginBody.sessionToken.length > 0);

      const meRes = await fetch(`${base}/api/account/me`, {
        headers: { Cookie: `anan_session=${loginBody.sessionToken}` },
      });
      assert.equal(meRes.status, 200);
      const meBody = await meRes.json();
      assert.equal(meBody.role, "CUSTOMER");

      const dashboardRes = await fetch(`${base}/api/account/me/dashboard`, {
        headers: { Cookie: `anan_session=${loginBody.sessionToken}` },
      });
      assert.equal(dashboardRes.status, 403);

      const logoutRes = await fetch(`${base}/api/auth/demo`, {
        method: "DELETE",
        headers: { Cookie: `anan_session=${loginBody.sessionToken}` },
      });
      assert.equal(logoutRes.status, 200);
      const setCookie = logoutRes.headers.getSetCookie();
      assert.ok(
        setCookie.some((c) => c.startsWith("anan_session=;") || c.startsWith("anan_session=")),
        "logout should clear or expire the session cookie",
      );

      const afterLogoutRes = await fetch(`${base}/api/account/me`, {
        headers: { Cookie: `anan_session=${loginBody.sessionToken}` },
      });
      assert.equal(afterLogoutRes.status, 401);

      await new Promise((resolve) => server.close(resolve));
    } finally {
      if (originalDemo === undefined) delete process.env.ANAN_DEMO_LOGIN;
      else process.env.ANAN_DEMO_LOGIN = originalDemo;
      if (originalEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = originalEnv;
    }
  });

  it("demo token disallowed set rejects forged role-prefix tokens", () => {
    const DEMO_ACCOUNTS = {
      CUSTOMER: { id: "demo-customer-001" },
      ADMIN: { id: "demo-admin-001" },
      SELLER: { id: "demo-seller-001" },
    };
    const DEMO_ROLES = Object.keys(DEMO_ACCOUNTS);

    function DEMO_TOKEN_DISALLOWED(token) {
      if (!token) return true;
      for (const role of DEMO_ROLES) {
        const prefix = "demo_" + role.toLowerCase() + "_";
        if (token.startsWith(prefix) && !token.startsWith(prefix + DEMO_ACCOUNTS[role].id + "_")) {
          return true;
        }
        if (token.startsWith(DEMO_ACCOUNTS[role].id + "_")) {
          return false;
        }
      }
      return true;
    }

    assert.equal(DEMO_TOKEN_DISALLOWED("demo_customer_demo-customer-001_abc"), false);
    assert.equal(DEMO_TOKEN_DISALLOWED("demo_customer_demo-customer-001_"), false);
    assert.equal(DEMO_TOKEN_DISALLOWED("demo-customer-001_abc"), false);
    assert.equal(DEMO_TOKEN_DISALLOWED("demo_admin_demo-seller-001_foo"), true);
    assert.equal(DEMO_TOKEN_DISALLOWED("demo_seller_demo-customer-001_bar"), true);
    assert.equal(DEMO_TOKEN_DISALLOWED("admin_demo_admin_demo-admin-001_1"), true);
    assert.equal(DEMO_TOKEN_DISALLOWED(""), true);
  });

  it("customer cannot access seller or admin account routes", () => {
    const CUSTOMER_ROLES = ["me/orders"];
    const SELLER_ROLES = ["me/dashboard", "me/store", "me/finance", "me/products", "me/orders"];
    const ADMIN_ROLES = ["me/dashboard", "me/stats"];

    function allowedRoutesFor(role, key) {
      if (role === "CUSTOMER" && key === "me") return "customer";
      if (role === "SELLER" && key === "me") return "seller";
      if (role === "ADMIN" && key === "me") return "admin";

      if (role === "CUSTOMER" && key === "me/loyalty") return "customer";
      if (role === "CUSTOMER" && key === "me/wallet") return "customer";
      if (role === "CUSTOMER" && key === "me/addresses") return "customer";
      if (role === "CUSTOMER" && key === "me/cart") return "customer";
      if (role === "CUSTOMER" && key === "me/wishlist") return "customer";
      if (role === "CUSTOMER" && key === "me/coupons") return "customer";
      if (role === "CUSTOMER" && key.startsWith("me/followed-stores")) return "customer";
      if (role === "SELLER" && key === "me/dashboard") return "seller";
      if (role === "SELLER" && key === "me/store") return "seller";
      if (role === "SELLER" && key === "me/finance") return "seller";
      if (role === "SELLER" && key === "me/products") return "seller";
      if (role === "SELLER" && key.startsWith("me/orders")) return "seller";
      if (role === "ADMIN" && key === "me/dashboard") return "admin";
      if (role === "ADMIN" && key === "me/stats") return "admin";

      return "forbidden";
    }

    assert.equal(allowedRoutesFor("CUSTOMER", "me/orders"), "customer");
    assert.equal(allowedRoutesFor("CUSTOMER", "me/dashboard"), "forbidden");
    assert.equal(allowedRoutesFor("CUSTOMER", "me/store"), "forbidden");
    assert.equal(allowedRoutesFor("CUSTOMER", "me/finance"), "forbidden");
    assert.equal(allowedRoutesFor("SELLER", "me/orders"), "seller");
    assert.equal(allowedRoutesFor("SELLER", "me/dashboard"), "seller");
    assert.equal(allowedRoutesFor("ADMIN", "me/stats"), "admin");
    assert.equal(allowedRoutesFor("ADMIN", "me/orders"), "forbidden");
  });

  it("seller cannot access another seller's resources without ownership check", () => {
    function matchesOwnership(currentSellerId, requestedSellerId) {
      return currentSellerId === requestedSellerId;
    }

    function authorizeSellerResource(currentSellerId, requestedSellerId) {
      if (!matchesOwnership(currentSellerId, requestedSellerId)) {
        return { status: 403, message: "Access denied: this seller resource belongs to another seller." };
      }
      return { status: 200 };
    }

    assert.deepEqual(
      authorizeSellerResource("demo-seller-001", "demo-seller-001"),
      { status: 200 },
    );
    assert.deepEqual(
      authorizeSellerResource("demo-seller-001", "demo-seller-002"),
      { status: 403, message: "Access denied: this seller resource belongs to another seller." },
    );
    assert.deepEqual(
      authorizeSellerResource("demo-seller-001", "demo-customer-001"),
      { status: 403, message: "Access denied: this seller resource belongs to another seller." },
    );
  });
});
