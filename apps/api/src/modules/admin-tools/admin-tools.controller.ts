import { BadRequestException, Body, Controller, Get, Headers, NotFoundException, Param, Post, Query, ServiceUnavailableException } from "@nestjs/common";
import { AdminAccessService } from "../auth/admin-access.service";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { AdminToolsService } from "./admin-tools.service";
import { PrismaService } from "../../database/prisma.service";

const PRODUCT_SELECT = {
  id: true,
  nameEn: true,
  nameBn: true,
  brand: true,
  shortDescriptionEn: true,
  descriptionEn: true,
  tags: true,
  searchKeywords: true,
  pricePaisa: true,
  compareAtPricePaisa: true,
  costPricePaisa: true,
  stockOnHand: true,
  weightGrams: true,
  lengthMm: true,
  widthMm: true,
  heightMm: true,
  shippingClass: true,
  manufacturer: true,
  countryOfOrigin: true,
  warrantyDays: true,
  returnDays: true,
  seoTitle: true,
  seoDescription: true,
  slug: true,
  videoUrl: true,
  attributes: true,
  category: { select: { id: true, nameEn: true } },
  images: { orderBy: { sortOrder: "asc" as const }, select: { id: true, storageKey: true, altText: true, colorName: true, isPrimary: true } },
  variants: { select: { id: true, sku: true, barcode: true, colorName: true, size: true, stockOnHand: true, pricePaisa: true } },
} as const;

@Controller("admin/tools")
export class AdminToolsController {
  constructor(
    private readonly tools: AdminToolsService,
    private readonly access: AdminAccessService,
    private readonly prisma: PrismaService,
  ) {}

  private async ctx(authorization?: string) {
    return this.access.require(authorization, ADMIN_PERMISSIONS.CATALOG_MANAGE);
  }

  private mediaUrl(storageKey: string): string {
    const bucket = process.env.AWS_S3_BUCKET;
    const region = process.env.AWS_REGION;
    const base = (process.env.MEDIA_PUBLIC_BASE_URL || (bucket && region ? `https://${bucket}.s3.${region}.amazonaws.com` : "")).replace(/\/$/, "");
    const encoded = storageKey.split("/").map(encodeURIComponent).join("/");
    return base ? `${base}/${encoded}` : `/api/media/${encoded}`;
  }

  private serializeProduct(product: any) {
    return {
      ...product,
      pricePaisa: Number(product.pricePaisa ?? 0),
      compareAtPricePaisa: product.compareAtPricePaisa === null || product.compareAtPricePaisa === undefined ? null : Number(product.compareAtPricePaisa),
      costPricePaisa: product.costPricePaisa === null || product.costPricePaisa === undefined ? null : Number(product.costPricePaisa),
      images: (product.images ?? []).map((image: any) => ({ ...image, url: this.mediaUrl(image.storageKey) })),
      variants: (product.variants ?? []).map((variant: any) => ({
        ...variant,
        pricePaisa: variant.pricePaisa === null || variant.pricePaisa === undefined ? null : Number(variant.pricePaisa),
      })),
    };
  }

  private async loadProductPayload(productId: string) {
    const product = await this.prisma.product.findUnique({ where: { id: productId }, select: PRODUCT_SELECT });
    return product ? this.serializeProduct(product) : null;
  }

  private async loadCandidates(excludeId?: string) {
    const rows = await this.prisma.product.findMany({
      where: { status: { in: ["APPROVED", "PENDING_APPROVAL"] }, ...(excludeId ? { id: { not: excludeId } } : {}) },
      orderBy: { updatedAt: "desc" },
      take: 50,
      select: PRODUCT_SELECT,
    });
    return rows.map((row) => this.serializeProduct(row));
  }

  /** Accept a product object from the client, or load it from the database by id. */
  private async resolveProduct(body: { product?: any; productId?: string }) {
    const productId = body?.productId || (typeof body?.product?.id === "string" ? body.product.id : null);
    const product = body?.product ?? (productId ? await this.loadProductPayload(productId) : null);
    if (!product) throw new BadRequestException("Provide a product or a productId.");
    return { product, productId: productId || null };
  }

  @Post("quality")
  async quality(@Headers("authorization") authorization: string | undefined, @Body() body: { product?: any; productId?: string }) {
    const actor = await this.ctx(authorization);
    const { product, productId } = await this.resolveProduct(body);
    return this.tools.runAndRecord("quality", actor.id, productId, () => this.tools.quality(product), actor.sessionId);
  }

