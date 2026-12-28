import { BadRequestException, ConflictException, Injectable, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import * as path from "node:path";
import { PrismaService } from "../../database/prisma.service";
import { hasValidMediaSignature } from "./social-media-validation";
import { lockSessionForWrite, recheckSessionForWrite } from "../customers/customer-session";

const IMAGE_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const VIDEO_TYPES: Record<string, string> = { "video/mp4": "mp4", "video/webm": "webm" };
const IMAGE_LIMIT = 10 * 1024 * 1024;
const VIDEO_LIMIT = 100 * 1024 * 1024;
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const hmac = (key: Buffer | string, value: string) => createHmac("sha256", key).update(value).digest();
const encodeKey = (key: string) => key.split("/").map(encodeURIComponent).join("/");
const canonicalQuery = (values: Record<string, string>) => Object.entries(values)
  .map(([key, value]) => [encodeURIComponent(key), encodeURIComponent(value)] as const)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([key, value]) => key + "=" + value).join("&");

@Injectable()
export class SocialMediaStorageService {
  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {}

  isS3Configured(): boolean {
    // Quarantine uploads target the private bucket when split (KI-091), so
    // either bucket name satisfies the upload path; credentials are shared.
    return Boolean(this.config.get<string>("AWS_REGION") && (this.config.get<string>("PRIVATE_S3_BUCKET") || this.config.get<string>("AWS_S3_BUCKET")) && this.config.get<string>("AWS_ACCESS_KEY_ID") && this.config.get<string>("AWS_SECRET_ACCESS_KEY"));
  }

  /**
   * S3-compatible endpoint override. Cloudflare R2 uses the same SigV4
   * signing with region `auto`, e.g. S3_ENDPOINT_URL=
   * https://<ACCOUNT_ID>.r2.cloudflarestorage.com and AWS_REGION=auto.
   * Leave unset for real AWS S3 (virtual-hosted style).
   */
  private endpointUrl(visibility: "public" | "private" = "public"): string | null {
    const raw = (
      (visibility === "private" ? this.config.get<string>("PRIVATE_S3_ENDPOINT_URL") : undefined) ||
      this.config.get<string>("S3_ENDPOINT_URL")
    )?.trim();
    return raw ? raw.replace(/\/+$/, "") : null;
  }

  private localRoot() {
    return path.resolve(this.config.get<string>("MEDIA_LOCAL_DIR") || path.resolve(process.cwd(), ".media"));
  }

