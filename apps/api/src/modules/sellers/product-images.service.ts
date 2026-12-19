import { AdminAccessService } from "../auth/admin-access.service";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Optional,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { readFile, unlink } from "node:fs/promises";
import * as path from "node:path";
import type { Request } from "express";
import { PrismaService } from "../../database/prisma.service";
import { mediaStorageIsLocal, s3StorageConfigured, publicMediaUrl } from "./media-url";
import { streamImageToFile } from "./stream-image";
import { MediaSweepService } from "../media/media-sweep.service";

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/avif"]);
const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
};

export function localMediaRoot(): string {
  return process.env.MEDIA_LOCAL_DIR?.trim() || path.resolve(process.cwd(), ".media");
}

export async function readLocalMedia(storageKey: string): Promise<Buffer | null> {
  const root = path.resolve(localMediaRoot());
  const target = path.resolve(root, storageKey);
  if (!target.startsWith(root + path.sep)) return null;
  try {
    return await readFile(target);
  } catch {
    return null;
  }
}

function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}
function hmac(key: Buffer | string, value: string) {
  return createHmac("sha256", key).update(value).digest();
}
function encodeKey(key: string) {
  return key.split("/").map(encodeURIComponent).join("/");
}
function canonicalQuery(values: Record<string, string>) {
  return Object.entries(values)
    .map(([key, value]) => [encodeURIComponent(key), encodeURIComponent(value)] as const)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => key + "=" + value)
    .join("&");
}

@Injectable()
export class ProductImagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Optional() private readonly access?: AdminAccessService,
    @Optional() private readonly sweep?: MediaSweepService,
  ) {}

