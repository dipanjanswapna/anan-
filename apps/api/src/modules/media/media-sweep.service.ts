import { BadRequestException, Inject, Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHash, createHmac } from "node:crypto";
import { mkdir, readdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import * as path from "node:path";
import { PrismaService } from "../../database/prisma.service";
import { supabaseStorageConfig, type MediaVisibility } from "../sellers/media-url";

export type { MediaVisibility };

/**
 * Media object orphan cleanup (KI-060).
 *
 * Every upload is written to storage and recorded in a table. When a product
 * image is replaced, a chat attachment is dropped or a CMS asset is deleted,
 * the row goes but the object stays in the bucket: the platform keeps paying
 * for it, and a "deleted" photo stays readable by its URL.
 *
 * The sweep lists storage, compares it with every media table, and removes
 * only objects that no row references any more. It refuses to touch an object
 * younger than the grace window, because an upload that is still in progress
 * has no row yet. It also refuses any key that could escape the bucket prefix,
 * and it runs as a dry run unless the caller (or the worker flag) says apply.
 */

export type StorageObject = { key: string; sizeBytes: number; lastModified: Date; visibility: MediaVisibility };

export type SweepResult = {
  scanned: number;
  orphans: number;
  deleted: number;
  failed: number;
  graceHours: number;
  dryRun: boolean;
  orphanKeys: string[];
};

const DEFAULT_GRACE_HOURS = 24;
const DEFAULT_LIMIT = 500;
const MAX_KEY_LENGTH = 512;

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const encodeKey = (key: string) => key.split("/").map(encodeURIComponent).join("/");
const hmac = (key: Buffer | string, value: string) => createHmac("sha256", key).update(value).digest();
const canonicalQuery = (values: Record<string, string>) =>
  Object.entries(values)
    .map(([key, value]) => [encodeURIComponent(key), encodeURIComponent(value)] as const)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");

function xmlText(body: string, tag: string): string | null {
  const match = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(body);
  if (!match) return null;
  return match[1]
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

@Injectable()
export class MediaSweepService {
  private readonly logger = new Logger(MediaSweepService.name);

  constructor(
    // Null only for object-driver use (put/get/delete) from modules that do
    // not import MediaModule; the sweep itself always runs with Prisma.
    // Explicit @Inject: the `| null` union erases design:type metadata, so
    // without it Nest cannot resolve this parameter and the API fails to boot.
    @Inject(PrismaService) private readonly prisma: PrismaService | null,
    private readonly config: ConfigService,
  ) {}

  private localRoot(): string {
    return path.resolve(this.config.get<string>("MEDIA_LOCAL_DIR") || path.resolve(process.cwd(), ".media"));
  }

  /**
   * S3/R2 config for one visibility. Private objects (chat, CMS, social
   * quarantine) go to PRIVATE_S3_BUCKET (endpoint PRIVATE_S3_ENDPOINT_URL,
   * falling back to S3_ENDPOINT_URL) when set; when unset they keep using
   * the shared AWS_S3_BUCKET exactly as before the split, so the current
   * Render env needs no change to keep working (KI-091). Credentials and
   * region are shared: scope the one R2/S3 token to both buckets.
   */
  private storage(visibility: MediaVisibility = "public") {
    const region = this.config.get<string>("AWS_REGION");
    const bucket =
      (visibility === "private" ? this.config.get<string>("PRIVATE_S3_BUCKET")?.trim() : undefined) ||
      this.config.get<string>("AWS_S3_BUCKET");
    const accessKeyId = this.config.get<string>("AWS_ACCESS_KEY_ID");
    const secretAccessKey = this.config.get<string>("AWS_SECRET_ACCESS_KEY");
    const sessionToken = this.config.get<string>("AWS_SESSION_TOKEN");
    if (!region || !bucket || !accessKeyId || !secretAccessKey) return null;
    const rawEndpoint = (
      (visibility === "private" ? this.config.get<string>("PRIVATE_S3_ENDPOINT_URL") : undefined) ||
      this.config.get<string>("S3_ENDPOINT_URL")
    )?.trim();
    const endpoint = rawEndpoint ? rawEndpoint.replace(/\/+$/, "") : null;
    const host = endpoint ? new URL(endpoint).host : `${bucket}.s3.${region}.amazonaws.com`;
    return { region, bucket, accessKeyId, secretAccessKey, sessionToken, host, endpoint };
  }

  /** True when private objects live somewhere other than the public bucket. */
  private privateBucketIsSeparate(): boolean {
    const priv = this.storage("private");
    const pub = this.storage("public");
    if (priv || pub) return Boolean(priv && (!pub || priv.bucket !== pub.bucket || priv.host !== pub.host));
    const privSupabase = supabaseStorageConfig("private");
    const pubSupabase = supabaseStorageConfig("public");
    return Boolean(privSupabase && pubSupabase && privSupabase.bucket !== pubSupabase.bucket);
  }

  private isSafeKey(key: string): boolean {
    if (!key || key.length > MAX_KEY_LENGTH) return false;
    if (key.startsWith("/") || key.includes("\\") || key.includes("..") || key.includes("\0")) return false;
    return key.split("/").every((part) => part.length > 0 && part !== ".");
  }

  private objectPath(cfg: NonNullable<ReturnType<MediaSweepService["storage"]>>, key: string) {
    return cfg.endpoint ? `/${cfg.bucket}/${encodeKey(key)}` : `/${encodeKey(key)}`;
  }

  private signingKey(secret: string, date: string, region: string) {
    return hmac(hmac(hmac(hmac("AWS4" + secret, date), region), "s3"), "aws4_request");
  }

  /** One signed S3 request (query-parameter signing, same scheme as the uploads). */
  private async signedFetch(
    method: "GET" | "DELETE",
    key: string | null,
    query: Record<string, string> = {},
    visibility: MediaVisibility = "public",
  ): Promise<Response> {
    const cfg = this.storage(visibility);
    if (!cfg) throw new BadRequestException("Media storage is not configured.");
    const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
    const dateStamp = amzDate.slice(0, 8);
    const scope = `${dateStamp}/${cfg.region}/s3/aws4_request`;
    const queryWithAuth = canonicalQuery({
      ...query,
      "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
      "X-Amz-Credential": `${cfg.accessKeyId}/${scope}`,
      "X-Amz-Date": amzDate,
      "X-Amz-Expires": "300",
      "X-Amz-SignedHeaders": "host",
      ...(cfg.sessionToken ? { "X-Amz-Security-Token": cfg.sessionToken } : {}),
    });
    const objectPath = key === null ? (cfg.endpoint ? `/${cfg.bucket}` : "/") : this.objectPath(cfg, key);
    const canonicalRequest = [method, objectPath, queryWithAuth, `host:${cfg.host}`, "host", "UNSIGNED-PAYLOAD"].join("\n");
    const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonicalRequest)].join("\n");
    const signature = createHmac("sha256", this.signingKey(cfg.secretAccessKey, dateStamp, cfg.region))
      .update(stringToSign)
      .digest("hex");
    return fetch(`https://${cfg.host}${objectPath}?${queryWithAuth}&X-Amz-Signature=${signature}`, {
      method,
      signal: AbortSignal.timeout(15_000),
    });
  }

  /** Supabase Storage list (recursive) for the orphan sweep. */
  private async listSupabase(supabase: { url: string; bucket: string; key: string }, prefix: string, out: StorageObject[], visibility: MediaVisibility = "public"): Promise<void> {
    const url = `${supabase.url}/storage/v1/object/list/${encodeURIComponent(supabase.bucket)}`;
    for (let offset = 0; offset < 100_000; offset += 1000) {
      const response = await fetch(url, {
        method: "POST",
        headers: { ...this.supabaseAuth(supabase.key), "content-type": "application/json" },
        body: JSON.stringify({ prefix, limit: 1000, offset, sortBy: { column: "name", order: "asc" } }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) throw new BadRequestException(`Storage listing failed with status ${response.status}.`);
      const rows = (await response.json().catch(() => [])) as Array<{ name?: string; id?: string | null; updated_at?: string; metadata?: { size?: number } | null }>;
      if (!Array.isArray(rows) || rows.length === 0) break;
      for (const row of rows) {
        if (!row.name) continue;
        if (row.id === null || row.id === undefined) {
          await this.listSupabase(supabase, `${prefix}${row.name}/`, out, visibility);
        } else {
          out.push({
            key: `${prefix}${row.name}`,
            sizeBytes: Number(row.metadata?.size ?? 0),
            lastModified: row.updated_at ? new Date(row.updated_at) : new Date(0),
            visibility,
          });
        }
      }
      if (rows.length < 1000) break;
    }
  }

  /**
   * Every object in storage, across BOTH buckets when the private split is
   * configured, each tagged with the bucket it was found in so the sweep
   * deletes an orphan from its own bucket and never touches a referenced
   * private object. S3 first, Supabase Storage second, local folder last.
   */
  async listObjects(prefix = ""): Promise<StorageObject[]> {
    const visibilities: MediaVisibility[] = this.privateBucketIsSeparate() ? ["public", "private"] : ["public"];
    if (!this.storage("public") && !this.storage("private")) {
      if (supabaseStorageConfig()) {
        const objects: StorageObject[] = [];
        for (const visibility of visibilities) {
          const supabase = supabaseStorageConfig(visibility);
          if (supabase) await this.listSupabase(supabase, prefix, objects, visibility);
        }
        return objects;
      }
      return this.listLocal(this.localRoot(), prefix);
    }
    const objects: StorageObject[] = [];
    for (const visibility of visibilities) {
      if (!this.storage(visibility)) continue;
      let token: string | null = null;
      for (let page = 0; page < 100; page += 1) {
        const response = await this.signedFetch("GET", null, {
          "list-type": "2",
          "max-keys": "1000",
          ...(prefix ? { prefix } : {}),
          ...(token ? { "continuation-token": token } : {}),
        }, visibility);
        if (!response.ok) throw new BadRequestException(`Storage listing failed with status ${response.status}.`);
        const body = await response.text();
        for (const block of body.match(/<Contents>[\s\S]*?<\/Contents>/g) ?? []) {
          const key = xmlText(block, "Key");
          if (!key) continue;
          const size = Number(xmlText(block, "Size") ?? "0");
          const modified = xmlText(block, "LastModified");
          objects.push({
            key,
            sizeBytes: Number.isFinite(size) ? size : 0,
            lastModified: modified ? new Date(modified) : new Date(0),
            visibility,
          });
        }
        const truncated = xmlText(body, "IsTruncated") === "true";
        token = truncated ? xmlText(body, "NextContinuationToken") : null;
        if (!token) break;
      }
    }
    return objects;
  }

  private async listLocal(root: string, prefix: string): Promise<StorageObject[]> {
    const result: StorageObject[] = [];
    const walk = async (directory: string) => {
      let entries;
      try {
        entries = await readdir(directory, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        const target = path.join(directory, entry.name);
        if (entry.isDirectory()) await walk(target);
        else if (entry.isFile()) {
          const info = await stat(target);
          result.push({ key: path.relative(root, target).split(path.sep).join("/"), sizeBytes: info.size, lastModified: info.mtime, visibility: "public" });
        }
      }
    };
    await walk(prefix ? path.join(root, prefix) : root);
    return result;
  }

  private supabaseAuth(key: string): Record<string, string> {
    return { apikey: key, authorization: `Bearer ${key}` };
  }

  /**
   * Upload bytes to object storage. Writes to local disk when no R2/S3 or
   * Supabase Storage is configured. Private callers (chat attachments, CMS
   * media) pass `visibility: "private"` plus
   * `cacheControl: "private, no-store"`: the object lands in the private
   * bucket when one is configured (KI-091), is never stamped with the
   * public immutable cache policy, and is read back through getObject
   * behind their own access check; no public URL is ever handed out.
   */
  async putObject(
    storageKey: string,
    body: Buffer,
    contentType: string,
    options: { cacheControl?: string; visibility?: MediaVisibility } = {},
  ): Promise<void> {
    if (!this.isSafeKey(storageKey)) throw new BadRequestException("Invalid media key.");
    const visibility = options.visibility ?? "public";
    if (!this.storage(visibility)) {
      const supabase = supabaseStorageConfig(visibility);
      if (supabase) {
        const url = `${supabase.url}/storage/v1/object/${encodeURIComponent(supabase.bucket)}/${encodeKey(storageKey)}`;
        const response = await fetch(url, {
          method: "POST",
          headers: {
            ...this.supabaseAuth(supabase.key),
            "content-type": contentType,
            "cache-control": options.cacheControl ?? "public, max-age=31536000, immutable",
            "x-upsert": "true",
          },
          body: body as any,
          signal: AbortSignal.timeout(30_000),
        });
        if (!response.ok) throw new Error(`Storage upload failed with status ${response.status}.`);
        return;
      }
      const root = this.localRoot();
      const target = path.resolve(root, storageKey);
      if (!target.startsWith(root + path.sep)) throw new BadRequestException("Invalid media key.");
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, body);
      return;
    }
    const cfg = this.storage(visibility)!;
    const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
    const dateStamp = amzDate.slice(0, 8);
    const scope = `${dateStamp}/${cfg.region}/s3/aws4_request`;
    const cacheControl = options.cacheControl;
    const canonicalHeaders = `${cacheControl ? `cache-control:${cacheControl}\n` : ""}content-type:${contentType}\nhost:${cfg.host}\nx-amz-content-sha256:UNSIGNED-PAYLOAD\nx-amz-date:${amzDate}\n${cfg.sessionToken ? `x-amz-security-token:${cfg.sessionToken}\n` : ""}`;
    const signedHeaders = `${cacheControl ? "cache-control;" : ""}content-type;host;x-amz-content-sha256;x-amz-date${cfg.sessionToken ? ";x-amz-security-token" : ""}`;
    const objectPath = this.objectPath(cfg, storageKey);
    const canonicalRequest = ["PUT", objectPath, "", canonicalHeaders, signedHeaders, "UNSIGNED-PAYLOAD"].join("\n");
    const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonicalRequest)].join("\n");
    const signature = createHmac("sha256", this.signingKey(cfg.secretAccessKey, dateStamp, cfg.region)).update(stringToSign).digest("hex");
    const authorization = `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
    const response = await fetch(`https://${cfg.host}${objectPath}`, {
      method: "PUT",
      headers: {
        Authorization: authorization,
        ...(cacheControl ? { "Cache-Control": cacheControl } : {}),
        "Content-Type": contentType,
        "x-amz-content-sha256": "UNSIGNED-PAYLOAD",
        "x-amz-date": amzDate,
        ...(cfg.sessionToken ? { "x-amz-security-token": cfg.sessionToken } : {}),
      },
      body: body as any,
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`Storage upload failed with status ${response.status}.`);
  }

  private localTarget(storageKey: string): string | null {
    const root = this.localRoot();
    const target = path.resolve(root, storageKey);
    return target.startsWith(root + path.sep) ? target : null;
  }

  private async readLocal(storageKey: string): Promise<Buffer | null> {
    const target = this.localTarget(storageKey);
    if (!target) return null;
    try {
      return await readFile(target);
    } catch {
      return null;
    }
  }

  /**
   * Read bytes back through the same driver putObject wrote with, using
   * server credentials (signed S3 GET / Supabase service key), never a
   * public URL. This is what keeps private objects (chat attachments, CMS
   * media) behind their caller's access check after they move off local
   * disk. Returns null for a missing or unsafe key; an upstream failure is
   * thrown. A private miss falls back to the public bucket (objects written
   * before the private-bucket split) and then to a legacy local file, so
   * enabling PRIVATE_S3_BUCKET never orphans existing uploads.
   */
  async getObject(storageKey: string, options: { visibility?: MediaVisibility } = {}): Promise<Buffer | null> {
    if (!this.isSafeKey(storageKey)) return null;
    const visibility = options.visibility ?? "public";
    const primary = await this.getFromBucket(storageKey, visibility);
    if (primary) return primary;
    if (visibility === "private" && this.privateBucketIsSeparate()) {
      const legacy = await this.getFromBucket(storageKey, "public");
      if (legacy) return legacy;
    }
    return this.readLocal(storageKey);
  }

  private async getFromBucket(storageKey: string, visibility: MediaVisibility): Promise<Buffer | null> {
    if (!this.storage(visibility)) {
      const supabase = supabaseStorageConfig(visibility);
      if (!supabase) return null;
      const url = `${supabase.url}/storage/v1/object/${encodeURIComponent(supabase.bucket)}/${encodeKey(storageKey)}`;
      const response = await fetch(url, {
        headers: this.supabaseAuth(supabase.key),
        signal: AbortSignal.timeout(30_000),
      });
      if (response.status === 404 || response.status === 400) return null;
      if (!response.ok) throw new Error(`Storage download failed with status ${response.status}.`);
      return Buffer.from(await response.arrayBuffer());
    }
    const response = await this.signedFetch("GET", storageKey, {}, visibility);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Storage download failed with status ${response.status}.`);
    return Buffer.from(await response.arrayBuffer());
  }

  /**
   * Remove one object. A missing object is a success; anything else is
   * thrown. A private delete also removes any pre-split copy from the
   * public bucket, so enabling the split cannot leave a private file
   * readable through the public bucket/domain.
   */
  async deleteObject(storageKey: string, options: { visibility?: MediaVisibility } = {}): Promise<void> {
    if (!this.isSafeKey(storageKey)) throw new BadRequestException("Invalid media key.");
    const visibility = options.visibility ?? "public";
    await this.deleteFromBucket(storageKey, visibility);
    if (visibility === "private" && this.privateBucketIsSeparate()) {
      await this.deleteFromBucket(storageKey, "public");
    }
    await this.deleteLocalCopy(storageKey);
  }

  private async deleteFromBucket(storageKey: string, visibility: MediaVisibility): Promise<void> {
    if (!this.storage(visibility)) {
      const supabase = supabaseStorageConfig(visibility);
      if (!supabase) return; // local copy removal happens in deleteObject
      const url = `${supabase.url}/storage/v1/object/${encodeURIComponent(supabase.bucket)}`;
      const response = await fetch(url, {
        method: "DELETE",
        headers: { ...this.supabaseAuth(supabase.key), "content-type": "application/json" },
        body: JSON.stringify({ prefixes: [storageKey] }),
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok && response.status !== 404) {
        throw new Error(`Storage delete failed with status ${response.status}.`);
      }
      return;
    }
    const response = await this.signedFetch("DELETE", storageKey, {}, visibility);
    if (!response.ok && response.status !== 404) {
      throw new Error(`Storage delete failed with status ${response.status}.`);
    }
  }

  /** Best-effort removal of a legacy local copy after a remote delete. */
  private async deleteLocalCopy(storageKey: string): Promise<void> {
    const target = this.localTarget(storageKey);
    if (target) await unlink(target).catch(() => undefined);
  }

  private db(): PrismaService {
    if (!this.prisma) throw new Error("Media sweep requires Prisma; this instance is object-driver only.");
    return this.prisma;
  }

  /** Every object key a row still points at. Nothing here may be deleted. */
  async referencedKeys(): Promise<Set<string>> {
    const prisma = this.db();
    const [productImages, stagedImages, socialMedia, chatAttachments, cmsAssets] = await Promise.all([
      prisma.productImage.findMany({ select: { storageKey: true } }),
      prisma.productMediaUpload.findMany({ select: { storageKey: true } }),
      prisma.socialMedia.findMany({ where: { storageKey: { not: null } }, select: { storageKey: true } }),
      prisma.chatAttachment.findMany({ select: { storageKey: true } }),
      prisma.cmsMediaAsset.findMany({ select: { storageKey: true } }),
    ]);
    const keys = new Set<string>();
    for (const row of [...productImages, ...stagedImages, ...socialMedia, ...chatAttachments, ...cmsAssets]) {
      if (row.storageKey) keys.add(row.storageKey);
    }
    return keys;
  }

  /**
   * One cleanup pass. Dry run unless `apply` is true: a wrong database read
   * must never turn into deleted product photos.
   */
  async sweep(options: { apply?: boolean; graceHours?: number; limit?: number } = {}): Promise<SweepResult> {
    const apply = options.apply === true;
    const configured = Number(this.config.get<string>("MEDIA_SWEEP_GRACE_HOURS"));
    const graceHours = Math.max(
      0,
      Number.isFinite(options.graceHours) && (options.graceHours as number) >= 0
        ? (options.graceHours as number)
        : Number.isFinite(configured) && configured >= 0
          ? configured
          : DEFAULT_GRACE_HOURS,
    );
    const limit = Math.max(1, Math.min(5_000, options.limit ?? DEFAULT_LIMIT));
    const cutoff = new Date(Date.now() - graceHours * 60 * 60 * 1000);

    // Abandoned pre-draft Media Studio uploads are dropped after 7 days, so
    // their stored files become sweepable orphans instead of staying forever.
    if (apply) {
      const staleCutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      const stale = await this.db().productMediaUpload.deleteMany({ where: { updatedAt: { lt: staleCutoff } } });
      if (stale.count > 0) this.logger.log(`Dropped ${stale.count} stale staged media row(s).`);
    }

    const [objects, referenced] = await Promise.all([this.listObjects(), this.referencedKeys()]);
    const orphans = objects
      .filter((object) => !referenced.has(object.key) && object.lastModified.getTime() < cutoff.getTime())
      .sort((a, b) => a.lastModified.getTime() - b.lastModified.getTime())
      .slice(0, limit);

    let deleted = 0;
    let failed = 0;
    if (apply) {
      for (const object of orphans) {
        try {
          await this.deleteObject(object.key, { visibility: object.visibility });
          deleted += 1;
          // Storage and the row list can disagree on purpose (for example a
          // key recorded only in a receipt). Delete is not repeated on the
          // next pass because the object is gone.
        } catch (error) {
          failed += 1;
          this.logger.warn(`Could not delete media object ${object.key}: ${error instanceof Error ? error.message : "unknown error"}`);
        }
      }
    }

    return {
      scanned: objects.length,
      orphans: orphans.length,
      deleted,
      failed,
      graceHours,
      dryRun: !apply,
      orphanKeys: orphans.map((object) => object.key),
    };
  }
}
