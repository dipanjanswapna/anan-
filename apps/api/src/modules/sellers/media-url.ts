/**
 * Public URL and storage-driver helpers for media objects.
 *
 * Driver order:
 * 1. S3 / Cloudflare R2 when AWS_* credentials are set (MEDIA_PUBLIC_BASE_URL
 *    or the bucket host).
 * 2. Supabase Storage when SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (or
 *    SUPABASE_SECRET_KEY) and SUPABASE_MEDIA_BUCKET are set. Objects are served
 *    from the public bucket URL.
 * 3. Local development driver under MEDIA_LOCAL_DIR, served by the API at
 *    /media and proxied by the storefront at /api/media.
 */
export function s3StorageConfigured(): boolean {
  return Boolean(
    process.env.AWS_S3_BUCKET &&
      process.env.AWS_REGION &&
      process.env.AWS_ACCESS_KEY_ID &&
      process.env.AWS_SECRET_ACCESS_KEY,
  );
}

/** Public media may be served from a public bucket/domain; private media
 * (chat attachments, CMS assets, social quarantine) must never be. */
export type MediaVisibility = "public" | "private";

export function supabaseStorageConfig(
  visibility: MediaVisibility = "public",
): { url: string; bucket: string; key: string } | null {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/+$/, "");
  // Private split (KI-091): SUPABASE_PRIVATE_MEDIA_BUCKET when set, else the
  // shared bucket exactly as before, so existing deployments do not break.
  const bucket =
    (visibility === "private" ? process.env.SUPABASE_PRIVATE_MEDIA_BUCKET?.trim() : undefined) ||
    process.env.SUPABASE_MEDIA_BUCKET?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || process.env.SUPABASE_SECRET_KEY?.trim();
  if (!url || !bucket || !key) return null;
  return { url, bucket, key };
}

const encodeKey = (storageKey: string) => storageKey.split("/").map(encodeURIComponent).join("/");

export type S3ObjectLocation = {
  endpoint: string | null;
  origin: string;
  host: string;
  basePath: string;
  path: string;
  url: string;
};

/**
 * One S3/R2 object URL builder shared by media code. With S3_ENDPOINT_URL
 * (Cloudflare R2, MinIO) the path is style-style: <origin>/<bucket>/<key>.
 * Without it the URL keeps AWS virtual-hosted style. Throws on an invalid URL.
 */
export function s3ObjectLocation(
  bucket: string,
  region: string,
  endpointUrl: string | null | undefined,
  storageKey: string,
): S3ObjectLocation {
  const endpoint = endpointUrl?.trim().replace(/\/+$/, "") || null;
  const parsed = endpoint ? new URL(endpoint) : null;
  const host = parsed ? parsed.host : `${bucket}.s3.${region}.amazonaws.com`;
  const origin = parsed ? parsed.origin : `https://${host}`;
  const basePath = parsed ? `/${bucket}` : "";
  const path = `${basePath}/${encodeKey(storageKey)}`;
  return { endpoint, origin, host, basePath, path, url: `${origin}${path}` };
}

export function publicMediaUrl(storageKey: string): string {
  // Seed and CMS rows may hold an absolute CDN URL instead of an object key.
  // Returning it unchanged keeps remote demo imagery working without a bucket.
  if (/^https?:\/\//i.test(storageKey)) return storageKey;
  if (s3StorageConfigured()) {
    const configured = process.env.MEDIA_PUBLIC_BASE_URL?.trim().replace(/\/+$/, "");
    if (configured) return `${configured}/${encodeKey(storageKey)}`;
    // Never build a bucket.s3.<region>.amazonaws.com host when an R2/S3
    // compatible endpoint is configured: that host does not exist.
    return s3ObjectLocation(
      process.env.AWS_S3_BUCKET!,
      process.env.AWS_REGION!,
      process.env.S3_ENDPOINT_URL,
      storageKey,
    ).url;
  }
  const supabase = supabaseStorageConfig();
  if (supabase) return `${supabase.url}/storage/v1/object/public/${supabase.bucket}/${encodeKey(storageKey)}`;
  return `/api/media/${encodeKey(storageKey)}`;
}

export function mediaStorageIsLocal(): boolean {
  return !s3StorageConfigured() && !supabaseStorageConfig();
}
