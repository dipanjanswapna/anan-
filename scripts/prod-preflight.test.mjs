import { test } from "node:test";
import assert from "node:assert/strict";
import { checkEnv, parseEnvFile } from "./prod-preflight.mjs";

const good = {
  NODE_ENV: "production",
  OTP_PROVIDER: "bulksmsbd",
  OTP_HASH_SECRET: "0123456789abcdef0123456789abcdef",
  DATABASE_URL: "postgresql://u:p@db.example.com:5432/anan?schema=public&sslmode=require",
  DIRECT_URL: "postgresql://u:p@db.example.com:5432/anan?schema=public&sslmode=require",
  ANAN_PUBLIC_WEB_URL: "https://anan.example.com",
  ANAN_PUBLIC_API_URL: "https://api.anan.example.com/api/v1",
  CORS_ORIGINS: "https://anan.example.com",
  AWS_S3_BUCKET: "anan-media",
  AWS_REGION: "auto",
  AWS_ACCESS_KEY_ID: "key",
  AWS_SECRET_ACCESS_KEY: "secret",
  MEDIA_PUBLIC_BASE_URL: "https://media.anan.example.com",
  DIGITAL_CODE_SECRET: "a-long-digital-code-secret",
};

test("a complete production environment passes", () => {
  const { errors, warnings } = checkEnv(good);
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, []);
});

test("development switches are refused", () => {
  const { errors } = checkEnv({ ...good, NODE_ENV: "development", ANAN_DEMO_LOGIN: "true", OTP_PROVIDER: "mock" });
  assert.ok(errors.some((e) => e.includes("NODE_ENV")));
  assert.ok(errors.some((e) => e.includes("ANAN_DEMO_LOGIN")));
  assert.ok(errors.some((e) => e.includes("OTP_PROVIDER is mock")));
});

test("a local database and non-HTTPS URLs are refused", () => {
  const { errors } = checkEnv({
    ...good,
    DATABASE_URL: "postgresql://postgres@127.0.0.1:55438/postgres?schema=public",
    ANAN_PUBLIC_WEB_URL: "http://anan.example.com",
    CORS_ORIGINS: "https://anan.example.com,http://localhost:3000",
  });
  assert.ok(errors.some((e) => e.includes("points at this machine")));
  assert.ok(errors.some((e) => e.includes("ANAN_PUBLIC_WEB_URL")));
  assert.ok(errors.some((e) => e.includes("non-HTTPS origin")));
});

test("a wildcard CORS origin is refused", () => {
  const { errors } = checkEnv({ ...good, CORS_ORIGINS: "*" });
  assert.ok(errors.some((e) => e.includes("every origin")));
});

test("half-configured gateways and couriers are refused", () => {
  const { errors } = checkEnv({
    ...good,
    SSLCOMMERZ_STORE_ID: "store",
    STEADFAST_API_KEY: "key",
    COURIER_CREDENTIAL_SECRET: "",
    AWS_ACCESS_KEY_ID: "",
  });
  assert.ok(errors.some((e) => e.includes("SSLCommerz store")));
  assert.ok(errors.some((e) => e.includes("Steadfast webhook secret")));
  assert.ok(errors.some((e) => e.includes("COURIER_CREDENTIAL_SECRET")));
  assert.ok(errors.some((e) => e.includes("Object storage")));
});

test("local-only production media is refused even with a public base URL", () => {
  const { AWS_S3_BUCKET, AWS_REGION, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, ...rest } = good;
  const { errors } = checkEnv(rest); // MEDIA_PUBLIC_BASE_URL still set
  assert.ok(errors.some((e) => e.includes("local-only") && e.includes("AWS_S3_BUCKET")));
});

test("half-configured S3 (missing region) is refused and names the variable", () => {
  const { errors } = checkEnv({ ...good, AWS_REGION: "" });
  assert.ok(errors.some((e) => e.includes("local-only") && e.includes("AWS_REGION")));
});

test("Supabase Storage alone satisfies the media check", () => {
  const { AWS_S3_BUCKET, AWS_REGION, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, ...rest } = good;
  const { errors } = checkEnv({
    ...rest,
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_MEDIA_BUCKET: "media",
    SUPABASE_SERVICE_ROLE_KEY: "key",
  });
  assert.deepEqual(errors, []);
});

test("SSLCommerz live without credentials is refused", () => {
  const { errors } = checkEnv({ ...good, SSLCOMMERZ_IS_LIVE: "true" });
  assert.ok(errors.some((e) => e.includes("SSLCOMMERZ_IS_LIVE")));
});

test("risky but valid settings become warnings, not errors", () => {
  const { errors, warnings } = checkEnv({
    ...good,
    ALLOW_INITIAL_ADMIN_SEED: "true",
    OUTBOX_DISPATCHER_ENABLED: "false",
    DIGITAL_RETRY_ENABLED: "disabled",
    DIGITAL_CODE_SECRET: "",
  });
  assert.deepEqual(errors, []);
  assert.equal(warnings.length, 4);
});

test("the env file parser ignores comments and strips quotes", () => {
  const env = parseEnvFile(`
# production
NODE_ENV=production
CORS_ORIGINS="https://anan.example.com"
OTP_HASH_SECRET='abcdefghijklmnopqrstuvwxyz012345'
EMPTY=
WITH_COMMENT=value # trailing note
`);
  assert.equal(env.NODE_ENV, "production");
  assert.equal(env.CORS_ORIGINS, "https://anan.example.com");
  assert.equal(env.OTP_HASH_SECRET, "abcdefghijklmnopqrstuvwxyz012345");
  assert.equal(env.EMPTY, "");
  assert.equal(env.WITH_COMMENT, "value");
  assert.equal(env["# production"], undefined);
});
