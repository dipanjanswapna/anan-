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

export function supabaseStorageConfig(): { url: string; bucket: string; key: string } | null {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/+$/, "");
  const bucket = process.env.SUPABASE_MEDIA_BUCKET?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || process.env.SUPABASE_SECRET_KEY?.trim();
  if (!url || !bucket || !key) return null;
  return { url, bucket, key };
}

const encodeKey = (storageKey: string) => storageKey.split("/").map(encodeURIComponent).join("/");

export function publicMediaUrl(storageKey: string): string {
  // Seed and CMS rows may hold an absolute CDN URL instead of an object key.
  // Returning it unchanged keeps remote demo imagery working without a bucket.
  if (/^https?:\/\//i.test(storageKey)) return storageKey;
  if (s3StorageConfigured()) {
    const bucket = process.env.AWS_S3_BUCKET;
    const region = process.env.AWS_REGION;
    const configured = (process.env.MEDIA_PUBLIC_BASE_URL || `https://${bucket}.s3.${region}.amazonaws.com`).replace(/\/$/, "");
    return `${configured}/${encodeKey(storageKey)}`;
  }
  const supabase = supabaseStorageConfig();
  if (supabase) return `${supabase.url}/storage/v1/object/public/${supabase.bucket}/${encodeKey(storageKey)}`;
  return `/api/media/${encodeKey(storageKey)}`;
}

export function mediaStorageIsLocal(): boolean {
  return !s3StorageConfigured() && !supabaseStorageConfig();
}
