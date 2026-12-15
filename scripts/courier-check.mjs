#!/usr/bin/env node
/**
 * Courier and delivery webhook configuration check.
 *
 *   node scripts/courier-check.mjs
 *
 * It checks that courier credentials are complete, webhook secrets are set
 * for configured providers, and the public API URL is HTTPS. It does not call
 * any courier.
 */

function parseArgs() {
  const fileIndex = process.argv.indexOf("--file");
  if (fileIndex === -1) return process.env;
  const { readFileSync } = require("node:fs");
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

const PROVIDERS = {
  STEADFAST: ["STEADFAST_API_KEY", "STEADFAST_API_SECRET"],
  PATHAO: ["PATHAO_API_KEY", "PATHAO_API_SECRET", "PATHAO_USERNAME", "PATHAO_PASSWORD"],
  REDX: ["REDX_API_KEY", "REDX_ENVIRONMENT"],
  CARRYBEE: ["CARRYBEE_CLIENT_ID", "CARRYBEE_CLIENT_SECRET", "CARRYBEE_CLIENT_CONTEXT"],
  PAPERFLY: ["PAPERFLY_USERNAME", "PAPERFLY_PASSWORD", "PAPERFLY_API_KEY"],
  ECOURIER: ["ECOURIER_API_KEY", "ECOURIER_API_SECRET", "ECOURIER_USER_ID"],
};

const WEBHOOK_SECRETS = {
  STEADFAST: "STEADFAST_WEBHOOK_SECRET",
  PATHAO: "PATHAO_WEBHOOK_INTEGRATION_SECRET",
  REDX: "REDX_WEBHOOK_ACCESS_TOKEN",
  CARRYBEE: "CARRYBEE_WEBHOOK_SECRET",
  PAPERFLY: "PAPERFLY_WEBHOOK_SECRET",
  ECOURIER: "ECOURIER_WEBHOOK_SECRET",
};

export function checkCouriers(env) {
  const errors = [];
  const warnings = [];
  const has = (key) => typeof env[key] === "string" && env[key].trim().length > 0;
  const isHttps = (value) => /^https:\/\/[^/\s]+/i.test(value ?? "");

  if (!has("ANAN_PUBLIC_API_URL")) {
    warnings.push("ANAN_PUBLIC_API_URL is empty; courier webhook registration uses it.");
  } else if (!isHttps(env.ANAN_PUBLIC_API_URL)) {
    errors.push("ANAN_PUBLIC_API_URL must be HTTPS for courier webhooks.");
  }

  for (const [provider, keys] of Object.entries(PROVIDERS)) {
    const configured = keys.some((key) => has(key));
    if (!configured) continue;
    for (const key of keys) {
      if (!has(key)) errors.push(`${provider} is partially configured: ${key} is missing.`);
    }
    const secret = WEBHOOK_SECRETS[provider];
    if (provider !== "ECOURIER" && !has(secret)) {
      warnings.push(`${provider} has no ${secret}; its webhook stays closed.`);
    }
  }

  return { errors, warnings };
}

function main() {
  const env = parseArgs();
  const { errors, warnings } = checkCouriers(env);
  for (const warning of warnings) console.log(`WARN  ${warning}`);
  for (const error of errors) console.error(`ERROR ${error}`);
  if (!errors.length) console.log(`Courier check passed with ${warnings.length} warning(s).`);
  else console.error(`Courier check failed with ${errors.length} error(s).`);
  return errors.length ? 1 : 0;
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  process.exit(main());
}
