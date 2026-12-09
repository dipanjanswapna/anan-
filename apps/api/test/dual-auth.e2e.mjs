/**
 * Live checks for dual identity + password authentication.
 *
 * Run against a running API with the mock SMS provider:
 *   node test/dual-auth.e2e.mjs
 *
 * Prints only outcomes. It never prints a password, a token or an OTP.
 */
const BASE = process.env.ANAN_API_BASE ?? "http://127.0.0.1:4000/api/v1";
// 8 digits keep the number in the 11-digit Bangladeshi shape `017XXXXXXXX`.
const stamp = String(Date.now()).slice(-8);
const email = `shopper.${stamp}@example.test`;
const phone = `017${stamp}`;
const PASSWORD = "Shopper-Keys-2026!";
const NEW_PASSWORD = "Changed-Keys-2026!";
const results = [];
const record = (name, ok, detail = "") => results.push({ name, ok, detail });

async function call(path, { method = "GET", body, token } = {}) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data };
}

const devCode = async (number) => {
  const inbox = await call(`/auth/otp/dev-inbox?phone=${encodeURIComponent(number)}`);
  const match = /(\d{6})/.exec(inbox.data.message ?? "");
  return match ? match[1] : null;
};

const step = async (name, fn) => {
  try {
    const detail = await fn();
    record(name, true, detail ?? "");
  } catch (error) {
    record(name, false, error instanceof Error ? error.message : String(error));
  }
};

const expect = (condition, message) => {
  if (!condition) throw new Error(message);
};

let signup;
let session;

await step("signup with email and password", async () => {
  signup = await call("/auth/signup", { method: "POST", body: { name: "Live Shopper", email, password: PASSWORD } });
  expect(signup.status === 201, `status ${signup.status} ${signup.data.message ?? ""}`);
  expect(signup.data.user?.role === "CUSTOMER", "role is not CUSTOMER");
  expect(!JSON.stringify(signup.data).includes(PASSWORD), "password echoed");
  session = signup.data.sessionToken;
  return `${email} -> ${signup.data.user.id}, requiresPhoneVerification=${signup.data.requiresPhoneVerification}`;
});

await step("duplicate email is refused", async () => {
  const again = await call("/auth/signup", { method: "POST", body: { email: email.toUpperCase(), password: PASSWORD } });
  expect(again.status === 400, `status ${again.status}`);
  return "400 with a generic message";
});

await step("short password is refused", async () => {
  const weak = await call("/auth/signup", { method: "POST", body: { email: `weak.${stamp}@example.test`, password: "short" } });
  expect(weak.status === 400, `status ${weak.status}`);
  return "400";
});

await step("add a phone to the same account", async () => {
  const added = await call("/auth/phone/change", { method: "POST", token: session, body: { phone, password: PASSWORD } });
  expect(added.status === 200, `status ${added.status} ${added.data.message ?? ""}`);
  expect(added.data.user.phoneVerified === false, "new number should be unverified");
  return "one User row keeps the new number, unverified";
});

await step("login by email reaches the same account", async () => {
  const login = await call("/auth/login", { method: "POST", body: { identifier: email, password: PASSWORD } });
  expect(login.status === 200, `status ${login.status}`);
  expect(login.data.user.id === signup.data.user.id, "different user id");
  return login.data.user.id;
});

await step("login by phone reaches the same account", async () => {
  const login = await call("/auth/login", { method: "POST", body: { identifier: phone, password: PASSWORD } });
  expect(login.status === 200, `status ${login.status}`);
  expect(login.data.user.id === signup.data.user.id, "different user id");
  session = login.data.sessionToken;
  return login.data.user.id;
});

await step("checkout is refused before verification", async () => {
  const blocked = await call("/customers/me/checkout", {
    method: "POST",
    token: session,
    body: { idempotencyKey: "live-gate-1", addressId: "missing" },
  });
  expect(blocked.status === 403, `status ${blocked.status}`);
  expect(blocked.data.code === "PHONE_UNVERIFIED", "wrong refusal code");
  return "403 PHONE_UNVERIFIED";
});

