import { BadRequestException, Injectable, Optional } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHash, randomUUID } from "node:crypto";
import { hasValidMediaSignature } from "../social-studio/social-media-validation";
import { extensionForUpload, normalizeContentType } from "../media/media-file-types";
import { MediaSweepService } from "../media/media-sweep.service";

export type CmsStoredMedia = {
  kind: "IMAGE" | "VIDEO" | "DOCUMENT";
  storageKey: string;
  contentType: string;
  sizeBytes: number;
  checksum: string;
};

const SIGNATURE_IMAGES = new Set(["image/jpeg", "image/png", "image/webp"]);
const VIDEO_EXTENSIONS = new Set(["video/mp4", "video/webm"]);
const IMAGE_LIMIT = 10 * 1024 * 1024;
/** Base64 uploads are capped by the 16 MB JSON body limit, so keep video small. */
const VIDEO_LIMIT = 12 * 1024 * 1024;
const DOCUMENT_LIMIT = 10 * 1024 * 1024;
const SVG_LIMIT = 512 * 1024;

function safeFileName(value: string): string {
  const base = value.split(/[\\/]/).pop() ?? "file";
  return base.replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "file";
}

/**
 * SVG can carry script when opened as a document. CMS accepts it only after
 * removing script/event-handler payloads, and serves it with a locked-down CSP.
 */
function sanitizeSvg(buffer: Buffer): Buffer {
  const source = buffer.toString("utf8");
  if (!/^\s*<svg[\s>]/i.test(source)) throw new BadRequestException("The SVG file is not valid.");
  const cleaned = source
    .replace(/<\s*(script|foreignObject|iframe|object|embed)[\s\S]*?<\s*\/\s*\1\s*>/gi, "")
    .replace(/<\s*(script|foreignObject|iframe|object|embed)[^>]*\/?>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|xlink:href)\s*=\s*("|')\s*javascript:[^"']*\2/gi, "");
  if (/<\s*script|javascript:|on[a-z]+\s*=/i.test(cleaned)) throw new BadRequestException("The SVG file contains unsafe content.");
  return Buffer.from(cleaned, "utf8");
}

/**
 * CMS media bytes go through the shared MediaSweepService object driver
 * (local disk in development, Supabase Storage or S3/R2 when configured),
 * the same driver seller/store and admin direct uploads use, so CMS files
 * survive a Render deploy/restart instead of living only on local disk
 * (KI-091). No public URL is minted here: CmsService stores
 * `/api/cms/media/<id>` and readPublicMedia serves bytes only for APPROVED
 * assets, so a PENDING/REJECTED upload stays unserved even though the
 * object itself is durable. All CMS objects are private-visibility: they
 * land in PRIVATE_S3_BUCKET / SUPABASE_PRIVATE_MEDIA_BUCKET when the
 * private split is configured (KI-091), never in the public bucket.
 */
@Injectable()
export class CmsMediaStorageService {
  constructor(
    private readonly config: ConfigService,
    @Optional() private readonly sweep?: MediaSweepService,
  ) {}

  private driver(): MediaSweepService {
    // CmsModule does not import MediaModule; the driver is stateless apart
    // from config, so build it directly when Nest has not injected one.
    return this.sweep ?? new MediaSweepService(null, this.config);
  }

  async save(input: { fileName?: string; dataUrl?: string }): Promise<CmsStoredMedia> {
    const match = /^data:([a-z0-9.+/-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec((input.dataUrl ?? "").trim());
    if (!match) throw new BadRequestException("Upload a file as a base64 data URL.");
    const contentType = normalizeContentType(match[1]);
    const extension = extensionForUpload(contentType, input.fileName);
    let buffer: Buffer = Buffer.from(match[2].replace(/\s/g, ""), "base64");
    if (!buffer.length) throw new BadRequestException("The uploaded file is empty.");

    let kind: CmsStoredMedia["kind"];
    if (contentType === "image/svg+xml") {
      kind = "IMAGE";
      if (buffer.length > SVG_LIMIT) throw new BadRequestException("SVG files must be 512 KB or smaller.");
      buffer = sanitizeSvg(buffer);
    } else if (contentType.startsWith("image/")) {
      kind = "IMAGE";
      if (buffer.length > IMAGE_LIMIT) throw new BadRequestException("Images must be 10 MB or smaller.");
      if (SIGNATURE_IMAGES.has(contentType) && !hasValidMediaSignature("IMAGE", contentType, new Uint8Array(buffer.subarray(0, 16)))) {
        throw new BadRequestException("Image content does not match its declared type.");
      }
    } else if (VIDEO_EXTENSIONS.has(contentType)) {
      kind = "VIDEO";
      if (buffer.length > VIDEO_LIMIT) throw new BadRequestException("Videos must be 12 MB or smaller.");
      if (!hasValidMediaSignature("VIDEO", contentType, new Uint8Array(buffer.subarray(0, 16)))) {
        throw new BadRequestException("Video content does not match its declared type.");
      }
    } else if (contentType === "application/pdf") {
      kind = "DOCUMENT";
      if (buffer.length > DOCUMENT_LIMIT) throw new BadRequestException("Files must be 10 MB or smaller.");
      if (buffer.subarray(0, 5).toString("latin1") !== "%PDF-") throw new BadRequestException("PDF content does not match its declared type.");
    } else {
      // Any other file format is stored as a document (audio, Office, ZIP, text, code, ...).
      kind = "DOCUMENT";
      if (buffer.length > DOCUMENT_LIMIT) throw new BadRequestException("Files must be 10 MB or smaller.");
    }

    const bucket = kind === "IMAGE" ? "images" : kind === "VIDEO" ? "videos" : "documents";
    const storageKey = `cms/${bucket}/${randomUUID()}.${extension}`;
    await this.driver().putObject(storageKey, buffer, contentType, { cacheControl: "private, no-store", visibility: "private" });
    return {
      kind,
      storageKey,
      contentType,
      sizeBytes: buffer.length,
      checksum: createHash("sha256").update(buffer).digest("hex"),
    };
  }

  async read(storageKey: string): Promise<Buffer | null> {
    try {
      return await this.driver().getObject(storageKey, { visibility: "private" });
    } catch {
      return null;
    }
  }

  async remove(storageKey: string): Promise<void> {
    try {
      await this.driver().deleteObject(storageKey, { visibility: "private" });
    } catch {
      // The database row is the source of truth; a missing file is already gone.
    }
  }

  originalName(fileName?: string): string {
    return safeFileName(fileName ?? "upload");
  }
}
