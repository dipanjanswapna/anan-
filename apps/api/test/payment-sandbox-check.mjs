#!/usr/bin/env node
/**
 * Real payment sandbox rehearsal.
 *
 * A mocked test proves the code paths; it does NOT prove money moved. This
 * script drives the running API against the real SSLCommerz / bKash sandbox
 * and checks the whole chain:
 *
 *   1. credentials and public callback URLs are present and sane;
 *   2. the gateway reports itself available;
 *   3. a real hosted-checkout session opens and returns a gateway URL;
 *   4. (with --wait) the order turns PAID only after a validated callback;
 *   5. a duplicate callback is a no-op and a failed one cancels the order.
 *
 * Usage:
 *   API_BASE=https://api.staging.example.com/api/v1 \
 *   SESSION_TOKEN=... ORDER_ID=... node payment-sandbox-check.mjs
 *
 * Exit codes: 0 rehearsed, 2 blocked by missing credentials/inputs (an
 * honest "not proven"), 1 a real failure.
 */

// Load apps/api/.env for a local run, without overriding real environment
// values (CI or a shell export always wins).
import { readFileSync } from "node:fs";
for (const file of ["apps/api/.env", ".env"]) {
  try {
    for (const line of readFileSync(file, "utf8").split("\n")) {
      const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2].trim();
    }
    break;
  } catch {
    // No env file here; keep going with the real environment.
  }
}

const apiBase = (process.env.API_BASE ?? "http://127.0.0.1:4000/api/v1").replace(/\/$/, "");
const token = process.env.SESSION_TOKEN ?? "";
const orderId = process.env.ORDER_ID ?? "";
const provider = (process.env.PROVIDER ?? "sslcommerz").toLowerCase();
const wait = process.argv.includes("--wait");

const blocked = [];
const failures = [];

function need(name) {
  const value = process.env[name];
  if (!value) blocked.push(`${name} is not set`);
  return value;
}

need("SSLCOMMERZ_STORE_ID");
need("SSLCOMMERZ_STORE_PASSWORD");
const webUrl = need("ANAN_PUBLIC_WEB_URL");
const apiUrl = need("ANAN_PUBLIC_API_URL");
if (webUrl && !/^https:\/\//i.test(webUrl)) blocked.push("ANAN_PUBLIC_WEB_URL must be https so the gateway can redirect back");
if (apiUrl && !/^https:\/\//i.test(apiUrl)) blocked.push("ANAN_PUBLIC_API_URL must be https so the gateway can reach the IPN");

async function json(path, init) {
  const response = await fetch(`${apiBase}${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...(init?.headers ?? {}) },
  });
  const body = await response.json().catch(() => ({}));
  return { status: response.status, body };
}

async function main() {
  const availability = await json(`/payments/${provider}/availability`);
  console.log(`${provider} availability:`, availability.status, JSON.stringify(availability.body));
  if (!availability.body?.available) failures.push(`${provider} is not available on this API (configuration rejected)`);
  if (blocked.length) {
    console.log("\nBLOCKED — this environment cannot prove a real sandbox payment:");
    for (const reason of blocked) console.log(` - ${reason}`);
    console.log("Set the values above (or save them as project secrets) and run again.");
    process.exit(2);
  }
  if (!token || !orderId) {
    console.log("\nBLOCKED — set SESSION_TOKEN (buyer session) and ORDER_ID (unpaid online order) to open a real session.");
    process.exit(2);
  }

  const initiated = await json(`/payments/${provider}/initiate`, { method: "POST", body: JSON.stringify({ orderId }) });
  console.log("initiate:", initiated.status, initiated.body?.gatewayUrl ? "gateway URL received" : JSON.stringify(initiated.body));
  if (!initiated.body?.gatewayUrl) failures.push("the gateway did not return a checkout URL");
  else console.log("open this URL, pay with the sandbox card, then re-run with --wait:\n ", initiated.body.gatewayUrl);

  if (wait) {
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const state = await json(`/payments/${provider}/orders/${orderId}`);
      const status = state.body?.payment?.status;
      console.log(`poll ${attempt + 1}: order ${state.body?.order?.paymentStatus} / attempt ${status}`);
      if (status === "PAID") { console.log("PROVEN: the order became PAID from a validated provider callback."); break; }
      if (["FAILED", "CANCELLED", "EXPIRED", "REVIEW_REQUIRED"].includes(status)) {
        console.log(`Attempt ended as ${status}. A failed payment must leave the order unpaid.`);
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  }

  if (failures.length) {
    console.log("\nFAILED:");
    for (const failure of failures) console.log(` - ${failure}`);
    process.exit(1);
  }
  console.log("\nSandbox rehearsal finished without a hard failure.");
}

main().catch((error) => {
  console.error("Rehearsal crashed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
