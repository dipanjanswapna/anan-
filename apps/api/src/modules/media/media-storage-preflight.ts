/**
 * Production local-media preflight (KI-091, Cloudflare plan item 8).
 *
 * The shared object driver falls back to local disk (MEDIA_LOCAL_DIR) when no
 * S3/R2 or Supabase Storage config is present. On Render there is no
 * persistent disk, so production uploads in that state disappear on the next
 * deploy/restart. This check makes that state loud instead of silent:
 *
 * - Boot (main.ts) logs a structured ERROR when production would store media
 *   local-only, and refuses to start only when the owner opts in with
 *   MEDIA_STORAGE_STRICT=true. A hard refusal by default could crash the
 *   current production service if its env legitimately has no storage vars
 *   yet, so the default is warn + degrade, never crash.
 * - GET /health/ready stays 200 (it is the Render healthCheckPath; failing it
 *   would take the service down) but reports `degraded: true` and
 *   `dependencies.mediaStorage: "local_only_degraded"`.
 *
 * Driver detection mirrors media-url.ts exactly: S3/R2 needs AWS_S3_BUCKET +
 * AWS_REGION + AWS_ACCESS_KEY_ID + AWS_SECRET_ACCESS_KEY; Supabase needs
 * SUPABASE_URL + SUPABASE_MEDIA_BUCKET + SUPABASE_SERVICE_ROLE_KEY (or
 * SUPABASE_SECRET_KEY). MEDIA_PUBLIC_BASE_URL alone configures no driver.
 * Only variable NAMES are ever reported, never values.
 */

export type MediaStorageDriver = "s3" | "supabase" | "local";

export type MediaStoragePreflight = {
  driver: MediaStorageDriver;
  production: boolean;
  /** Production would store media on local disk only. */
  degraded: boolean;
  /** Owner opted into refusing to boot while degraded. */
  strict: boolean;
  /** Names of variables missing from a half-configured driver (names only). */
  missing: string[];
  message: string;
};

const S3_VARS = ["AWS_S3_BUCKET", "AWS_REGION", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"];
const SUPABASE_VARS = ["SUPABASE_URL", "SUPABASE_MEDIA_BUCKET"];

const filled = (env: NodeJS.ProcessEnv, key: string) =>
  typeof env[key] === "string" && env[key]!.trim().length > 0;
const truthy = (value: string | undefined) =>
  ["1", "true", "yes", "on"].includes(String(value ?? "").trim().toLowerCase());

export function evaluateMediaStorage(env: NodeJS.ProcessEnv): MediaStoragePreflight {
  const production = env.NODE_ENV === "production";
  const strict = truthy(env.MEDIA_STORAGE_STRICT);

  const s3Missing = S3_VARS.filter((key) => !filled(env, key));
  const supabaseKeyPresent =
    filled(env, "SUPABASE_SERVICE_ROLE_KEY") || filled(env, "SUPABASE_SECRET_KEY");
  const supabaseMissing = [
    ...SUPABASE_VARS.filter((key) => !filled(env, key)),
    ...(supabaseKeyPresent ? [] : ["SUPABASE_SERVICE_ROLE_KEY"]),
  ];

  if (s3Missing.length === 0) {
    return {
      driver: "s3",
      production,
      degraded: false,
      strict,
      missing: [],
      message: "Media storage driver: s3 (object storage configured).",
    };
  }
  if (supabaseMissing.length === 0) {
    return {
      driver: "supabase",
      production,
      degraded: false,
      strict,
      missing: [],
      message: "Media storage driver: supabase (object storage configured).",
    };
  }

  // Local fallback. Report the missing names of whichever driver the owner
  // appears to be configuring (some vars set); if neither is started, name
  // both complete sets so the fix is unambiguous.
  const s3Started = s3Missing.length < S3_VARS.length;
  const supabaseStarted = supabaseMissing.length < SUPABASE_VARS.length + 1;
  const missing = [
    ...(s3Started || !supabaseStarted ? s3Missing : []),
    ...(supabaseStarted || !s3Started ? supabaseMissing : []),
  ];
  const degraded = production;
  return {
    driver: "local",
    production,
    degraded,
    strict,
    missing,
    message: degraded
      ? `MEDIA STORAGE DEGRADED: NODE_ENV=production but no object storage driver is configured, so uploads are stored on local disk only and will be lost on deploy/restart (no persistent disk). Missing variable names: ${missing.join(", ")}. Configure S3/R2 (AWS_S3_BUCKET, AWS_REGION, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, optional S3_ENDPOINT_URL) or Supabase Storage (SUPABASE_URL, SUPABASE_MEDIA_BUCKET, SUPABASE_SERVICE_ROLE_KEY). Set MEDIA_STORAGE_STRICT=true to refuse boot in this state once storage is configured.`
      : "Media storage driver: local (development fallback; no object storage configured).",
  };
}