  /** Development driver: a compressed image is stored outside the public web root. */
  async saveLocalImage(creatorId: string, dataBase64: string, altText?: string) {
    const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(dataBase64.trim());
    if (!match) throw new BadRequestException("Use a JPEG, PNG or WebP image data URL.");
    const contentType = match[1];
    const buffer = Buffer.from(match[2].replace(/\s/g, ""), "base64");
    if (!buffer.length || buffer.length > IMAGE_LIMIT) throw new BadRequestException("Image must be between 1 byte and 10 MB after compression.");
    if (!hasValidMediaSignature("IMAGE", contentType, new Uint8Array(buffer.subarray(0, 16)))) {
      throw new BadRequestException("Image content does not match its declared type.");
    }
    const extension = contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg";
    const storageKey = `social/local/${creatorId}/${randomUUID()}.${extension}`;
    const target = path.resolve(this.localRoot(), storageKey);
    if (!target.startsWith(this.localRoot() + path.sep)) throw new BadRequestException("Invalid media path.");
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, buffer);
    return { storageKey, mediaType: "IMAGE" as const, contentType, sizeBytes: buffer.length, altText: altText?.trim() || null };
  }

  /** Development driver for short videos. Production keeps using the S3 quarantine + worker pipeline. */
  async saveLocalVideo(creatorId: string, dataBase64: string, altText?: string) {
    const match = /^data:(video\/(?:mp4|webm));base64,([A-Za-z0-9+/=\s]+)$/.exec(dataBase64.trim());
    if (!match) throw new BadRequestException("Use an MP4 or WebM video data URL.");
    const contentType = match[1];
    const buffer = Buffer.from(match[2].replace(/\s/g, ""), "base64");
    if (!buffer.length || buffer.length > 12 * 1024 * 1024) throw new BadRequestException("Local development videos must be 12 MB or smaller.");
    if (!hasValidMediaSignature("VIDEO", contentType, new Uint8Array(buffer.subarray(0, 16)))) {
      throw new BadRequestException("Video content does not match its declared type.");
    }
    const extension = contentType === "video/webm" ? "webm" : "mp4";
    const storageKey = `social/local/${creatorId}/${randomUUID()}.${extension}`;
    const target = path.resolve(this.localRoot(), storageKey);
    if (!target.startsWith(this.localRoot() + path.sep)) throw new BadRequestException("Invalid media path.");
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, buffer);
    return { storageKey, mediaType: "VIDEO" as const, contentType, sizeBytes: buffer.length, altText: altText?.trim() || null };
  }

  async readLocalMedia(storageKey: string): Promise<Buffer | null> {
    const root = this.localRoot();
    const target = path.resolve(root, storageKey);
    if (!target.startsWith(root + path.sep)) return null;
    try { return await readFile(target); } catch { return null; }
  }

  /**
   * Quarantine media is private: it signs against PRIVATE_S3_BUCKET when
   * the split is configured and falls back to the shared AWS_S3_BUCKET when
   * unset (current deployment unchanged). Approved media is promoted by the
   * worker into the public bucket; MEDIA_PUBLIC_BASE_URL stays public-only.
   */
  private storage(visibility: "public" | "private" = "private") {
    const region = this.config.get<string>("AWS_REGION");
    const bucket =
      (visibility === "private" ? this.config.get<string>("PRIVATE_S3_BUCKET")?.trim() : undefined) ||
      this.config.get<string>("AWS_S3_BUCKET");
    const accessKeyId = this.config.get<string>("AWS_ACCESS_KEY_ID");
    const secretAccessKey = this.config.get<string>("AWS_SECRET_ACCESS_KEY");
    const sessionToken = this.config.get<string>("AWS_SESSION_TOKEN");
    if (!region || !bucket || !accessKeyId || !secretAccessKey) throw new ServiceUnavailableException("Social media storage is not configured.");
    const endpoint = this.endpointUrl(visibility);
    const host = endpoint ? new URL(endpoint).host : `${bucket}.s3.${region}.amazonaws.com`;
    const publicBaseUrl = (this.config.get<string>("MEDIA_PUBLIC_BASE_URL") || `https://${host}`).replace(/\/$/, "");
    return { region, bucket, accessKeyId, secretAccessKey, sessionToken, host, endpoint, publicBaseUrl };
  }

  /** Path prefix for the bucket on an endpoint-style host (R2). AWS virtual-hosted style has none. */
  private objectPath(cfg: ReturnType<SocialMediaStorageService["storage"]>, storageKey: string): string {
    return cfg.endpoint ? `/${cfg.bucket}/${encodeKey(storageKey)}` : `/${encodeKey(storageKey)}`;
  }

  private async creator(authorization?: string) {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("Sign in to Creator Studio.");
    const session = await this.prisma.customerSession.findFirst({
      where: { tokenHash: sha256(match[1]), revokedAt: null, expiresAt: { gt: new Date() }, user: { isActive: true, role: { in: ["CUSTOMER", "SELLER"] } } },
      select: { id: true, userId: true, user: { select: { role: true } } },
    });
    if (!session) throw new UnauthorizedException("Your session has expired.");
    await this.prisma.customerSession.updateMany({ where: { id: session.id, revokedAt: null }, data: { lastUsedAt: new Date() } });
    const profile = await this.prisma.creatorProfile.findUnique({ where: { userId: session.userId }, select: { id: true } });
    if (!profile) throw new BadRequestException("Create your Creator Profile before uploading media.");
    // Carry the session (and the role the upfront check accepted) so the
    // upload writes below can re-check it behind the per-session lock.
    return { id: profile.id, sessionId: session.id, role: session.user.role };
  }

  private signingKey(secret: string, date: string, region: string) {
    return hmac(hmac(hmac(hmac("AWS4" + secret, date), region), "s3"), "aws4_request");
  }


  async createQuarantinePreviewUrl(storageKey: string) {
    const workerUrl = this.config.get<string>("SOCIAL_MEDIA_WORKER_URL");
    const workerToken = this.config.get<string>("SOCIAL_MEDIA_WORKER_TOKEN");
    if (!workerUrl || !workerToken || !storageKey.startsWith("social/quarantine/") || storageKey.includes("..")) {
      throw new ServiceUnavailableException("Private media preview is not configured.");
    }
    const extension = storageKey.slice(storageKey.lastIndexOf(".")).toLowerCase();
    const contentType = ({ ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".mp4": "video/mp4", ".webm": "video/webm" } as Record<string, string>)[extension];
    if (!contentType) throw new BadRequestException("Unsupported quarantine media type.");
    let response: Response;
    try {
      response = await fetch(workerUrl.replace(/\/$/, "") + "/preview", {
        method: "POST", headers: { "content-type": "application/json", "x-worker-token": workerToken },
        body: JSON.stringify({ storageKey, mediaType: contentType.startsWith("image/") ? "IMAGE" : "VIDEO", contentType }),
        signal: AbortSignal.timeout(8000),
      });
    } catch { throw new ServiceUnavailableException("Private media preview worker is unavailable."); }
    if (!response.ok) throw new ServiceUnavailableException("Could not create private media preview.");
    const result = await response.json() as { previewUrl?: string; expiresInSeconds?: number };
    try {
      const url = new URL(result.previewUrl ?? "");
      // Accept the configured S3/R2 endpoint host (path-style
      // /<bucket>/<key>) or an AWS virtual-hosted host (/<key>), for this
      // exact quarantine key only; any other host or key is refused.
      const endpoint = this.endpointUrl("private");
      const endpointHost = endpoint ? new URL(endpoint).host : null;
      const hostOk = endpointHost ? url.host === endpointHost : url.hostname.endsWith(".amazonaws.com");
      const encodedKey = encodeKey(storageKey);
      const buckets = [this.config.get<string>("PRIVATE_S3_BUCKET"), this.config.get<string>("AWS_S3_BUCKET")].filter(Boolean);
      const pathOk =
        url.pathname === `/${encodedKey}` || buckets.some((bucket) => url.pathname === `/${bucket}/${encodedKey}`);
      if (url.protocol !== "https:" || !hostOk || !pathOk || result.expiresInSeconds !== 60) throw new Error("invalid");
      return url.toString();
    } catch { throw new ServiceUnavailableException("Media worker returned an invalid preview URL."); }
  }

  async processQuarantinedMedia(storageKey: string, mediaType: "IMAGE" | "VIDEO") {
    const workerUrl = this.config.get<string>("SOCIAL_MEDIA_WORKER_URL");
    const workerToken = this.config.get<string>("SOCIAL_MEDIA_WORKER_TOKEN");
    const publicBaseUrl = this.config.get<string>("MEDIA_PUBLIC_BASE_URL");
    if (!workerUrl || !workerToken || !publicBaseUrl) throw new ServiceUnavailableException("Social media safety worker or approved media delivery is not configured.");
    if (!storageKey.startsWith("social/quarantine/") || storageKey.includes("..")) throw new BadRequestException("Invalid quarantine media key.");
    const contentTypeByExtension: Record<string, string> = { ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".mp4": "video/mp4", ".webm": "video/webm" };
    const extension = storageKey.slice(storageKey.lastIndexOf(".")).toLowerCase();
    const contentType = contentTypeByExtension[extension];
    if (!contentType || (mediaType === "IMAGE") !== contentType.startsWith("image/")) throw new BadRequestException("Media type and quarantine key do not match.");
    let response: Response;
    try {
      response = await fetch(workerUrl.replace(/\/$/, "") + "/process", {
        method: "POST", headers: { "content-type": "application/json", "x-worker-token": workerToken },
        body: JSON.stringify({ storageKey, mediaType, contentType }), signal: AbortSignal.timeout(300_000),
      });
    } catch { throw new ServiceUnavailableException("Social media processing worker is unavailable."); }
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new ConflictException(detail.slice(0, 300) || "Media failed safety processing.");
    }
    const result = await response.json() as { storageKey?: string; contentType?: string; sizeBytes?: number; sha256?: string; pipelineVersion?: string };
    if (!result.storageKey?.startsWith("social/approved/") || !["image/jpeg", "video/mp4"].includes(result.contentType ?? "") ||
      !Number.isInteger(result.sizeBytes) || (result.sizeBytes ?? 0) < 1 || !/^[a-f0-9]{64}$/.test(result.sha256 ?? "") ||
      result.pipelineVersion !== "anan-social-v1") throw new ServiceUnavailableException("Media worker returned an invalid processing receipt.");
    const base = publicBaseUrl.replace(/\/$/, "");
    return { mediaUrl: base + "/" + result.storageKey.split("/").map(encodeURIComponent).join("/"), receipt: result };
  }

  async prepare(authorization: string | undefined, input: { mediaType: "IMAGE" | "VIDEO"; contentType: string; sizeBytes: number }) {
    const creator = await this.creator(authorization);
    const allowed = input.mediaType === "IMAGE" ? IMAGE_TYPES : VIDEO_TYPES;
    const limit = input.mediaType === "IMAGE" ? IMAGE_LIMIT : VIDEO_LIMIT;
    if (!allowed[input.contentType] || !Number.isInteger(input.sizeBytes) || input.sizeBytes < 1 || input.sizeBytes > limit) {
      throw new BadRequestException(input.mediaType === "IMAGE" ? "Use JPEG, PNG or WebP up to 10 MB." : "Use MP4 or WebM up to 100 MB.");
    }
    if (!this.isS3Configured()) {
      if (input.mediaType === "VIDEO" && input.sizeBytes > 12 * 1024 * 1024) {
        throw new BadRequestException("Local development videos must be 12 MB or smaller. Configure S3 for longer videos.");
      }
      await recheckSessionForWrite(this.prisma, creator.sessionId, { role: creator.role });
      return { mode: "LOCAL" as const, storageKey: null, contentType: input.contentType, sizeBytes: input.sizeBytes, maxBytes: input.mediaType === "VIDEO" ? 12 * 1024 * 1024 : IMAGE_LIMIT, expiresInSeconds: 0 };
    }
    const cfg = this.storage();
    const storageKey = `social/quarantine/${creator.id}/${randomUUID()}.${allowed[input.contentType]}`;
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
    const dateStamp = amzDate.slice(0, 8);
    const scope = `${dateStamp}/${cfg.region}/s3/aws4_request`;
    const query = canonicalQuery({
      "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
      "X-Amz-Credential": `${cfg.accessKeyId}/${scope}`,
      "X-Amz-Date": amzDate,
      "X-Amz-Expires": "300",
      "X-Amz-SignedHeaders": "content-type;host",
      ...(cfg.sessionToken ? { "X-Amz-Security-Token": cfg.sessionToken } : {}),
    });
    // SigV4 canonical headers must not contain a trailing newline: the join below adds the required separator.
    // Bind Content-Type into the signature so a client cannot change the declared media type after URL issuance.
    const canonicalHeaders = `content-type:${input.contentType}\nhost:${cfg.host}`;
    const canonicalRequest = ["PUT", this.objectPath(cfg, storageKey), query, canonicalHeaders, "content-type;host", "UNSIGNED-PAYLOAD"].join("\n");
    const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonicalRequest)].join("\n");
    const signature = createHmac("sha256", this.signingKey(cfg.secretAccessKey, dateStamp, cfg.region)).update(stringToSign).digest("hex");
    // The signed upload URL is a write capability for the quarantine bucket:
    // re-check the session immediately before issuing it.
    await recheckSessionForWrite(this.prisma, creator.sessionId, { role: creator.role });
    return {
      mode: "S3" as const,
      storageKey,
      uploadUrl: `https://${cfg.host}${this.objectPath(cfg, storageKey)}?${query}&X-Amz-Signature=${signature}`,
      contentType: input.contentType,
      sizeBytes: input.sizeBytes,
      expiresInSeconds: 300,
      maxBytes: limit,
    };
  }

  async complete(authorization: string | undefined, input: { storageKey: string; mediaType: "IMAGE" | "VIDEO"; contentType: string; sizeBytes: number; caption?: string; productIds?: string[] }) {
    const creator = await this.creator(authorization);
    const allowed = input.mediaType === "IMAGE" ? IMAGE_TYPES : VIDEO_TYPES;
    const limit = input.mediaType === "IMAGE" ? IMAGE_LIMIT : VIDEO_LIMIT;
    const prefix = `social/quarantine/${creator.id}/`;
    if (!input.storageKey?.startsWith(prefix) || !/^[0-9a-f-]{36}\.(jpg|png|webp|mp4|webm)$/.test(input.storageKey.slice(prefix.length)) ||
      !allowed[input.contentType] || !input.storageKey.endsWith("." + allowed[input.contentType]) || !Number.isInteger(input.sizeBytes) || input.sizeBytes < 1 || input.sizeBytes > limit ||
      (input.caption?.length ?? 0) > 2000) throw new BadRequestException("Invalid uploaded media metadata.");
    const cfg = this.storage();
    // External storage verification: re-check immediately before it; the
    // draft-post transaction recording the outcome takes the guard below.
    await recheckSessionForWrite(this.prisma, creator.sessionId, { role: creator.role });
    let verified = await this.verifyUploadedObject(cfg, input, limit);
    if (!verified && cfg.bucket !== this.config.get<string>("AWS_S3_BUCKET")) {
      // Upload signed just before the private split was enabled may still
      // sit in the shared public bucket; verify there before refusing.
      verified = await this.verifyUploadedObject(this.storage("public"), input, limit);
    }
    if (!verified) throw new ConflictException("Uploaded media was not found in storage.");

    const productIds = [...new Set(input.productIds ?? [])];
    if (productIds.length > 5) throw new BadRequestException("A post can tag up to five products.");
    if (productIds.length) {
      const approved = await this.prisma.product.findMany({
        where: { id: { in: productIds }, status: "APPROVED", seller: { status: "APPROVED" }, category: { isActive: true } },
        select: { id: true },
      });
      if (approved.length !== productIds.length) throw new BadRequestException("Only currently approved ANAN products can be tagged.");
    }
    const mediaUrl = `${cfg.publicBaseUrl}/${encodeKey(input.storageKey)}`;
    return this.prisma.$transaction(async (tx) => {
      await lockSessionForWrite(tx, creator.sessionId, { role: creator.role });
      const post = await tx.socialPost.create({
        data: {
          creatorProfileId: creator.id, mediaType: input.mediaType, mediaUrl,
          caption: input.caption?.trim() || null, status: "DRAFT",
          ...(productIds.length ? { products: { create: productIds.map((productId) => ({ productId })) } } : {}),
          media: { create: { mediaType: input.mediaType, mediaUrl, storageKey: input.storageKey, sortOrder: 0, status: "READY" } },
        },
        select: { id: true, mediaType: true, mediaUrl: true, caption: true, status: true, createdAt: true,
          products: { select: { product: { select: { id: true, nameEn: true, slug: true } } } } },
      });
      return post;
    });
  }
  /** HEAD + signature-range verification in one bucket. False only for a missing object. */
  private async verifyUploadedObject(
    cfg: ReturnType<SocialMediaStorageService["storage"]>,
    input: { storageKey: string; mediaType: "IMAGE" | "VIDEO"; contentType: string; sizeBytes: number },
    limit: number,
  ): Promise<boolean> {
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = sha256("");
    // Do not append a newline here; the canonical-request join supplies exactly one header separator.
    const canonicalHeaders = `host:${cfg.host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}${cfg.sessionToken ? `\nx-amz-security-token:${cfg.sessionToken}` : ""}`;
    const signedHeaders = `host;x-amz-content-sha256;x-amz-date${cfg.sessionToken ? ";x-amz-security-token" : ""}`;
    const scope = `${dateStamp}/${cfg.region}/s3/aws4_request`;
    const sign = (method: string) => {
      const canonicalRequest = [method, this.objectPath(cfg, input.storageKey), "", canonicalHeaders, signedHeaders, payloadHash].join("\n");
      const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonicalRequest)].join("\n");
      const signature = createHmac("sha256", this.signingKey(cfg.secretAccessKey, dateStamp, cfg.region)).update(stringToSign).digest("hex");
      return `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
    };
    let response: Response;
    try {
      response = await fetch(`https://${cfg.host}${this.objectPath(cfg, input.storageKey)}`, {
        method: "HEAD",
        headers: { Authorization: sign("HEAD"), "x-amz-date": amzDate, "x-amz-content-sha256": payloadHash, ...(cfg.sessionToken ? { "x-amz-security-token": cfg.sessionToken } : {}) },
        signal: AbortSignal.timeout(8000),
      });
    } catch { throw new ServiceUnavailableException("Could not verify uploaded media in S3."); }
    if (response.status === 404) return false;
    if (!response.ok) throw new ConflictException("Uploaded media was not found in storage.");
    const actualType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    const actualSize = Number(response.headers.get("content-length"));
    if (actualType !== input.contentType || actualSize !== input.sizeBytes || actualSize > limit) throw new ConflictException("Uploaded media type or size does not match.");

    // HEAD metadata is not file validation. Fetch only the first 16 bytes and reject MIME/signature mismatches.
    let signatureResponse: Response;
    try {
      signatureResponse = await fetch(`https://${cfg.host}${this.objectPath(cfg, input.storageKey)}`, {
        method: "GET",
        headers: { Authorization: sign("GET"),
          "x-amz-date": amzDate, "x-amz-content-sha256": payloadHash, Range: "bytes=0-15",
          ...(cfg.sessionToken ? { "x-amz-security-token": cfg.sessionToken } : {}) },
        signal: AbortSignal.timeout(8000),
      });
    } catch { throw new ServiceUnavailableException("Could not inspect uploaded media content."); }
    if (signatureResponse.status !== 206 || !signatureResponse.headers.get("content-range")?.startsWith("bytes 0-")) {
      throw new ConflictException("Storage did not return the requested media signature range.");
    }
    const signatureBytes = new Uint8Array(await signatureResponse.arrayBuffer());
    if (!hasValidMediaSignature(input.mediaType, input.contentType, signatureBytes)) {
      throw new ConflictException("Uploaded file content does not match its declared media type.");
    }
    return true;
  }
}
