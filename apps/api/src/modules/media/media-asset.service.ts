import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../../database/prisma.service";
import { MediaSweepService } from "./media-sweep.service";
import { createHash, randomUUID } from "node:crypto";
import { open, unlink } from "node:fs/promises";
import * as path from "node:path";
import type { Request } from "express";
import { streamImageToFile, matchesImageSignature } from "../sellers/stream-image";
import { publicMediaUrl, mediaStorageIsLocal } from "../sellers/media-url";
import { extensionForUpload, normalizeContentType } from "./media-file-types";
import type { Prisma } from "@prisma/client";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import {
  lockAdminSessionForWrite,
  lockSellerSessionForWrite,
} from "../customers/customer-session";

/**
 * Actor whose session a media write re-checks inside its transaction
 * (KI-116). Admin routes pass the CATALOG_MANAGE actor resolved by the
 * controller; the seller store-logo upload resolves its approved-seller
 * actor from the bearer token in directUpload. Internal callers without a
 * route actor (replaceAsset composition) thread the same guard through.
 */
export type MediaWriteGuard =
  | { kind: "admin"; sessionId: string }
  | { kind: "seller"; sessionId: string };

/** Formats whose magic bytes are verified even in the any-file pipeline. */
const SIGNATURE_CHECKED_IMAGES = new Set(["image/jpeg", "image/png", "image/webp", "image/avif"]);
const MAX_BYTES = 10 * 1024 * 1024;

export type MediaAssetStatus = "ACTIVE" | "ARCHIVED" | "DELETED";

export type RegisterInput = {
  storageKey: string;
  contentType: string;
  sizeBytes: number;
  fileName: string;
  altText?: string | null;
  width?: number | null;
  height?: number | null;
  ownerType?: string | null;
  ownerId?: string | null;
};

@Injectable()
export class MediaAssetService {
  private readonly logger = new Logger(MediaAssetService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly sweep: MediaSweepService,
  ) {}

