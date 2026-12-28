#!/usr/bin/env node
/**
 * Production environment preflight.
 *
 *   node scripts/prod-preflight.mjs --file .env.production
 *   node scripts/prod-preflight.mjs            # reads the current environment
 *
 * It checks the environment an API or web process would start with, before it
 * starts: development values that must never reach production, half-configured
 * gateways (a key without its secret), non-HTTPS public URLs and missing
 * secrets. It does not call any provider and it prints no secret values.
 *
 * Exit codes: 0 no errors, 1 at least one error, 2 the file is missing.
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const truthy = (value) => ["1", "true", "yes", "on"].includes(String(value ?? "").trim().toLowerCase());
const filled = (value) => typeof value === "string" && value.trim().length > 0;
const looksLocal = (value) => /(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])/i.test(value ?? "");
const isHttps = (value) => /^https:\/\/[^/\s]+/i.test(value ?? "");

const PAIRS = [
  ["SSLCOMMERZ_STORE_ID", "SSLCOMMERZ_STORE_PASSWORD", "SSLCommerz store"],
  ["BULKSMSBD_API_KEY", "BULKSMSBD_SENDER_ID", "BulkSMSBD sender"],
  ["STEADFAST_API_KEY", "STEADFAST_API_SECRET", "Steadfast key/secret"],
  ["STEADFAST_API_KEY", "STEADFAST_WEBHOOK_SECRET", "Steadfast webhook secret"],
  ["PATHAO_API_KEY", "PATHAO_API_SECRET", "Pathao key/secret"],
  ["PATHAO_USERNAME", "PATHAO_PASSWORD", "Pathao login"],
  ["PATHAO_API_KEY", "PATHAO_WEBHOOK_INTEGRATION_SECRET", "Pathao webhook secret"],
  ["REDX_API_KEY", "REDX_WEBHOOK_ACCESS_TOKEN", "RedX webhook token"],
  ["CARRYBEE_CLIENT_ID", "CARRYBEE_CLIENT_SECRET", "CarryBee client"],
  ["CARRYBEE_CLIENT_ID", "CARRYBEE_WEBHOOK_SECRET", "CarryBee webhook secret"],
  ["PAPERFLY_USERNAME", "PAPERFLY_PASSWORD", "Paperfly login"],
  ["PAPERFLY_API_KEY", "PAPERFLY_WEBHOOK_SECRET", "Paperfly webhook secret"],
  ["AWS_S3_BUCKET", "AWS_ACCESS_KEY_ID", "Object storage"],
  ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "Object storage secret"],
];

/**
 * Pure check: returns every error and warning for one environment map.
 * Exported so a test can prove each rule in both directions.
 */