private adminAccess(): AdminAccessService {
    return this.access ?? new AdminAccessService(this.prisma);
  }


  private storageConfig() {
    const region = this.config.get<string>("AWS_REGION");
    const bucket = this.config.get<string>("AWS_S3_BUCKET");
    const accessKeyId = this.config.get<string>("AWS_ACCESS_KEY_ID");
    const secretAccessKey = this.config.get<string>("AWS_SECRET_ACCESS_KEY");
    const sessionToken = this.config.get<string>("AWS_SESSION_TOKEN");
    if (!region || !bucket || !accessKeyId || !secretAccessKey) {
      throw new ServiceUnavailableException("Product image storage is not configured. Set the AWS S3 media environment variables.");
    }
    const host = `${bucket}.s3.${region}.amazonaws.com`;
    const publicBaseUrl = (this.config.get<string>("MEDIA_PUBLIC_BASE_URL") || `https://${host}`).replace(/\/$/, "");
    return { region, bucket, accessKeyId, secretAccessKey, sessionToken, host, publicBaseUrl };
  }

  private async sellerContext(authorization?: string) {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("An approved seller session is required.");
    const tokenHash = sha256(match[1]);
    const session = await this.prisma.customerSession.findFirst({
      where: {
        tokenHash, revokedAt: null, expiresAt: { gt: new Date() },
        user: { role: "SELLER", isActive: true, sellerProfile: { is: { status: "APPROVED" } } },
      },
      select: { id: true, user: { select: { sellerProfile: { select: { id: true } } } } },
    });
    const seller = session?.user.sellerProfile;
    if (!seller) throw new UnauthorizedException("An approved seller session is required.");
    await this.prisma.customerSession.updateMany({ where: { id: session.id, revokedAt: null }, data: { lastUsedAt: new Date() } });
    return seller;
  }

  private async adminContext(authorization?: string) {
    const actor = await this.adminAccess().require(authorization, ADMIN_PERMISSIONS.CATALOG_MANAGE);
    return { userId: actor.id };
  }

  private signKey(secret: string, date: string, region: string) {
    const dateKey = hmac("AWS4" + secret, date);
    const regionKey = hmac(dateKey, region);
    const serviceKey = hmac(regionKey, "s3");
    return hmac(serviceKey, "aws4_request");
  }

  private createUploadUrl(storageKey: string, contentType: string) {
    const cfg = this.storageConfig();
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
    const dateStamp = amzDate.slice(0, 8);
    const scope = `${dateStamp}/${cfg.region}/s3/aws4_request`;
    const query = canonicalQuery({
      "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
      "X-Amz-Credential": `${cfg.accessKeyId}/${scope}`,
      "X-Amz-Date": amzDate,
      "X-Amz-Expires": "300",
      "X-Amz-SignedHeaders": "host",
      ...(cfg.sessionToken ? { "X-Amz-Security-Token": cfg.sessionToken } : {}),
    });
    const canonicalRequest = ["PUT", `/${encodeKey(storageKey)}`, query, `host:${cfg.host}\n`, "host", "UNSIGNED-PAYLOAD"].join("\n");
    const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonicalRequest)].join("\n");
    const signature = createHmac("sha256", this.signKey(cfg.secretAccessKey, dateStamp, cfg.region)).update(stringToSign).digest("hex");
    return {
      uploadUrl: `https://${cfg.host}/${encodeKey(storageKey)}?${query}&X-Amz-Signature=${signature}`,
      expiresInSeconds: 300,
      publicUrl: `${cfg.publicBaseUrl}/${encodeKey(storageKey)}`,
    };
  }

  private async verifyUploadedObject(storageKey: string, expectedType: string, expectedSize: number) {
    const cfg = this.storageConfig();
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = sha256("");
    const canonicalHeaders = `host:${cfg.host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n${cfg.sessionToken ? `x-amz-security-token:${cfg.sessionToken}\n` : ""}`;
    const signedHeaders = `host;x-amz-content-sha256;x-amz-date${cfg.sessionToken ? ";x-amz-security-token" : ""}`;
    const canonicalRequest = ["HEAD", `/${encodeKey(storageKey)}`, "", canonicalHeaders, signedHeaders, payloadHash].join("\n");
    const scope = `${dateStamp}/${cfg.region}/s3/aws4_request`;
    const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonicalRequest)].join("\n");
    const signature = createHmac("sha256", this.signKey(cfg.secretAccessKey, dateStamp, cfg.region)).update(stringToSign).digest("hex");
    const authorization = `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
    let response: Response;
    try {
      response = await fetch(`https://${cfg.host}/${encodeKey(storageKey)}`, {
        method: "HEAD",
        headers: { Authorization: authorization, "x-amz-date": amzDate, "x-amz-content-sha256": payloadHash, ...(cfg.sessionToken ? { "x-amz-security-token": cfg.sessionToken } : {}) },
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new ServiceUnavailableException("Could not verify the uploaded image with object storage.");
    }
    if (!response.ok) throw new ConflictException("The image upload was not found or could not be verified.");
    const actualType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    const actualSize = Number(response.headers.get("content-length"));
    if (actualType !== expectedType || actualSize !== expectedSize || actualSize > MAX_IMAGE_BYTES) {
      throw new ConflictException("Uploaded image type or size does not match the upload request.");
    }
  }

  async createUpload(authorization: string | undefined, productId: string, input: { contentType: string; sizeBytes: number; altText: string }) {
    const seller = await this.sellerContext(authorization);
    if (!input || !ALLOWED_TYPES.has(input.contentType) || !Number.isInteger(input.sizeBytes) || input.sizeBytes < 1 || input.sizeBytes > MAX_IMAGE_BYTES) {
      throw new ConflictException("Use a JPEG, PNG, WebP or AVIF image up to 10 MB.");
    }
    const altText = typeof input.altText === "string" ? input.altText.trim() : "";
    if (!altText || altText.length > 180) throw new ConflictException("Image alt text is required and must be 180 characters or fewer.");
    const product = await this.prisma.product.findFirst({
      where: { id: productId, sellerId: seller.id },
      select: { id: true },
    });
    if (!product) throw new NotFoundException("Product not found in your store.");
    const storageKey = `products/${seller.id}/${product.id}/${randomUUID()}.${EXTENSIONS[input.contentType]}`;
    if (!s3StorageConfigured()) {
      // Local and Supabase Storage drivers: the browser streams the bytes to the /direct/stream route.
      return { storageKey, mode: "direct" as const, uploadUrl: null, expiresInSeconds: 0, publicUrl: null, contentType: input.contentType, sizeBytes: input.sizeBytes, altText };
    }
    const signed = this.createUploadUrl(storageKey, input.contentType);
    return { storageKey, mode: "signed" as const, ...signed, contentType: input.contentType, sizeBytes: input.sizeBytes, altText };
  }

  /**
   * Shared validation for streamed direct uploads:
   * content type, alt text, colour match, product ownership and storage key.
   */
  private async resolveImageUpload(
    asAdmin: boolean,
    seller: { id: string } | null,
    productId: string,
    input: { contentType: string; altText: string; colorName?: string | null },
  ) {
    if (!input || !ALLOWED_TYPES.has(input.contentType)) throw new ConflictException("Use a JPEG, PNG, WebP or AVIF image.");
    const altText = typeof input.altText === "string" ? input.altText.trim() : "";
    if (!altText || altText.length > 180) throw new ConflictException("Image alt text is required and must be 180 characters or fewer.");
    const colorName = typeof input.colorName === "string" && input.colorName.trim() ? input.colorName.trim().slice(0, 40) : null;
    const product = await this.prisma.product.findFirst({
      where: asAdmin ? { id: productId } : { id: productId, sellerId: seller!.id },
      select: { id: true, sellerId: true, variants: { select: { colorName: true } } },
    });
    if (!product) throw new NotFoundException("Product not found.");
    const colours = new Set(product.variants.map((variant) => variant.colorName));
    if (colours.size > 0 && !colorName) {
      throw new ConflictException("Choose the colour this photo shows.");
    }
    if (colorName && colours.size > 0 && !colours.has(colorName)) {
      throw new ConflictException("That colour is not on this product. Add the colour and SKU first.");
    }
    const storageKey = `products/${product.sellerId}/${product.id}/${randomUUID()}.${EXTENSIONS[input.contentType]}`;
    return { product, storageKey, altText, colorName, contentType: input.contentType };
  }

  /** Stores the image record for a streamed direct upload. */
  private async createImageRecord(input: {
    productId: string;
    storageKey: string;
    contentType: string;
    sizeBytes: number;
    altText: string;
    colorName: string | null;
    reviewedByUserId: string | null;
  }) {
    return this.prisma.$transaction(async (tx) => {
      const count = await tx.productImage.count({ where: { productId: input.productId } });
      if (count >= 8) throw new ConflictException("A product can have at most 8 images.");
      // The first photo is the default picture everywhere in the app.
      const primary = await tx.productImage.count({ where: { productId: input.productId, isPrimary: true } });
      return tx.productImage.create({
        data: {
          productId: input.productId,
          storageKey: input.storageKey,
          contentType: input.contentType,
          sizeBytes: input.sizeBytes,
          altText: input.altText,
          colorName: input.colorName,
          sortOrder: count,
          status: "APPROVED",
          isPrimary: primary === 0,
          reviewedAt: new Date(),
          reviewedByUserId: input.reviewedByUserId,
        },
      });
    }, { isolationLevel: "Serializable" });
  }

  /** Writes the stored file to the product image record and returns the result. */
  private async registerDirectImage(input: {
    productId: string;
    storageKey: string;
    contentType: string;
    sizeBytes: number;
    altText: string;
    colorName: string | null;
    reviewedByUserId: string | null;
  }) {
    const image = await this.createImageRecord(input);
    return {
      image: { ...image, publicUrl: this.publicUrl(image.storageKey) },
      message: "Image added. It is live in the catalogue at once.",
    };
  }

  /**
   * Streaming direct upload (KI-076): the browser sends the raw image bytes
   * as the request body (Content-Type: image/jpeg, ...). Alt text and colour
   * come as query parameters.
   */
  async directUploadStream(authorization: string | undefined, productId: string, request: Request, asAdmin: boolean) {
    const admin = asAdmin ? await this.adminContext(authorization) : null;
    const seller = asAdmin ? null : await this.sellerContext(authorization);
    const rawContentType = request.headers["content-type"];
    const contentType = typeof rawContentType === "string" ? rawContentType.split(";")[0].trim() : "";
    if (!ALLOWED_TYPES.has(contentType)) throw new ConflictException("Use a JPEG, PNG, WebP or AVIF image.");
    const query = (request.query ?? {}) as Record<string, unknown>;
    const altText = typeof query.altText === "string" ? (query.altText as string).trim() : "";
    if (!altText || altText.length > 180) throw new ConflictException("Image alt text is required and must be 180 characters or fewer.");
    const colorNameRaw = typeof query.colorName === "string" ? (query.colorName as string).trim() : "";
    const placement = await this.resolveImageUpload(asAdmin, seller, productId, {
      contentType,
      altText,
      colorName: colorNameRaw ? colorNameRaw.slice(0, 40) : null,
    });
    const existing = await this.prisma.productImage.count({ where: { productId: placement.product.id } });
    if (existing >= 8) throw new ConflictException("A product can have at most 8 images.");
    const root = path.resolve(localMediaRoot());
    const target = path.resolve(root, placement.storageKey);
    const sizeBytes = await streamImageToFile({ stream: request, target, contentType, maxBytes: MAX_IMAGE_BYTES });
    if (!mediaStorageIsLocal()) {
      // Remote object storage (S3/R2 or Supabase): move the bytes off local disk.
      try {
        if (!this.sweep) throw new ServiceUnavailableException("Media storage is not configured.");
        const buffer = await readFile(target);
        await this.sweep.putObject(placement.storageKey, buffer, contentType);
        await unlink(target).catch(() => undefined);
      } catch (error) {
        await unlink(target).catch(() => undefined);
        throw error;
      }
    }
    try {
      return await this.registerDirectImage({
        productId: placement.product.id,
        storageKey: placement.storageKey,
        contentType: placement.contentType,
        sizeBytes,
        altText: placement.altText,
        colorName: placement.colorName,
        reviewedByUserId: admin?.userId ?? null,
      });
    } catch (error) {
      // The record was refused (for example the 8-image cap raced): remove the stored file.
      await unlink(target).catch(() => undefined);
      if (!mediaStorageIsLocal()) await this.sweep?.deleteObject(placement.storageKey).catch(() => undefined);
      throw error;
    }
  }

  async completeUpload(authorization: string | undefined, productId: string, input: { storageKey: string; contentType: string; sizeBytes: number; altText: string; colorName?: string }) {
    const seller = await this.sellerContext(authorization);
    const keyPrefix = `products/${seller.id}/${productId}/`;
    if (!input || typeof input.storageKey !== "string" || !input.storageKey.startsWith(keyPrefix) || !/^[0-9a-f-]{36}[.](jpg|png|webp|avif)$/.test(input.storageKey.slice(keyPrefix.length))) {
      throw new ConflictException("Invalid image upload key.");
    }
    if (!ALLOWED_TYPES.has(input.contentType) || !Number.isInteger(input.sizeBytes) || input.sizeBytes < 1 || input.sizeBytes > MAX_IMAGE_BYTES) {
      throw new ConflictException("Invalid image metadata.");
    }
    const altText = typeof input.altText === "string" ? input.altText.trim() : "";
    if (!altText || altText.length > 180) throw new ConflictException("Image alt text is required and must be 180 characters or fewer.");
    const product = await this.prisma.product.findFirst({
      where: { id: productId, sellerId: seller.id },
      select: { id: true, variants: { select: { colorName: true } } },
    });
    if (!product) throw new NotFoundException("Product not found in your store.");
    const colorName = typeof input.colorName === "string" && input.colorName.trim() ? input.colorName.trim().slice(0, 40) : null;
    const colours = new Set(product.variants.map((variant) => variant.colorName));
    if (colours.size > 0 && (!colorName || !colours.has(colorName))) {
      throw new ConflictException("Choose the colour this photo shows.");
    }
    const existing = await this.prisma.productImage.findUnique({ where: { storageKey: input.storageKey } });
    if (existing) {
      if (existing.productId !== productId) throw new ConflictException("This image key is already associated with another product.");
      return { image: { ...existing, publicUrl: this.publicUrl(existing.storageKey) }, message: "Image upload already registered." };
    }
    await this.verifyUploadedObject(input.storageKey, input.contentType, input.sizeBytes);
    const image = await this.prisma.$transaction(async (tx) => {
      const count = await tx.productImage.count({ where: { productId } });
      if (count >= 8) throw new ConflictException("A product can have at most 8 images.");
      const primary = await tx.productImage.count({ where: { productId, isPrimary: true } });
      return tx.productImage.create({
        data: {
          productId, storageKey: input.storageKey, contentType: input.contentType, sizeBytes: input.sizeBytes,
          altText, colorName, sortOrder: count, status: "APPROVED", isPrimary: primary === 0, reviewedAt: new Date(),
        },
      });
    }, { isolationLevel: "Serializable" });
    return { image: { ...image, publicUrl: this.publicUrl(image.storageKey) }, message: "Image added. It is live in the catalogue at once." };
  }

  /**
   * Shared ownership check for picture changes: a seller only touches their
   * own product; an Admin may change any product's pictures.
   */
  private async imageTarget(authorization: string | undefined, productId: string, imageId: string, asAdmin: boolean) {
    const seller = asAdmin ? null : await this.sellerContext(authorization);
    if (asAdmin) await this.adminContext(authorization);
    const product = await this.prisma.product.findFirst({
      where: asAdmin ? { id: productId } : { id: productId, sellerId: seller!.id },
      select: { id: true, status: true, _count: { select: { images: true } } },
    });
    if (!product) throw new NotFoundException("Product not found.");
    const image = await this.prisma.productImage.findFirst({
      where: { id: imageId, productId },
      select: { id: true, isPrimary: true },
    });
    if (!image) throw new NotFoundException("Image not found.");
    return { product, image };
  }

  private async imageList(productId: string) {
    const images = await this.prisma.productImage.findMany({
      where: { productId },
      orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }],
    });
    return images.map((image) => ({ ...image, publicUrl: this.publicUrl(image.storageKey) }));
  }

  /** Make one picture the default picture across the catalogue. */
  async setPrimaryImage(authorization: string | undefined, productId: string, imageId: string, asAdmin = false) {
    await this.imageTarget(authorization, productId, imageId, asAdmin);
    await this.prisma.$transaction(async (tx) => {
      await tx.productImage.updateMany({ where: { productId, isPrimary: true }, data: { isPrimary: false } });
      await tx.productImage.update({ where: { id: imageId }, data: { isPrimary: true } });
    });
    return { images: await this.imageList(productId), message: "Default picture updated." };
  }

  /**
   * Remove a picture from a product. A live or submitted listing keeps at
   * least one picture. If the default picture is removed, the next picture
   * becomes the default. The stored file is removed later by the media sweep
   * once no database row points at it (KI-060).
   */
  async removeImage(authorization: string | undefined, productId: string, imageId: string, asAdmin = false) {
    const { product, image } = await this.imageTarget(authorization, productId, imageId, asAdmin);
    if (product._count.images <= 1 && (product.status === "APPROVED" || product.status === "PENDING_APPROVAL")) {
      throw new ConflictException("A live or submitted listing needs at least one picture.");
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.productImage.delete({ where: { id: imageId } });
      if (image.isPrimary) {
        const next = await tx.productImage.findFirst({
          where: { productId },
          orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
          select: { id: true },
        });
        if (next) await tx.productImage.update({ where: { id: next.id }, data: { isPrimary: true } });
      }
    });
    return { images: await this.imageList(productId), message: "Picture removed." };
  }

  private publicUrl(storageKey: string) {
    return publicMediaUrl(storageKey);
  }

  async listSellerImages(authorization: string | undefined, productId: string) {
    const seller = await this.sellerContext(authorization);
    const product = await this.prisma.product.findFirst({ where: { id: productId, sellerId: seller.id }, select: { id: true } });
    if (!product) throw new NotFoundException("Product not found in your store.");
    const images = await this.prisma.productImage.findMany({ where: { productId }, orderBy: { sortOrder: "asc" } });
    return { images: images.map((image) => ({ ...image, publicUrl: this.publicUrl(image.storageKey) })) };
  }
}