  @Post("duplicate")
  async duplicate(@Headers("authorization") authorization: string | undefined, @Body() body: { product?: any; productId?: string; candidates?: unknown[] }) {
    const actor = await this.ctx(authorization);
    const { product, productId } = await this.resolveProduct(body);
    const candidates = body?.candidates?.length ? body.candidates : await this.loadCandidates(productId ?? undefined);
    return this.tools.runAndRecord("duplicate", actor.id, productId, () => this.tools.duplicate(product, candidates), actor.sessionId);
  }

  @Post("price")
  async price(@Headers("authorization") authorization: string | undefined, @Body() body: { product?: any; productId?: string; priceHistory?: unknown[] }) {
    const actor = await this.ctx(authorization);
    const { product, productId } = await this.resolveProduct(body);
    return this.tools.runAndRecord("price", actor.id, productId, () => this.tools.price(product, body?.priceHistory ?? []), actor.sessionId);
  }

  @Post("seo")
  async seo(@Headers("authorization") authorization: string | undefined, @Body() body: { product?: any; productId?: string }) {
    const actor = await this.ctx(authorization);
    const { product, productId } = await this.resolveProduct(body);
    return this.tools.runAndRecord("seo", actor.id, productId, () => this.tools.seo(product), actor.sessionId);
  }

  @Post("bulk-validate")
  async bulkValidate(@Headers("authorization") authorization: string | undefined, @Body() body: { rows: unknown[]; categories?: unknown[] }) {
    const actor = await this.ctx(authorization);
    const categories = body?.categories?.length
      ? body.categories
      : await this.prisma.category.findMany({ select: { id: true, nameEn: true }, take: 500 });
    return this.tools.runAndRecord("bulk-import", actor.id, null, () => this.tools.bulkValidate(body?.rows ?? [], categories), actor.sessionId);
  }

  @Post("inspect-image")
  async inspectImage(@Headers("authorization") authorization: string | undefined, @Body() body: { imageUrl?: string; imageBase64?: string; productId?: string }) {
    const actor = await this.ctx(authorization);
    return this.tools.runAndRecord("image-inspect", actor.id, body?.productId ?? null, () => this.tools.inspectImage(body?.imageUrl, body?.imageBase64), actor.sessionId);
  }

  @Post("moderate-image")
  async moderateImage(@Headers("authorization") authorization: string | undefined, @Body() body: { imageUrl?: string; imageBase64?: string; productId?: string }) {
    const actor = await this.ctx(authorization);
    return this.tools.runAndRecord("image-moderate", actor.id, body?.productId ?? null, () => this.tools.moderateImage(body?.imageUrl, body?.imageBase64), actor.sessionId);
  }

  @Post("inventory")
  async inventory(@Headers("authorization") authorization: string | undefined, @Body() body: { product?: any; productId?: string; stockHistory?: unknown[] }) {
    const actor = await this.ctx(authorization);
    const { product, productId } = await this.resolveProduct(body);
    return this.tools.runAndRecord("inventory", actor.id, productId, () => this.tools.inventory(product, body?.stockHistory ?? []), actor.sessionId);
  }

  @Post("seller-listing")
  async sellerListing(@Headers("authorization") authorization: string | undefined, @Body() body: { product?: any; productId?: string; sellerHistory?: unknown[]; salesData?: unknown }) {
    const actor = await this.ctx(authorization);
    const { product, productId } = await this.resolveProduct(body);
    return this.tools.runAndRecord("seller-listing", actor.id, productId, () => this.tools.sellerListing(product, body?.sellerHistory ?? [], body?.salesData), actor.sessionId);
  }

  @Post("recommendations")
  async recommendations(@Headers("authorization") authorization: string | undefined, @Body() body: { product?: any; productId?: string; candidates?: unknown[] }) {
    const actor = await this.ctx(authorization);
    const { product, productId } = await this.resolveProduct(body);
    const candidates = body?.candidates?.length ? body.candidates : await this.loadCandidates(productId ?? undefined);
    return this.tools.runAndRecord("recommendations", actor.id, productId, () => this.tools.recommendations(product, candidates), actor.sessionId);
  }

