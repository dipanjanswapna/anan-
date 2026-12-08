/**
 * Public URL for a stored media object.
 *
 * S3 mode uses the configured bucket host. The local dev driver (no AWS
 * credentials) writes bytes under MEDIA_LOCAL_DIR and serves them from the API's
 * /media route; the storefront proxies that path at /api/media, so relative URLs
 * keep working on every origin (including a preview hostname).
 */
export function publicMediaUrl(storageKey: string): string {
  // Seed and CMS rows may hold an absolute CDN URL instead of an object key.
  // Returning it unchanged keeps remote demo imagery working without a bucket.
  if (/^https?:\/\//i.test(storageKey)) return storageKey;
  const bucket = process.env.AWS_S3_BUCKET;
  const region = process.env.AWS_REGION;
  const configured = (process.env.MEDIA_PUBLIC_BASE_URL || (bucket && region ? `https://${bucket}.s3.${region}.amazonaws.com` : "")).replace(/\/$/, "");
  const encoded = storageKey.split("/").map(encodeURIComponent).join("/");
  return configured ? `${configured}/${encoded}` : `/api/media/${encoded}`;
}

export function mediaStorageIsLocal(): boolean {
  const bucket = process.env.AWS_S3_BUCKET;
  const region = process.env.AWS_REGION;
  const accessKey = process.env.AWS_ACCESS_KEY_ID;
  const secret = process.env.AWS_SECRET_ACCESS_KEY;
  return !(bucket && region && accessKey && secret);
}