  private async guardWrite(tx: Prisma.TransactionClient, guard?: MediaWriteGuard): Promise<void> {
    if (!guard) return;
    if (guard.kind === "admin") {
      await lockAdminSessionForWrite(tx, guard.sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
    } else {
      await lockSellerSessionForWrite(tx, guard.sessionId);
    }
  }

  /**
   * Resolve the direct-upload actor from its bearer token. The two callers
   * already checked upfront (admin CATALOG_MANAGE in the media controller,
   * approved seller in the store service); this only identifies which
   * in-transaction guard matches, and refuses anyone else.
   */
  private async uploadGuard(authorization?: string): Promise<MediaWriteGuard> {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("A valid session is required.");
    const tokenHash = createHash("sha256").update(match[1]).digest("hex");
    const session = await this.prisma.customerSession.findFirst({
      where: {
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { isActive: true, role: { in: ["ADMIN", "STAFF", "SELLER"] } },
      },
      select: { id: true, user: { select: { role: true } } },
    });
    if (!session) throw new UnauthorizedException("Your session has expired. Please sign in again.");
    return session.user.role === "SELLER"
      ? { kind: "seller", sessionId: session.id }
      : { kind: "admin", sessionId: session.id };
  }

  async registerAsset(input: RegisterInput, guard?: MediaWriteGuard) {
    if (!input.storageKey || !input.contentType || !input.sizeBytes || !input.fileName) {
      throw new BadRequestException("Missing required fields.");
    }
    const contentType = normalizeContentType(input.contentType);
    if (input.sizeBytes < 1 || input.sizeBytes > MAX_BYTES) throw new BadRequestException("File size out of range.");
    if (input.altText && input.altText.length > 180) throw new BadRequestException("Alt text must be 180 characters or fewer.");
    const url = publicMediaUrl(input.storageKey);
    const asset = await this.prisma.$transaction(async (tx) => {
      await this.guardWrite(tx, guard);
      return tx.mediaAsset.create({
      data: {
        storageKey: input.storageKey,
        url,
        contentType,
        sizeBytes: input.sizeBytes,
        fileName: input.fileName,
        altText: input.altText || null,
        width: input.width ?? null,
        height: input.height ?? null,
        ownerType: input.ownerType ?? null,
        ownerId: input.ownerId ?? null,
        status: "ACTIVE",
      },
      });
    });
    return asset;
  }

  async directUpload(authorization: string | undefined, request: Request, ownerType?: string, ownerId?: string) {
    const guard = await this.uploadGuard(authorization);
    const rawContentType = request.headers["content-type"];
    const contentType = normalizeContentType(typeof rawContentType === "string" ? rawContentType : "");
    const rawAltText = typeof request.query?.altText === "string" ? (request.query.altText as string).trim() : "";
    if (rawAltText.length > 180) throw new ConflictException("Alt text must be 180 characters or fewer.");
    const rawFileName = typeof request.query?.fileName === "string" ? (request.query.fileName as string).trim() : "";
    const fileName = (rawFileName.split(/[\\/]/).pop() || "file").slice(0, 180);
    const altText = rawAltText || fileName;
    const storageKey = `media/${randomUUID()}.${extensionForUpload(contentType, fileName)}`;
    const root = path.resolve(process.env.MEDIA_LOCAL_DIR?.trim() || path.resolve(process.cwd(), ".media"));
    const target = path.resolve(root, storageKey);
    const sizeBytes = await streamImageToFile({ stream: request as any, target, contentType, maxBytes: MAX_BYTES, mode: "any" });
    // A file that claims to be JPEG/PNG/WebP/AVIF must still start with that
    // image's real magic bytes; other formats are accepted as they are.
    if (SIGNATURE_CHECKED_IMAGES.has(contentType)) {
      const handle = await open(target, "r").catch(() => null);
      const head = Buffer.alloc(32);
      const read = handle ? (await handle.read(head, 0, 32, 0)).bytesRead : 0;
      await handle?.close();
      if (!matchesImageSignature(head.subarray(0, read), contentType)) {
        await unlink(target).catch(() => undefined);
        throw new ConflictException("That file is not a valid JPEG, PNG, WebP or AVIF image.");
      }
    }
    // When R2/S3 is configured, upload to object storage and remove the temp file.
    if (!mediaStorageIsLocal()) {
      try {
        const { readFile } = await import("node:fs/promises");
        const buffer = await readFile(target);
        await this.sweep.putObject(storageKey, buffer, contentType);
        await unlink(target).catch(() => undefined);
      } catch (error) {
        await unlink(target).catch(() => undefined);
        throw error;
      }
    }
    try {
      return await this.registerAsset({ storageKey, contentType, sizeBytes, fileName, altText, ownerType: ownerType ?? null, ownerId: ownerId ?? null }, guard);
    } catch (error) {
      await unlink(target).catch(() => undefined);
      await this.sweep.deleteObject(storageKey).catch(() => undefined);
      throw error;
    }
  }

  async trackUsage(assetId: string, entityType: string, entityId: string, field: string, guard?: MediaWriteGuard) {
    await this.prisma.$transaction(async (tx) => {
      await this.guardWrite(tx, guard);
      await tx.mediaUsage.upsert({
        where: { assetId_entityType_entityId_field: { assetId, entityType, entityId, field } },
        create: { assetId, entityType, entityId, field },
        update: {},
      });
    });
  }

  async removeUsage(assetId: string, entityType: string, entityId: string, field: string, guard?: MediaWriteGuard) {
    await this.prisma.$transaction(async (tx) => {
      await this.guardWrite(tx, guard);
      await tx.mediaUsage.deleteMany({ where: { assetId, entityType, entityId, field } });
    });
  }

  async getUsage(assetId: string) {
    return this.prisma.mediaUsage.findMany({ where: { assetId } });
  }

  async listAssets(filter: { status?: string; ownerType?: string; ownerId?: string; search?: string; limit?: number }) {
    const where: Record<string, unknown> = {};
    if (filter.status) where.status = filter.status;
    if (filter.ownerType) where.ownerType = filter.ownerType;
    if (filter.ownerId) where.ownerId = filter.ownerId;
    if (filter.search) where.fileName = { contains: filter.search, mode: "insensitive" };
    return this.prisma.mediaAsset.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: Math.min(filter.limit ?? 50, 200),
      include: { usages: true, variants: true },
    });
  }

  async archive(id: string, guard?: MediaWriteGuard) {
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id } });
    if (!asset) throw new NotFoundException("Asset not found.");
    if (asset.status === "DELETED") throw new ConflictException("Asset already deleted.");
    return this.prisma.$transaction(async (tx) => {
      await this.guardWrite(tx, guard);
      return tx.mediaAsset.update({ where: { id }, data: { status: "ARCHIVED" } });
    });
  }

  async restore(id: string, guard?: MediaWriteGuard) {
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id } });
    if (!asset) throw new NotFoundException("Asset not found.");
    if (asset.status === "DELETED") throw new ConflictException("Cannot restore a permanently deleted asset.");
    return this.prisma.$transaction(async (tx) => {
      await this.guardWrite(tx, guard);
      return tx.mediaAsset.update({ where: { id }, data: { status: "ACTIVE" } });
    });
  }

  async permanentDelete(id: string, guard?: MediaWriteGuard) {
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id }, include: { usages: true, variants: true } });
    if (!asset) throw new NotFoundException("Asset not found.");
    if (asset.usages.length > 0) {
      throw new ConflictException(`Asset is still used in ${asset.usages.length} location(s). Remove usage first.`);
    }
    // Guard + DELETED mark commit together; the storage delete that follows
    // is external and best-effort with a cleanup-job fallback, so a revoke
    // after this point cannot resurrect the asset row.
    await this.prisma.$transaction(async (tx) => {
      await this.guardWrite(tx, guard);
      await tx.mediaAsset.update({ where: { id }, data: { status: "DELETED" } });
    });
    // Delete from storage (local or R2)
    try {
      await this.sweep.deleteObject(asset.storageKey);
      for (const v of asset.variants) await this.sweep.deleteObject(v.storageKey).catch(() => undefined);
      await this.prisma.mediaAsset.delete({ where: { id } });
    } catch (error) {
      // Create cleanup job for retry
      await this.prisma.mediaCleanupJob.create({
        data: { storageKey: asset.storageKey, status: "PENDING", lastError: error instanceof Error ? error.message.slice(0, 500) : "unknown" },
      });
      this.logger.warn(`R2 delete failed for ${asset.storageKey}; cleanup job created.`);
    }
    // CDN purge (best-effort)
    await this.purgeCdn(asset.storageKey);
    return { deleted: true, id };
  }

  async replaceAsset(oldId: string, newInput: RegisterInput, guard?: MediaWriteGuard) {
    const oldAsset = await this.prisma.mediaAsset.findUnique({ where: { id: oldId }, include: { usages: true } });
    if (!oldAsset) throw new NotFoundException("Old asset not found.");
    const newAsset = await this.registerAsset(newInput, guard);
    // Swap usage
    for (const u of oldAsset.usages) {
      await this.trackUsage(newAsset.id, u.entityType, u.entityId, u.field, guard);
      await this.removeUsage(oldId, u.entityType, u.entityId, u.field, guard);
    }
    // Delete old if unreferenced
    const remaining = await this.prisma.mediaUsage.count({ where: { assetId: oldId } });
    if (remaining === 0) {
      await this.permanentDelete(oldId, guard).catch(() => undefined);
    }
    return newAsset;
  }

  private async purgeCdn(storageKey: string) {
    const zoneId = process.env.CLOUDFLARE_ZONE_ID;
    const token = process.env.CLOUDFLARE_API_TOKEN;
    if (!zoneId || !token) return;
    const baseUrl = process.env.MEDIA_PUBLIC_BASE_URL || "";
    const url = baseUrl ? `${baseUrl}/${storageKey.split("/").map(encodeURIComponent).join("/")}` : null;
    if (!url) return;
    try {
      await fetch(`https://api.cloudflare.com/client/v4/zones/${zoneId}/purge_cache`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ files: [url] }),
      });
    } catch {
      this.logger.warn("CDN purge failed (non-fatal).");
    }
  }
}