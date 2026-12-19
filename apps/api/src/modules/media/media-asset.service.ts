import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../../database/prisma.service";
import { MediaSweepService } from "./media-sweep.service";

export type MediaAssetShape = {
  id: string;
  kind: string;
  storageKey: string;
  url: string;
  thumbnailUrl: string | null;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  altText: string | null;
  status: string;
  archivedAt: Date | null;
  ownerId: string | null;
  ownerType: string | null;
  createdAt: Date;
  updatedAt: Date;
};

const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
]);

const MAX_BYTES = 10 * 1024 * 1024;

@Injectable()
export class MediaAssetService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly sweep: MediaSweepService,
    @Optional() private readonly access: any,
  ) {}

  private publicBaseUrl(): string {
    const region = this.config.get<string>("AWS_REGION");
    const bucket = this.config.get<string>("AWS_S3_BUCKET");
    const host = bucket && region ? `${bucket}.s3.${region}.amazonaws.com` : "";
    return (this.config.get<string>("MEDIA_PUBLIC_BASE_URL") || `https://${host}`).replace(/\/$/, "");
  }

  async registerAsset(input: {
    storageKey: string;
    contentType: string;
    sizeBytes: number;
    fileName: string;
    altText?: string | null;
    width?: number | null;
    height?: number | null;
    ownerId?: string | null;
    ownerType?: string | null;
    kind?: string;
  }): Promise<MediaAssetShape> {
    if (!ALLOWED_IMAGE_TYPES.has(input.contentType)) {
      throw new BadRequestException("Use a JPEG, PNG, WebP or AVIF image.");
    }
    if (!Number.isInteger(input.sizeBytes) || input.sizeBytes < 1 || input.sizeBytes > MAX_BYTES) {
      throw new BadRequestException("Image must be between 1 byte and 10 MB.");
    }
    const url = `${this.publicBaseUrl()}/${input.storageKey.split("/").map(encodeURIComponent).join("/")}`;
    const row = await this.prisma.mediaAsset.create({
      data: {
        kind: input.kind ?? "IMAGE",
        storageKey: input.storageKey,
        url,
        fileName: input.fileName,
        contentType: input.contentType,
        sizeBytes: input.sizeBytes,
        width: input.width ?? null,
        height: input.height ?? null,
        altText: input.altText ?? null,
        ownerId: input.ownerId ?? null,
        ownerType: input.ownerType ?? null,
      },
    });
    return row as MediaAssetShape;
  }

  async trackUsage(assetId: string, entityType: string, entityId: string, field: string): Promise<void> {
    await this.prisma.mediaUsage.upsert({
      where: { assetId_entityType_entityId_field: { assetId, entityType, entityId, field } },
      create: { assetId, entityType, entityId, field },
      update: {},
    });
  }

  async removeUsage(assetId: string, entityType: string, entityId: string, field: string): Promise<void> {
    await this.prisma.mediaUsage.deleteMany({
      where: { assetId, entityType, entityId, field },
    });
  }

  async getUsage(assetId: string): Promise<{ id: string; entityType: string; entityId: string; field: string; createdAt: Date }[]> {
    return this.prisma.mediaUsage.findMany({
      where: { assetId },
      select: { id: true, entityType: true, entityId: true, field: true, createdAt: true },
      orderBy: { createdAt: "desc" },
    });
  }

  async listAssets(filter?: { status?: string; ownerType?: string; ownerId?: string; search?: string; limit?: number }): Promise<MediaAssetShape[]> {
    const where: Record<string, unknown> = {};
    if (filter?.status) where.status = filter.status;
    if (filter?.ownerType) where.ownerType = filter.ownerType;
    if (filter?.ownerId) where.ownerId = filter.ownerId;
    if (filter?.search) {
      where.OR = [
        { fileName: { contains: filter.search, mode: "insensitive" } },
        { altText: { contains: filter.search, mode: "insensitive" } },
        { storageKey: { contains: filter.search, mode: "insensitive" } },
      ];
    }
    const rows = await this.prisma.mediaAsset.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: Math.min(filter?.limit ?? 100, 500),
      include: { usages: true, variants: true },
    });
    return rows as unknown as MediaAssetShape[];
  }

  async archive(assetId: string): Promise<MediaAssetShape> {
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id: assetId } });
    if (!asset) throw new NotFoundException("Media asset not found.");
    if (asset.status === "ARCHIVED") return asset as MediaAssetShape;
    if (asset.status === "DELETED") throw new ConflictException("Deleted assets cannot be archived.");
    const updated = await this.prisma.mediaAsset.update({
      where: { id: assetId },
      data: { status: "ARCHIVED", archivedAt: new Date() },
    });
    return updated as MediaAssetShape;
  }

  async restore(assetId: string): Promise<MediaAssetShape> {
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id: assetId } });
    if (!asset) throw new NotFoundException("Media asset not found.");
    if (asset.status === "ACTIVE") return asset as MediaAssetShape;
    if (asset.status === "DELETED") throw new ConflictException("Deleted assets cannot be restored.");
    const updated = await this.prisma.mediaAsset.update({
      where: { id: assetId },
      data: { status: "ACTIVE", archivedAt: null },
    });
    return updated as MediaAssetShape;
  }

  async permanentDelete(assetId: string): Promise<{ deleted: boolean; queued: boolean; usageCount: number }> {
    const asset = await this.prisma.mediaAsset.findUnique({
      where: { id: assetId },
      include: { usages: true, variants: true },
    });
    if (!asset) throw new NotFoundException("Media asset not found.");
    if (asset.usages.length > 0) {
      throw new ConflictException(
        `Asset is still used in ${asset.usages.length} place(s). Remove usage first.`,
      );
    }
    // Mark as DELETED immediately so it can't be reused.
    await this.prisma.mediaAsset.update({
      where: { id: assetId },
      data: { status: "DELETED", deletedAt: new Date() },
    });

    // Collect all storage keys (original + variants).
    const keys = [asset.storageKey, ...asset.variants.map((v) => v.storageKey)];

    // Attempt R2 cleanup.
    let failed = false;
    for (const key of keys) {
      try {
        await this.sweep.deleteObject(key);
      } catch {
        failed = true;
      }
    }

    if (failed) {
      // Queue cleanup jobs for retry; keep the DB record.
      for (const key of keys) {
        await this.prisma.mediaCleanupJob.create({
          data: { assetId, storageKey: key, status: "PENDING" },
        });
      }
      return { deleted: false, queued: true, usageCount: 0 };
    }

    // Purge CDN cache (best effort).
    await this.purgeCdn(keys).catch(() => undefined);

    // Remove DB record.
    await this.prisma.mediaAsset.delete({ where: { id: assetId } });
    return { deleted: true, queued: false, usageCount: 0 };
  }

  async replaceAsset(input: {
    oldAssetId: string;
    newStorageKey: string;
    newContentType: string;
    newSizeBytes: number;
    newFileName: string;
    entityType: string;
    entityId: string;
    field: string;
    altText?: string | null;
  }): Promise<{ asset: MediaAssetShape; oldDeleted: boolean }> {
    // Register new asset.
    const newAsset = await this.registerAsset({
      storageKey: input.newStorageKey,
      contentType: input.newContentType,
      sizeBytes: input.newSizeBytes,
      fileName: input.newFileName,
      altText: input.altText,
    });

    // Swap usage: remove old, add new.
    const oldAsset = await this.prisma.mediaAsset.findUnique({
      where: { id: input.oldAssetId },
      include: { usages: true },
    });
    if (oldAsset) {
      await this.removeUsage(input.oldAssetId, input.entityType, input.entityId, input.field);
    }
    await this.trackUsage(newAsset.id, input.entityType, input.entityId, input.field);

    // Delete old asset if no longer referenced anywhere.
    let oldDeleted = false;
    if (oldAsset) {
      const remainingUsage = await this.prisma.mediaUsage.count({ where: { assetId: oldAsset.id } });
      if (remainingUsage === 0) {
        const result = await this.permanentDelete(oldAsset.id);
        oldDeleted = result.deleted;
      }
    }

    return { asset: newAsset, oldDeleted };
  }

  private async purgeCdn(keys: string[]): Promise<void> {
    const zoneId = this.config.get<string>("CLOUDFLARE_ZONE_ID");
    const apiToken = this.config.get<string>("CLOUDFLARE_API_TOKEN");
    if (!zoneId || !apiToken) return;
    const baseUrl = this.publicBaseUrl();
    const urls = keys.map((k) => `${baseUrl}/${k.split("/").map(encodeURIComponent).join("/")}`);
    await fetch(`https://api.cloudflare.com/client/v4/zones/${zoneId}/purge_cache`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ files: urls }),
      signal: AbortSignal.timeout(10_000),
    });
  }
}
