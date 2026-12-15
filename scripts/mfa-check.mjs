#!/usr/bin/env node
/**
 * Admin MFA configuration check.
 *
 *   node scripts/mfa-check.mjs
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

export function checkMfa(env) {
  const errors = [];
  const warnings = [];
  const has = (key) => typeof env[key] === "string" && env[key].trim().length > 0;

  if (!has("MFA_ENCRYPTION_SECRET") && !has("OTP_HASH_SECRET")) {
    errors.push("MFA_ENCRYPTION_SECRET or OTP_HASH_SECRET is required for admin TOTP secrets.");
  }
  const secret = env.MFA_ENCRYPTION_SECRET || env.OTP_HASH_SECRET;
  if (secret && String(secret).length < 32) {
    errors.push("The MFA secret must be at least 32 characters long.");
  }
  if (!has("MFA_ENCRYPTION_SECRET")) {
    warnings.push("MFA_ENCRYPTION_SECRET is empty; TOTP uses OTP_HASH_SECRET as a fallback.");
  }

  return { errors, warnings };
}

function main() {
  const env = parseArgs();
  const { errors, warnings } = checkMfa(env);
  for (const warning of warnings) console.log(`WARN  ${warning}`);
  for (const error of errors) console.error(`ERROR ${error}`);
  if (!errors.length) console.log(`MFA check passed with ${warnings.length} warning(s).`);
  else console.error(`MFA check failed with ${errors.length} error(s).`);
  return errors.length ? 1 : 0;
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  process.exit(main());
}