  @Post("review-intelligence")
  async reviewIntelligence(@Headers("authorization") authorization: string | undefined, @Body() body: { products?: unknown[] }) {
    const actor = await this.ctx(authorization);
    const products = body?.products?.length
      ? body.products
      : await this.prisma.product.findMany({
          where: { status: { in: ["PENDING_APPROVAL", "APPROVED", "CHANGES_REQUESTED", "REJECTED", "SUSPENDED"] } },
          orderBy: { updatedAt: "desc" },
          take: 500,
          select: {
            id: true,
            status: true,
            createdAt: true,
            reviewedAt: true,
            reviewedByUserId: true,
            assignedReviewerId: true,
            reviewNotes: true,
          },
        });
    return this.tools.runAndRecord("review-intelligence", actor.id, null, () => this.tools.reviewIntelligence(products), actor.sessionId);
  }

  @Get("history")
  async history(
    @Headers("authorization") authorization: string | undefined,
    @Query("productId") productId?: string,
    @Query("tool") tool?: string,
    @Query("limit") limit?: string,
  ) {
    await this.ctx(authorization);
    return this.tools.history({
      productId: productId || undefined,
      tool: tool && /^[a-z-]{2,40}$/.test(tool) ? tool : undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Post("jobs/image")
  async submitImageJob(@Headers("authorization") authorization: string | undefined, @Body() body: { task?: "inspect" | "moderate"; imageUrl?: string; imageBase64?: string; productId?: string }) {
    const actor = await this.ctx(authorization);
    const task = body?.task === "moderate" ? "moderate" : "inspect";
    const tool = task === "moderate" ? "image-moderate" : "image-inspect";
    const payload = await this.tools.submitImageJob(task, body?.imageUrl, body?.imageBase64, actor.sessionId);
    if (payload?.jobId) await this.tools.recordJob(tool, actor.id, body?.productId ?? null, String(payload.jobId), actor.sessionId);
    return { ...payload, tool };
  }

  @Get("jobs/stats")
  async imageJobStats(@Headers("authorization") authorization: string | undefined) {
    await this.ctx(authorization);
    return this.tools.imageJobStats();
  }

  @Get("jobs/:jobId")
  async imageJob(@Headers("authorization") authorization: string | undefined, @Param("jobId") jobId: string) {
    const actor = await this.ctx(authorization);
    if (!/^[a-f0-9]{32}$/.test(jobId || "")) throw new BadRequestException("Invalid job id.");
    const payload = await this.tools.imageJob(jobId, actor.sessionId);
    const job = payload?.result?.job;
    if (job) await this.tools.finishJob(job.task === "moderate" ? "image-moderate" : "image-inspect", jobId, payload, job, actor.sessionId);
    return payload;
  }

  @Get("system-health")
  async systemHealth(@Headers("authorization") authorization: string | undefined) {
    await this.ctx(authorization);
    const started = Date.now();
    let db: { status: string; error?: string } = { status: "ok" };
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch (e) {
      db = { status: "unavailable", error: e instanceof Error ? e.message.slice(0, 200) : "db error" };
    }
    const health = await this.tools.pythonHealth();
    const python: { status: string; version?: string; error?: string } = health.ok
      ? { status: "ok", version: health.version }
      : { status: "unavailable", error: health.error };
    let queue: { status: string; queueDepth?: number; failedJobs?: number; workerAlive?: boolean; recentFailures?: unknown[]; error?: string } = { status: "unknown" };
    try {
      const statsPayload = await this.tools.imageJobStats();
      const stats = statsPayload?.result?.jobs ?? {};
      queue = {
        status: stats.workerAlive ? "ok" : "degraded",
        queueDepth: stats.queueDepth ?? 0,
        failedJobs: stats.counts?.failed ?? 0,
        workerAlive: Boolean(stats.workerAlive),
        recentFailures: (stats.recentFailures ?? []).slice(0, 5),
      };
    } catch (e) {
      queue = { status: "unavailable", error: e instanceof Error ? e.message.slice(0, 200) : "unavailable" };
    }
    let performance: { windowHours: number; tools: Record<string, { runs: number; failures: number; avgLatencyMs: number | null }>; failureCount: number; imageProcessingFailures: number } | { error: string };
    try {
      performance = await this.tools.runSummary();
    } catch (e) {
      performance = { error: e instanceof Error ? e.message.slice(0, 200) : "unavailable" };
    }
    const healthy = db.status === "ok" && python.status === "ok" && queue.status === "ok";
    return {
      status: healthy ? "ok" : "degraded",
      timestamp: new Date().toISOString(),
      latencyMs: Date.now() - started,
      dependencies: { database: db, pythonTools: python, backgroundQueue: queue },
      performance,
    };
  }
}
