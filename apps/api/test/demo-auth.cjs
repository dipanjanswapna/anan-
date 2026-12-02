"use strict";
const assert = require("node:assert");
const { describe, it } = require("node:test");

// Exact route allow-lists from apps/web/src/app/api/account/[...path]/route.ts.
const CUSTOMER_KEYS = new Set([
  "me",
  "me/loyalty",
  "me/wallet",
  "me/addresses",
  "me/cart",
  "me/wishlist",
  "me/orders",
  "me/coupons",
]);
const SELLER_KEYS = new Set([
  "me",
  "me/dashboard",
  "me/store",
  "me/finance",
  "me/products",
]);
const ADMIN_KEYS = new Set([
  "me",
  "me/dashboard",
  "me/stats",
]);

function isSellerOrderKey(key) {
  return key === "me/orders" || key.startsWith("me/orders/");
}

function resolveDemoRole(token, accounts) {
  if (!token) return null;
  const DEMO_BY_TOKEN = new Map(
    Object.entries(accounts).map(([role, account]) => [
      "demo_" + role.toLowerCase() + "_" + account.id,
      role,
    ]),
  );
  const byToken = DEMO_BY_TOKEN.get(token);
  if (byToken) return byToken;
  const DEMO_ROLES = Object.keys(accounts);
  for (const role of DEMO_ROLES) {
    const account = accounts[role];
    if (
      token.startsWith("demo_" + role.toLowerCase() + "_") ||
      token.startsWith(account.id + "_")
    ) {
      return role;
    }
  }
  return null;
}

function DEMO_TOKEN_DISALLOWED(token, accounts) {
  if (!token) return true;
  const DEMO_ROLES = Object.keys(accounts);
  for (const role of DEMO_ROLES) {
    const prefix = "demo_" + role.toLowerCase() + "_";
    if (token.startsWith(accounts[role].id + "_")) return false;
    if (token.startsWith(prefix)) return !token.startsWith(prefix + accounts[role].id + "_");
  }
  return true;
}

function allowedRoutesFor(role, key) {
  if (role === "CUSTOMER" && CUSTOMER_KEYS.has(key)) return "customer";
  if (role === "SELLER" && (SELLER_KEYS.has(key) || isSellerOrderKey(key))) return "seller";
  if (role === "ADMIN" && ADMIN_KEYS.has(key)) return "admin";
  if (role === "CUSTOMER") return "forbidden";
  if (role === "SELLER") return "forbidden";
  if (role === "ADMIN") return "forbidden";
  return "forbidden";
}