await step("OTP request, verify and then the gate opens", async () => {
  const sent = await call("/auth/phone/request", { method: "POST", token: session });
  expect(sent.status === 202, `request status ${sent.status}`);
  const code = await devCode(phone);
  expect(Boolean(code), "no mocked code");
  const verified = await call("/auth/phone/verify", { method: "POST", token: session, body: { code } });
  expect(verified.status === 200, `verify status ${verified.status} ${verified.data.message ?? ""}`);
  expect(verified.data.user.phoneVerified === true, "phone not marked verified");
  const replay = await call("/auth/phone/verify", { method: "POST", token: session, body: { code } });
  expect(replay.status >= 400, "a consumed code was accepted twice");
  const after = await call("/customers/me/checkout", {
    method: "POST",
    token: session,
    body: { idempotencyKey: "live-gate-2", addressId: "missing" },
  });
  expect(after.status !== 403 || after.data.code !== "PHONE_UNVERIFIED", "gate still closed after verification");
  return `verified, replay refused (${replay.status}), checkout moved past the gate (${after.status})`;
});

await step("password reset by SMS then sign in with the new password", async () => {
  const requested = await call("/auth/password/reset/request", { method: "POST", body: { identifier: phone } });
  expect(requested.status === 202, `request status ${requested.status}`);
  const code = await devCode(phone);
  expect(Boolean(code), "no mocked code");
  const reset = await call("/auth/password/reset", { method: "POST", body: { identifier: phone, code, newPassword: NEW_PASSWORD } });
  expect(reset.status === 200, `reset status ${reset.status} ${reset.data.message ?? ""}`);
  const oldLogin = await call("/auth/login", { method: "POST", body: { identifier: email, password: PASSWORD } });
  expect(oldLogin.status === 401, "old password still works");
  const newLogin = await call("/auth/login", { method: "POST", body: { identifier: email, password: NEW_PASSWORD } });
  expect(newLogin.status === 200, `new password status ${newLogin.status}`);
  return "old password refused, new password accepted";
});

await step("admin password login works only in the admin workspace", async () => {
  const adminPassword = process.env.E2E_ADMIN_PASSWORD;
  if (!adminPassword) return "skipped: E2E_ADMIN_PASSWORD is not set";
  const admin = await call("/auth/login", {
    method: "POST",
    body: { identifier: process.env.E2E_ADMIN_EMAIL ?? "owner@anan.test", password: adminPassword, workspace: "ADMIN" },
  });
  expect(admin.status === 200, `status ${admin.status}`);
  expect(admin.data.user.isSuperAdmin === true, "not the super admin");
  const wrong = await call("/auth/login", {
    method: "POST",
    body: { identifier: process.env.E2E_ADMIN_EMAIL ?? "owner@anan.test", password: adminPassword, workspace: "CUSTOMER" },
  });
  expect(wrong.status === 403, `customer workspace status ${wrong.status}`);
  return "ADMIN session issued, CUSTOMER workspace refused";
});

await step("a public signup can never choose ADMIN", async () => {
  const attempt = await call("/auth/signup", {
    method: "POST",
    body: { email: `role.${stamp}@example.test`, password: PASSWORD, role: "ADMIN" },
  });
  expect(attempt.status === 401 || attempt.status === 400 || attempt.data.user?.role === "CUSTOMER", `status ${attempt.status}`);
  expect(attempt.data.user?.role !== "ADMIN", "privileged role accepted");
  return `role stayed CUSTOMER (status ${attempt.status})`;
});

for (const result of results) {
  console.log(`${result.ok ? "PASS" : "FAIL"}  ${result.name}${result.detail ? ` — ${result.detail}` : ""}`);
}
const failed = results.filter((result) => !result.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
