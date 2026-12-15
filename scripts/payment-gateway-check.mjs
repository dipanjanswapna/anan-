#!/usr/bin/env node
/**
 * Payment gateway configuration check.
 *
 *   node scripts/payment-gateway-check.mjs
 *
 * It checks that gateway credentials are complete and public callback URLs are
 * HTTPS. It does not call any provider.
 */

import { readFileSync } from "node:fs";

function parseArgs() {
  const fileIndex = process.argv.indexOf("--file");
  if (fileIndex === -1) return process.env;
  const text = readFileSync(process.argv[fileIndex + 1], "utf8");
  const env = { ...process.env };
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(trimmed);
    if (!match) continue;
    env[match[1]] = match[2].trim().replace(/^["']|["']$/g, "");
  }
  return env;
}

export function checkPaymentGateways(env) {
  const errors = [];
  const warnings = [];
  const has = (key) => typeof env[key] === "string" && env[key].trim().length > 0;
  const isHttps = (value) => /^https:\/\/[^/\s]+/i.test(value ?? "");

  if (has("SSLCOMMERZ_STORE_ID") || has("SSLCOMMERZ_STORE_PASSWORD")) {
    if (!has("SSLCOMMERZ_STORE_ID")) errors.push("SSLCOMMERZ_STORE_ID is missing.");
    if (!has("SSLCOMMERZ_STORE_PASSWORD")) errors.push("SSLCOMMERZ_STORE_PASSWORD is missing.");
    if (!has("ANAN_PUBLIC_API_URL")) errors.push("ANAN_PUBLIC_API_URL is required for SSLCommerz IPN.");
    else if (!isHttps(env.ANAN_PUBLIC_API_URL)) errors.push("ANAN_PUBLIC_API_URL must be HTTPS.");
    if (!has("ANAN_PUBLIC_WEB_URL")) errors.push("ANAN_PUBLIC_WEB_URL is required for SSLCommerz redirects.");
    else if (!isHttps(env.ANAN_PUBLIC_WEB_URL)) errors.push("ANAN_PUBLIC_WEB_URL must be HTTPS.");
  }

  if (has("BKASH_API_KEY") || has("BKASH_API_SECRET") || has("BKASH_USERNAME") || has("BKASH_PASSWORD")) {
    for (const key of ["BKASH_API_KEY", "BKASH_API_SECRET", "BKASH_USERNAME", "BKASH_PASSWORD"]) {
      if (!has(key)) errors.push(`${key} is missing.`);
    }
  }

  if (!has("MFS_WEBHOOK_SECRET")) warnings.push("MFS_WEBHOOK_SECRET is empty; personal MFS webhooks stay closed.");

  return { errors, warnings };
}

function main() {
  const env = parseArgs();
  const { errors, warnings } = checkPaymentGateways(env);
  for (const warning of warnings) console.log(`WARN  ${warning}`);
  for (const error of errors) console.error(`ERROR ${error}`);
  if (!errors.length) console.log(`Payment gateway check passed with ${warnings.length} warning(s).`);
  else console.error(`Payment gateway check failed with ${errors.length} error(s).`);
  return errors.length ? 1 : 0;
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  process.exit(main());
}