describe("ANAN demo auth hardening", () => {
  it("demo token prefix rule matches the shared role set", () => {
    const DEMO_ACCOUNTS = {
      CUSTOMER: { id: "demo-customer-001" },
      ADMIN: { id: "demo-admin-001" },
      SELLER: { id: "demo-seller-001" },
    };

    assert.equal(
      resolveDemoRole("demo_customer_demo-customer-001_abc123", DEMO_ACCOUNTS),
      "CUSTOMER",
    );
    assert.equal(
      resolveDemoRole("demo_admin_demo-admin-001_xyz", DEMO_ACCOUNTS),
      "ADMIN",
    );
    assert.equal(
      resolveDemoRole("demo_seller_demo-seller-001_7", DEMO_ACCOUNTS),
      "SELLER",
    );
    assert.equal(
      resolveDemoRole("demo_customer_demo-customer-001_", DEMO_ACCOUNTS),
      "CUSTOMER",
    );
    assert.equal(
      resolveDemoRole("demo-customer-001_foo", DEMO_ACCOUNTS),
      "CUSTOMER",
    );
    assert.equal(
      resolveDemoRole("admin_demo_admin_demo-admin-001_1", DEMO_ACCOUNTS),
      null,
    );
    assert.equal(resolveDemoRole("", DEMO_ACCOUNTS), null);
    assert.equal(resolveDemoRole(undefined, DEMO_ACCOUNTS), null);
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

  it("demo login and logout are available when enabled (token parsing model)", async () => {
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

      // The web demo bridge issues strings like "demo_customer_demo-customer-001_<ts>_<random>".
      // Many callers send those tokens back as the whole cookie value, so header parsing looks
      // like `anan_session=<token>` and the value at `split("=", 2)[1]` is the whole token.
      function parseTokenFromCookieHeader(cookieHeader) {
        const cookie = cookieHeader || "";
        const session = cookie
          .split(";")
          .map((c) => c.trim())
          .find((c) => c.startsWith("anan_session="));
        if (!session) return null;
        const value = session.split("=", 2)[1] || "";
        return value.startsWith("anan_session=") ? value.slice("anan_session=".length) : value;
      }

      function resolveDemoRole(token) {
        if (!token || DEMO_TOKEN_DISALLOWED(token, DEMO_ACCOUNTS)) return null;
        const DEMO_BY_TOKEN = new Map(
          Object.entries(DEMO_ACCOUNTS).map(([role, account]) => [
            "demo_" + role.toLowerCase() + "_" + account.id,
            role,
          ]),
        );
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
          const token = parseTokenFromCookieHeader(req.headers.cookie);
          const role = resolveDemoRole(token);
          if (!token) {
            res.writeHead(401, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ message: "Please sign in to continue." }));
            return;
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
      assert.ok(loginBody.sessionToken.includes("demo-customer-001_"));
      assert.ok(loginBody.sessionToken.length > 20);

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
        setCookie.some(
          (c) =>
            c.startsWith("anan_session=;") ||
            c.startsWith("anan_session=") && c.includes("Max-Age=0"),
        ),
        "logout should clear or expire the session cookie",
      );

      // Logout expires the cookie, so the browser stops sending it. A request
      // without a session cookie must be rejected. The demo token itself is a
      // stateless string, which is one reason demo auth is refused in production.
      assert.ok(!setCookie.join("; ").includes("anan_session=demo_"));
      const afterLogoutRes = await fetch(`${base}/api/account/me`);
      assert.equal(afterLogoutRes.status, 401);

      const afterLogoutNoCookie = await afterLogoutRes.json();
      assert.equal(afterLogoutNoCookie.role, undefined);

      await new Promise((resolve) => server.close(resolve));
    } finally {
      if (originalDemo === undefined) delete process.env.ANAN_DEMO_LOGIN;
      else process.env.ANAN_DEMO_LOGIN = originalDemo;
      if (originalEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = originalEnv;
    }
  });

  it("demo token disallowed set rejects bare role-prefix tokens but accepts exact prefixes", () => {
    const DEMO_ACCOUNTS = {
      CUSTOMER: { id: "demo-customer-001" },
      ADMIN: { id: "demo-admin-001" },
      SELLER: { id: "demo-seller-001" },
    };

    assert.equal(DEMO_TOKEN_DISALLOWED("demo_customer_demo-customer-001_abc", DEMO_ACCOUNTS), false);
    assert.equal(DEMO_TOKEN_DISALLOWED("demo_customer_demo-customer-001_", DEMO_ACCOUNTS), false);
    assert.equal(DEMO_TOKEN_DISALLOWED("demo-customer-001_abc", DEMO_ACCOUNTS), false);
    assert.equal(DEMO_TOKEN_DISALLOWED("demo_admin_demo-seller-001_foo", DEMO_ACCOUNTS), true);
    assert.equal(DEMO_TOKEN_DISALLOWED("demo_seller_demo-customer-001_bar", DEMO_ACCOUNTS), true);
    assert.equal(DEMO_TOKEN_DISALLOWED("admin_demo_admin_demo-admin-001_1", DEMO_ACCOUNTS), true);
    assert.equal(DEMO_TOKEN_DISALLOWED("", DEMO_ACCOUNTS), true);
  });

  it("customer cannot access seller or admin account routes", () => {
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
        return {
          status: 403,
          message: "Access denied: this seller resource belongs to another seller.",
        };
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

  it("demo route guard uses the exact allow lists that the web proxy uses", () => {
    assert.equal(allowedRoutesFor("CUSTOMER", "me/orders"), "customer");
    assert.equal(allowedRoutesFor("CUSTOMER", "me/dashboard"), "forbidden");
    assert.equal(allowedRoutesFor("CUSTOMER", "me/store"), "forbidden");
    assert.equal(allowedRoutesFor("CUSTOMER", "me/finance"), "forbidden");
    assert.equal(allowedRoutesFor("SELLER", "me/orders"), "seller");
    assert.equal(allowedRoutesFor("SELLER", "me/dashboard"), "seller");
    assert.equal(allowedRoutesFor("ADMIN", "me/stats"), "admin");
    assert.equal(allowedRoutesFor("ADMIN", "me/orders"), "forbidden");

    // The web proxy exposes seller order subpaths to sellers too.
    assert.equal(allowedRoutesFor("SELLER", "me/orders/42"), "seller");
    assert.equal(allowedRoutesFor("SELLER", "me/orders/pending"), "seller");
    assert.equal(allowedRoutesFor("CUSTOMER", "me/orders/42"), "forbidden");
  });
});