export function checkEnv(env) {
  const errors = [];
  const warnings = [];
  const has = (key) => filled(env[key]);
  const courierKeys = ["STEADFAST_API_KEY", "PATHAO_API_KEY", "REDX_API_KEY", "CARRYBEE_CLIENT_ID", "PAPERFLY_USERNAME", "ECOURIER_API_KEY"];

  if (env.NODE_ENV !== "production") errors.push("NODE_ENV must be production.");
  if (truthy(env.ANAN_DEMO_LOGIN)) errors.push("ANAN_DEMO_LOGIN must not be true in production.");
  if (!has("OTP_PROVIDER")) errors.push("OTP_PROVIDER is missing.");
  else if (env.OTP_PROVIDER === "mock") errors.push("OTP_PROVIDER is mock; set a real SMS provider.");
  if (!has("OTP_HASH_SECRET")) errors.push("OTP_HASH_SECRET is missing.");
  else if (String(env.OTP_HASH_SECRET).length < 32) errors.push("OTP_HASH_SECRET must be at least 32 characters.");

  for (const key of ["DATABASE_URL", "DIRECT_URL"]) {
    if (!has(key)) {
      if (key === "DIRECT_URL") warnings.push("DIRECT_URL is not set; migrations will use DATABASE_URL.");
      else errors.push("DATABASE_URL is missing.");
      continue;
    }
    if (!/^postgres(ql)?:\/\//i.test(env[key])) errors.push(`${key} is not a PostgreSQL URL.`);
    if (looksLocal(env[key])) errors.push(`${key} points at this machine; production needs a managed database.`);
  }

  for (const key of ["ANAN_PUBLIC_WEB_URL", "ANAN_PUBLIC_API_URL"]) {
    if (!has(key)) errors.push(`${key} is missing; payment and webhook callbacks need a public URL.`);
    else if (!isHttps(env[key])) errors.push(`${key} must start with https://.`);
  }

  const origins = env.CORS_ORIGINS ?? env.ANAN_TRUSTED_ORIGINS ?? "";
  if (!filled(origins)) errors.push("CORS_ORIGINS is missing.");
  else {
    if (origins.split(",").some((origin) => origin.trim() === "*")) errors.push("CORS_ORIGINS must not allow every origin.");
    const insecure = origins.split(",").filter((origin) => filled(origin) && !isHttps(origin.trim()));
    if (insecure.length) errors.push(`CORS_ORIGINS has a non-HTTPS origin: ${insecure.map((o) => o.trim()).join(", ")}.`);
  }

  for (const [a, b, label] of PAIRS) {
    if (has(a) !== has(b)) errors.push(`${label}: ${has(a) ? b : a} is missing while its partner is set.`);
  }

  if (truthy(env.SSLCOMMERZ_IS_LIVE) && !(has("SSLCOMMERZ_STORE_ID") && has("SSLCOMMERZ_STORE_PASSWORD"))) {
    errors.push("SSLCOMMERZ_IS_LIVE=true without store credentials would show a payment method that cannot charge.");
  }
  if (truthy(env.SSLCOMMERZ_IS_LIVE) === false && has("SSLCOMMERZ_STORE_ID")) {
    warnings.push("SSLCommerz credentials are set but SSLCOMMERZ_IS_LIVE is not true; checkout stays in sandbox.");
  }
  // Media driver detection must match the API runtime (media-url.ts /
  // media-storage-preflight.ts): S3/R2 needs bucket+region+key+secret,
  // Supabase needs URL+bucket+service key. MEDIA_PUBLIC_BASE_URL alone
  // configures no driver, so it must not satisfy this check (KI-091).
  const s3Vars = ["AWS_S3_BUCKET", "AWS_REGION", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"];
  const s3Missing = s3Vars.filter((key) => !has(key));
  const supabaseMissing = [
    ...["SUPABASE_URL", "SUPABASE_MEDIA_BUCKET"].filter((key) => !has(key)),
    ...(has("SUPABASE_SERVICE_ROLE_KEY") || has("SUPABASE_SECRET_KEY")
      ? []
      : ["SUPABASE_SERVICE_ROLE_KEY"]),
  ];
  if (s3Missing.length > 0 && supabaseMissing.length > 0) {
    const started = (missing, total) => missing.length < total;
    const missing = [
      ...(started(s3Missing, s3Vars.length) || !started(supabaseMissing, 3) ? s3Missing : []),
      ...(started(supabaseMissing, 3) || !started(s3Missing, s3Vars.length) ? supabaseMissing : []),
    ];
    errors.push(
      `Object storage is not configured; production media would be local-only and lost on deploy/restart. Missing variable names: ${missing.join(", ")}.`,
    );
  }
  if (has("MEDIA_PUBLIC_BASE_URL") && !isHttps(env.MEDIA_PUBLIC_BASE_URL)) {
    errors.push("MEDIA_PUBLIC_BASE_URL must start with https://.");
  }
  if (courierKeys.some(has) && !has("COURIER_CREDENTIAL_SECRET")) {
    errors.push("COURIER_CREDENTIAL_SECRET is missing; saved courier credentials cannot be encrypted.");
  }
  if (!has("DIGITAL_CODE_SECRET")) warnings.push("DIGITAL_CODE_SECRET is not set; digital codes use the default derivation.");
  if (truthy(env.ALLOW_INITIAL_ADMIN_SEED)) warnings.push("ALLOW_INITIAL_ADMIN_SEED is true; remove it after the first admin bootstrap.");
  if (String(env.OUTBOX_DISPATCHER_ENABLED).toLowerCase() === "false") warnings.push("OUTBOX_DISPATCHER_ENABLED is false; queued notifications and side effects will not run.");
  if (String(env.DIGITAL_RETRY_ENABLED).toLowerCase() === "disabled") warnings.push("DIGITAL_RETRY_ENABLED=disabled; stuck digital claims will not recover.");
  if (String(env.SOCIAL_MEDIA_WORKER_URL).startsWith("http://")) warnings.push("SOCIAL_MEDIA_WORKER_URL is not HTTPS.");

  return { errors, warnings };
}

/** Minimal dotenv parser: KEY=VALUE, # comments, optional surrounding quotes. */
export function parseEnvFile(text) {
  const env = {};
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(trimmed);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, "");
    }
    env[match[1]] = value;
  }
  return env;
}

export function runPreflight(env) {
  const { errors, warnings } = checkEnv(env);
  for (const warning of warnings) console.log(`WARN  ${warning}`);
  for (const error of errors) console.error(`ERROR ${error}`);
  if (!errors.length) console.log(`Preflight passed with ${warnings.length} warning(s).`);
  else console.error(`Preflight failed with ${errors.length} error(s) and ${warnings.length} warning(s).`);
  return errors.length ? 1 : 0;
}

function main() {
  const fileIndex = process.argv.indexOf("--file");
  if (fileIndex === -1) return runPreflight(process.env);
  const path = process.argv[fileIndex + 1];
  if (!path) {
    console.error("--file needs a path.");
    return 2;
  }
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    console.error(`Cannot read ${path}.`);
    return 2;
  }
  return runPreflight({ ...process.env, ...parseEnvFile(text) });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main());
}
