#!/usr/bin/env node
/**
 * Product media storage, scanner and CDN configuration check.
 *
 *   node scripts/media-safety-check.mjs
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

export function checkMediaSafety(env) {
  const errors = [];
  const warnings = [];
  const has = (key) => typeof env[key] === "string" && env[key].trim().length > 0;
  const isHttps = (value) => /^https:\/\/[^/\s]+/i.test(value ?? "");

  const s3Configured = has("AWS_S3_BUCKET") && has("AWS_REGION") && has("AWS_ACCESS_KEY_ID") && has("AWS_SECRET_ACCESS_KEY");
  if (!s3Configured) {
    warnings.push("S3 is not configured; the local media driver stores bytes under MEDIA_LOCAL_DIR.");
  } else {
    if (has("MEDIA_PUBLIC_BASE_URL") && !isHttps(env.MEDIA_PUBLIC_BASE_URL)) {
      errors.push("MEDIA_PUBLIC_BASE_URL must be HTTPS when it is set.");
    }
    if (!has("MEDIA_PUBLIC_BASE_URL")) {
      warnings.push("MEDIA_PUBLIC_BASE_URL is empty; S3 object URLs use the bucket host instead of a CDN.");
    }
  }

  if (env.MEDIA_SCAN_ENABLED === "true" && !has("MEDIA_SCANNER_URL")) {
    errors.push("MEDIA_SCAN_ENABLED=true requires MEDIA_SCANNER_URL.");
  }
  if (has("MEDIA_SCANNER_URL") && !isHttps(env.MEDIA_SCANNER_URL)) {
    errors.push("MEDIA_SCANNER_URL must be HTTPS.");
  }

  return { errors, warnings };
}

function main() {
  const env = parseArgs();
  const { errors, warnings } = checkMediaSafety(env);
  for (const warning of warnings) console.log(`WARN  ${warning}`);
  for (const error of errors) console.error(`ERROR ${error}`);
  if (!errors.length) console.log(`Media safety check passed with ${warnings.length} warning(s).`);
  else console.error(`Media safety check failed with ${errors.length} error(s).`);
  return errors.length ? 1 : 0;
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  process.exit(main());
}
