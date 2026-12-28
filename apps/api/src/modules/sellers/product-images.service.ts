import { AdminAccessService } from "../auth/admin-access.service";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import {
  ConflictException,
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
import { mediaStorageIsLocal, s3StorageConfigured, publicMediaUrl, s3ObjectLocation } from "./media-url";
import { streamImageToFile } from "./stream-image";
import { MediaSweepService } from "../media/media-sweep.service";
import { MAX_PRODUCT_IMAGES, type UpdateProductImageDto } from "./dto/product-image.dto";
import {
  lockAdminSessionForWrite,
  lockSellerSessionForWrite,
  recheckAdminSessionForWrite,
} from "../customers/customer-session";

/** Session to re-check inside the writing transaction (seller or Admin actor). */
type ActorGuard = { asAdmin: boolean; sessionId: string };

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/avif"]);
const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
};
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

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

type ImageRecord = {
  id: string;
  productId?: string;
  storageKey: string;
  altText: string;
  colorName: string | null;
  sortOrder: number;
  isPrimary: boolean;
  contentType?: string;
  sizeBytes?: number;
  status?: string;
};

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
    const rawEndpoint = this.config.get<string>("S3_ENDPOINT_URL")?.trim();
    let location: ReturnType<typeof s3ObjectLocation> | null = null;
    if (rawEndpoint) {
      try {
        location = s3ObjectLocation(bucket, region, rawEndpoint, "");
      } catch {
        throw new ServiceUnavailableException("S3_ENDPOINT_URL is not a valid URL.");
      }
    }
    const host = location ? location.host : `${bucket}.s3.${region}.amazonaws.com`;
    const origin = location ? location.origin : `https://${host}`;
    const basePath = location ? location.basePath : "";
    // Prefer the public CDN base URL. With R2/S3-compatible endpoints never
    // fall back to an AWS host that does not exist.
    const configuredBase = this.config.get<string>("MEDIA_PUBLIC_BASE_URL")?.trim().replace(/\/+$/, "");
    const publicBaseUrl = configuredBase || `${origin}${basePath}`;
    return { region, bucket, accessKeyId, secretAccessKey, sessionToken, host, origin, basePath, publicBaseUrl };
  }

  /** Path-style bucket path for R2/S3-compatible endpoints, virtual-hosted path otherwise. */
  private objectPath(cfg: ReturnType<ProductImagesService["storageConfig"]>, storageKey: string) {
    return `${cfg.basePath}/${encodeKey(storageKey)}`;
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
      select: { id: true, userId: true, user: { select: { sellerProfile: { select: { id: true } } } } },
    });
    const seller = session?.user.sellerProfile;
    if (!seller) throw new UnauthorizedException("An approved seller session is required.");
    await this.prisma.customerSession.updateMany({ where: { id: session.id, revokedAt: null }, data: { lastUsedAt: new Date() } });
    return { id: seller.id, userId: session.userId, sessionId: session.id };
  }

  private async adminContext(authorization?: string) {
    const actor = await this.adminAccess().require(authorization, ADMIN_PERMISSIONS.CATALOG_MANAGE);
    return { userId: actor.id, sessionId: actor.sessionId };
  }

  /** In-transaction re-check: a session revoked (seller suspended / Admin
   * permission removed) after the upfront check must not finish the write. */
  private async guardWrite(tx: Parameters<typeof lockSellerSessionForWrite>[0], guard: ActorGuard) {
    if (guard.asAdmin) {
      await lockAdminSessionForWrite(tx, guard.sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
    } else {
      await lockSellerSessionForWrite(tx, guard.sessionId);
    }
  }

  /** Pre-send re-check for external storage writes that cannot share the DB tx. */
  private async recheckWrite(guard: ActorGuard) {
    if (guard.asAdmin) {
      await recheckAdminSessionForWrite(this.prisma, guard.sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
    } else {
      await this.prisma.$transaction((tx) => lockSellerSessionForWrite(tx, guard.sessionId));
    }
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
    const objectPath = this.objectPath(cfg, storageKey);
    const canonicalRequest = ["PUT", objectPath, query, `host:${cfg.host}\n`, "host", "UNSIGNED-PAYLOAD"].join("\n");
    const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonicalRequest)].join("\n");
    const signature = createHmac("sha256", this.signKey(cfg.secretAccessKey, dateStamp, cfg.region)).update(stringToSign).digest("hex");
    return {
      uploadUrl: `${cfg.origin}${objectPath}?${query}&X-Amz-Signature=${signature}`,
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
    const objectPath = this.objectPath(cfg, storageKey);
    const canonicalRequest = ["HEAD", objectPath, "", canonicalHeaders, signedHeaders, payloadHash].join("\n");
    const scope = `${dateStamp}/${cfg.region}/s3/aws4_request`;
    const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonicalRequest)].join("\n");
    const signature = createHmac("sha256", this.signKey(cfg.secretAccessKey, dateStamp, cfg.region)).update(stringToSign).digest("hex");
    const authorization = `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
    let response: Response;
    try {
      response = await fetch(`${cfg.origin}${objectPath}`, {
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

  /** Validates alt text and accepts an optional colour name. */
  private cleanAltText(raw: unknown) {
    const altText = typeof raw === "string" ? raw.trim() : "";
    if (!altText || altText.length > 180) throw new ConflictException("Image alt text is required and must be 180 characters or fewer.");
    return altText;
  }

  private cleanColorName(raw: unknown) {
    return typeof raw === "string" && raw.trim() ? raw.trim().slice(0, 40) : null;
  }

  /** Colour galleries are optional. When a colour is given it must be one of the product's colours. */
  private canonicalColour(colour: string | null, colours: string[]) {
    if (!colour) return null;
    if (!colours.length) return colour;
    const match = colours.find((name) => name.toLowerCase() === colour.toLowerCase());
    if (!match) throw new ConflictException("That colour is not on this product. Add the colour and SKU first.");
    return match;
  }

  async createUpload(authorization: string | undefined, productId: string, input: { contentType: string; sizeBytes: number; altText: string }) {
    const seller = await this.sellerContext(authorization);
    if (!input || !ALLOWED_TYPES.has(input.contentType) || !Number.isInteger(input.sizeBytes) || input.sizeBytes < 1 || input.sizeBytes > MAX_IMAGE_BYTES) {
      throw new ConflictException("Use a JPEG, PNG, WebP or AVIF image up to 10 MB.");
    }
    const altText = this.cleanAltText(input.altText);
    const product = await this.prisma.product.findFirst({
      where: { id: productId, sellerId: seller.id },
      select: { id: true },
    });
    if (!product) throw new NotFoundException("Product not found in your store.");
    // Issuing a signed upload URL is an external capability grant: re-check
    // the session immediately before it (completeUpload re-checks again).
    await this.recheckWrite({ asAdmin: false, sessionId: seller.sessionId });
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
   * content type, alt text, optional colour match, product ownership and storage key.
   */
  private async resolveImageUpload(
    asAdmin: boolean,
    seller: { id: string } | null,
    productId: string,
    input: { contentType: string; altText: string; colorName?: string | null },
  ) {
    if (!input || !ALLOWED_TYPES.has(input.contentType)) throw new ConflictException("Use a JPEG, PNG, WebP or AVIF image.");
    const altText = this.cleanAltText(input.altText);
    const requestedColour = this.cleanColorName(input.colorName);
    const product = await this.prisma.product.findFirst({
      where: asAdmin ? { id: productId } : { id: productId, sellerId: seller!.id },
      select: { id: true, sellerId: true, variants: { select: { colorName: true } } },
    });
    if (!product) throw new NotFoundException("Product not found.");
    const colours = Array.from(new Set(product.variants.map((variant) => variant.colorName)));
    const colorName = this.canonicalColour(requestedColour, colours);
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
    guard: ActorGuard;
  }) {
    return this.prisma.$transaction(async (tx) => {
      await this.guardWrite(tx, input.guard);
      const count = await tx.productImage.count({ where: { productId: input.productId } });
      if (count >= MAX_PRODUCT_IMAGES) throw new ConflictException(`A product can have at most ${MAX_PRODUCT_IMAGES} images.`);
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
    guard: ActorGuard;
  }) {
    const image = await this.createImageRecord(input);
    return {
      image: { ...image, publicUrl: this.publicUrl(image.storageKey) },
      message: "Image added. It is live in the catalogue at once.",
    };
  }

  /** Streams the request body to local disk, then moves it to remote storage when configured. */
  private async storeStream(request: Request, storageKey: string, contentType: string) {
    const root = path.resolve(localMediaRoot());
    const target = path.resolve(root, storageKey);
    const sizeBytes = await streamImageToFile({ stream: request, target, contentType, maxBytes: MAX_IMAGE_BYTES });
    if (!mediaStorageIsLocal()) {
      try {
        if (!this.sweep) throw new ServiceUnavailableException("Media storage is not configured.");
        const buffer = await readFile(target);
        await this.sweep.putObject(storageKey, buffer, contentType);
        await unlink(target).catch(() => undefined);
      } catch (error) {
        await unlink(target).catch(() => undefined);
        throw error;
      }
    }
    return sizeBytes;
  }

  private async discardStored(storageKey: string) {
    const root = path.resolve(localMediaRoot());
    const target = path.resolve(root, storageKey);
    await unlink(target).catch(() => undefined);
    if (!mediaStorageIsLocal()) await this.sweep?.deleteObject(storageKey).catch(() => undefined);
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
    const placement = await this.resolveImageUpload(asAdmin, seller, productId, {
      contentType,
      altText: typeof query.altText === "string" ? query.altText : "",
      colorName: typeof query.colorName === "string" ? query.colorName : null,
    });
    const existing = await this.prisma.productImage.count({ where: { productId: placement.product.id } });
    if (existing >= MAX_PRODUCT_IMAGES) throw new ConflictException(`A product can have at most ${MAX_PRODUCT_IMAGES} images.`);
    const guard: ActorGuard = { asAdmin, sessionId: (admin ?? seller)!.sessionId };
    await this.recheckWrite(guard);
    const sizeBytes = await this.storeStream(request, placement.storageKey, contentType);
    try {
      return await this.registerDirectImage({
        productId: placement.product.id,
        storageKey: placement.storageKey,
        contentType: placement.contentType,
        sizeBytes,
        altText: placement.altText,
        colorName: placement.colorName,
        reviewedByUserId: admin?.userId ?? null,
        guard,
      });
    } catch (error) {
      // The record was refused (for example the image cap raced): remove the stored file.
      await this.discardStored(placement.storageKey);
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
    const altText = this.cleanAltText(input.altText);
    const product = await this.prisma.product.findFirst({
      where: { id: productId, sellerId: seller.id },
      select: { id: true, variants: { select: { colorName: true } } },
    });
    if (!product) throw new NotFoundException("Product not found in your store.");
    const colours = Array.from(new Set(product.variants.map((variant) => variant.colorName)));
    const colorName = this.canonicalColour(this.cleanColorName(input.colorName), colours);
    const existing = await this.prisma.productImage.findUnique({ where: { storageKey: input.storageKey } });
    if (existing) {
      if (existing.productId !== productId) throw new ConflictException("This image key is already associated with another product.");
      return { image: { ...existing, publicUrl: this.publicUrl(existing.storageKey) }, message: "Image upload already registered." };
    }
    await this.recheckWrite({ asAdmin: false, sessionId: seller.sessionId });
    await this.verifyUploadedObject(input.storageKey, input.contentType, input.sizeBytes);
    const image = await this.prisma.$transaction(async (tx) => {
      await this.guardWrite(tx, { asAdmin: false, sessionId: seller.sessionId });
      const count = await tx.productImage.count({ where: { productId } });
      if (count >= MAX_PRODUCT_IMAGES) throw new ConflictException(`A product can have at most ${MAX_PRODUCT_IMAGES} images.`);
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
    const admin = asAdmin ? await this.adminContext(authorization) : null;
    const guard: ActorGuard = { asAdmin, sessionId: (admin ?? seller)!.sessionId };
    const product = await this.prisma.product.findFirst({
      where: asAdmin ? { id: productId } : { id: productId, sellerId: seller!.id },
      select: { id: true, status: true, variants: { select: { colorName: true } }, _count: { select: { images: true } } },
    });
    if (!product) throw new NotFoundException("Product not found.");
    const image = await this.prisma.productImage.findFirst({
      where: { id: imageId, productId },
      select: { id: true, isPrimary: true, sortOrder: true },
    });
    if (!image) throw new NotFoundException("Image not found.");
    return { product, image, guard };
  }

  private async imageList(productId: string) {
    const images = await this.prisma.productImage.findMany({
      where: { productId },
      orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
    });
    return images.map((image) => ({ ...image, publicUrl: this.publicUrl(image.storageKey) }));
  }

  /** Make one picture the default picture across the catalogue. */
  async setPrimaryImage(authorization: string | undefined, productId: string, imageId: string, asAdmin = false) {
    const { guard } = await this.imageTarget(authorization, productId, imageId, asAdmin);
    return this.applyPrimaryImage(productId, imageId, guard);
  }

  private async applyPrimaryImage(productId: string, imageId: string, guard: ActorGuard) {
    await this.prisma.$transaction(async (tx) => {
      await this.guardWrite(tx, guard);
      await tx.productImage.updateMany({ where: { productId, isPrimary: true }, data: { isPrimary: false } });
      await tx.productImage.update({ where: { id: imageId }, data: { isPrimary: true } });
    }, { isolationLevel: "Serializable" });
    return { images: await this.imageList(productId), message: "Default picture updated." };
  }

  /**
   * Media Studio controls for a saved product: set default, edit alt text,
   * assign a colour gallery, or reorder with its neighbour.
   */
  async updateImage(authorization: string | undefined, productId: string, imageId: string, input: UpdateProductImageDto, asAdmin = false) {
    const { product, guard } = await this.imageTarget(authorization, productId, imageId, asAdmin);
    if (input.action === "primary") return this.applyPrimaryImage(productId, imageId, guard);

    if (input.action === "alt") {
      const altText = this.cleanAltText(input.altText);
      await this.prisma.$transaction(async (tx) => {
        await this.guardWrite(tx, guard);
        await tx.productImage.update({ where: { id: imageId }, data: { altText } });
      });
      return { images: await this.imageList(productId), message: "Alt text updated." };
    }

    if (input.action === "colour") {
      const colours = Array.from(new Set(product.variants.map((variant) => variant.colorName)));
      const colorName = this.canonicalColour(this.cleanColorName(input.colorName), colours);
      await this.prisma.$transaction(async (tx) => {
        await this.guardWrite(tx, guard);
        await tx.productImage.update({ where: { id: imageId }, data: { colorName } });
      });
      return { images: await this.imageList(productId), message: colorName ? `Picture assigned to ${colorName}.` : "Picture moved to the general gallery." };
    }

    if (input.action === "move") {
      const direction = input.direction === "up" ? -1 : 1;
      await this.prisma.$transaction(async (tx) => {
        await this.guardWrite(tx, guard);
        const rows = await tx.productImage.findMany({
          where: { productId },
          orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
          select: { id: true },
        });
        const position = rows.findIndex((row) => row.id === imageId);
        const target = position + direction;
        if (position < 0 || target < 0 || target >= rows.length) return;
        [rows[position], rows[target]] = [rows[target], rows[position]];
        for (const [index, row] of rows.entries()) {
          await tx.productImage.update({ where: { id: row.id }, data: { sortOrder: index } });
        }
      }, { isolationLevel: "Serializable" });
      return { images: await this.imageList(productId), message: "Picture order updated." };
    }

    return { images: await this.imageList(productId) };
  }

  /**
   * Remove a picture from a product. A live or submitted listing keeps at
   * least one picture. If the default picture is removed, the next picture
   * becomes the default. The stored file is removed later by the media sweep
   * once no database row points at it (KI-060).
   */
  async removeImage(authorization: string | undefined, productId: string, imageId: string, asAdmin = false) {
    const { product, image, guard } = await this.imageTarget(authorization, productId, imageId, asAdmin);
    if (product._count.images <= 1 && (product.status === "APPROVED" || product.status === "PENDING_APPROVAL")) {
      throw new ConflictException("A live or submitted listing needs at least one picture.");
    }
    await this.prisma.$transaction(async (tx) => {
      await this.guardWrite(tx, guard);
      await tx.productImage.delete({ where: { id: imageId } });
      if (image.isPrimary) {
        const next = await tx.productImage.findFirst({
          where: { productId },
          orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
          select: { id: true },
        });
        if (next) await tx.productImage.update({ where: { id: next.id }, data: { isPrimary: true } });
      }
    }, { isolationLevel: "Serializable" });
    return { images: await this.imageList(productId), message: "Picture removed." };
  }

  private publicUrl(storageKey: string) {
    return publicMediaUrl(storageKey);
  }

  async listSellerImages(authorization: string | undefined, productId: string) {
    const seller = await this.sellerContext(authorization);
    const product = await this.prisma.product.findFirst({ where: { id: productId, sellerId: seller.id }, select: { id: true } });
    if (!product) throw new NotFoundException("Product not found in your store.");
    return { images: await this.imageList(productId) };
  }

  async listAdminImages(authorization: string | undefined, productId: string) {
    await this.adminContext(authorization);
    const product = await this.prisma.product.findFirst({ where: { id: productId }, select: { id: true } });
    if (!product) throw new NotFoundException("Product not found.");
    return { images: await this.imageList(productId) };
  }

  // ---------------------------------------------------------------- staging
  // Pictures uploaded before the draft is saved. Rows are owned by the signed-in
  // user and a workspace token, and are moved to ProductImage when the draft is
  // created with { mediaToken }.

  private async stageOwner(authorization: string | undefined, asAdmin: boolean) {
    if (asAdmin) {
      const actor = await this.adminContext(authorization);
      return { ownerUserId: actor.userId, scope: "ADMIN" as const, sessionId: actor.sessionId };
    }
    const seller = await this.sellerContext(authorization);
    return { ownerUserId: seller.userId, scope: "SELLER" as const, sessionId: seller.sessionId };
  }

  private stageToken(raw: unknown) {
    const token = typeof raw === "string" ? raw.trim() : "";
    if (!TOKEN_PATTERN.test(token)) throw new ConflictException("Invalid media workspace. Reload the page and try again.");
    return token;
  }

  private async stagedList(ownerUserId: string, scope: string, token: string) {
    const images = await this.prisma.productMediaUpload.findMany({
      where: { ownerUserId, scope, token },
      orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
    });
    return images.map((image) => ({ ...image, publicUrl: this.publicUrl(image.storageKey) }));
  }

  async listStagedMedia(authorization: string | undefined, rawToken: unknown, asAdmin = false) {
    const owner = await this.stageOwner(authorization, asAdmin);
    const token = this.stageToken(rawToken);
    return { images: await this.stagedList(owner.ownerUserId, owner.scope, token) };
  }

  async directStageStream(authorization: string | undefined, request: Request, asAdmin = false) {
    const owner = await this.stageOwner(authorization, asAdmin);
    const rawContentType = request.headers["content-type"];
    const contentType = typeof rawContentType === "string" ? rawContentType.split(";")[0].trim() : "";
    if (!ALLOWED_TYPES.has(contentType)) throw new ConflictException("Use a JPEG, PNG, WebP or AVIF image.");
    const query = (request.query ?? {}) as Record<string, unknown>;
    const token = this.stageToken(query.token);
    const altText = this.cleanAltText(query.altText);
    const colorName = this.cleanColorName(query.colorName);
    const existing = await this.prisma.productMediaUpload.count({ where: { ownerUserId: owner.ownerUserId, scope: owner.scope, token } });
    if (existing >= MAX_PRODUCT_IMAGES) throw new ConflictException(`A product can have at most ${MAX_PRODUCT_IMAGES} images.`);
    const storageKey = `products/staging/${owner.ownerUserId}/${randomUUID()}.${EXTENSIONS[contentType]}`;
    const guard: ActorGuard = { asAdmin, sessionId: owner.sessionId };
    await this.recheckWrite(guard);
    const sizeBytes = await this.storeStream(request, storageKey, contentType);
    try {
      const image = await this.prisma.$transaction(async (tx) => {
        await this.guardWrite(tx, guard);
        const count = await tx.productMediaUpload.count({ where: { ownerUserId: owner.ownerUserId, scope: owner.scope, token } });
        if (count >= MAX_PRODUCT_IMAGES) throw new ConflictException(`A product can have at most ${MAX_PRODUCT_IMAGES} images.`);
        const primary = await tx.productMediaUpload.count({ where: { ownerUserId: owner.ownerUserId, scope: owner.scope, token, isPrimary: true } });
        return tx.productMediaUpload.create({
          data: {
            ownerUserId: owner.ownerUserId,
            scope: owner.scope,
            token,
            storageKey,
            contentType,
            sizeBytes,
            altText,
            colorName,
            sortOrder: count,
            isPrimary: primary === 0,
          },
        });
      }, { isolationLevel: "Serializable" });
      return { image: { ...image, publicUrl: this.publicUrl(image.storageKey) }, message: "Image added." };
    } catch (error) {
      await this.discardStored(storageKey);
      throw error;
    }
  }

  private async stagedTarget(authorization: string | undefined, imageId: string, asAdmin: boolean) {
    const owner = await this.stageOwner(authorization, asAdmin);
    const image = await this.prisma.productMediaUpload.findFirst({
      where: { id: imageId, ownerUserId: owner.ownerUserId, scope: owner.scope },
    });
    if (!image) throw new NotFoundException("Image not found.");
    return { ...owner, image };
  }

  async updateStagedMedia(authorization: string | undefined, imageId: string, input: UpdateProductImageDto, asAdmin = false) {
    const owner = await this.stagedTarget(authorization, imageId, asAdmin);
    const { ownerUserId, scope, image } = owner;
    const guard: ActorGuard = { asAdmin, sessionId: owner.sessionId };
    const token = image.token;
    if (input.action === "primary") {
      await this.prisma.$transaction(async (tx) => {
        await this.guardWrite(tx, guard);
        await tx.productMediaUpload.updateMany({ where: { ownerUserId, scope, token, isPrimary: true }, data: { isPrimary: false } });
        await tx.productMediaUpload.update({ where: { id: imageId }, data: { isPrimary: true } });
      }, { isolationLevel: "Serializable" });
      return { images: await this.stagedList(ownerUserId, scope, token), message: "Default picture updated." };
    }
    if (input.action === "alt") {
      const altText = this.cleanAltText(input.altText);
      await this.prisma.$transaction(async (tx) => {
        await this.guardWrite(tx, guard);
        await tx.productMediaUpload.update({ where: { id: imageId }, data: { altText } });
      });
      return { images: await this.stagedList(ownerUserId, scope, token), message: "Alt text updated." };
    }
    if (input.action === "colour") {
      const colorName = this.cleanColorName(input.colorName);
      await this.prisma.$transaction(async (tx) => {
        await this.guardWrite(tx, guard);
        await tx.productMediaUpload.update({ where: { id: imageId }, data: { colorName } });
      });
      return { images: await this.stagedList(ownerUserId, scope, token), message: colorName ? `Picture assigned to ${colorName}.` : "Picture moved to the general gallery." };
    }
    if (input.action === "move") {
      const direction = input.direction === "up" ? -1 : 1;
      await this.prisma.$transaction(async (tx) => {
        await this.guardWrite(tx, guard);
        const rows = await tx.productMediaUpload.findMany({
          where: { ownerUserId, scope, token },
          orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
          select: { id: true },
        });
        const position = rows.findIndex((row) => row.id === imageId);
        const target = position + direction;
        if (position < 0 || target < 0 || target >= rows.length) return;
        [rows[position], rows[target]] = [rows[target], rows[position]];
        for (const [index, row] of rows.entries()) {
          await tx.productMediaUpload.update({ where: { id: row.id }, data: { sortOrder: index } });
        }
      }, { isolationLevel: "Serializable" });
      return { images: await this.stagedList(ownerUserId, scope, token), message: "Picture order updated." };
    }
    return { images: await this.stagedList(ownerUserId, scope, token) };
  }

  async removeStagedMedia(authorization: string | undefined, imageId: string, asAdmin = false) {
    const { ownerUserId, scope, image, sessionId } = await this.stagedTarget(authorization, imageId, asAdmin);
    const token = image.token;
    await this.prisma.$transaction(async (tx) => {
      await this.guardWrite(tx, { asAdmin, sessionId });
      await tx.productMediaUpload.delete({ where: { id: imageId } });
      if (image.isPrimary) {
        const next = await tx.productMediaUpload.findFirst({
          where: { ownerUserId, scope, token },
          orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
          select: { id: true },
        });
        if (next) await tx.productMediaUpload.update({ where: { id: next.id }, data: { isPrimary: true } });
      }
    }, { isolationLevel: "Serializable" });
    return { images: await this.stagedList(ownerUserId, scope, token), message: "Picture removed." };
  }
}
