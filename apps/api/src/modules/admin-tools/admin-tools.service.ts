import { ForbiddenException, Injectable, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { lockAdminSessionForWrite, recheckAdminSessionForWrite } from "../customers/customer-session";

/**
 * Every admin-tools route upfront-requires CATALOG_MANAGE. The writes here
 * re-check exactly that: `recheckWrite` immediately before the external
 * Python-tools call, and the outcome row (run/job record) inside a
 * transaction behind the session lock, so a session revoked or a
 * permission removed after the upfront check neither triggers the tool
 * call nor records its result.
 */

@Injectable()
export class AdminToolsService {
  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  private baseUrl(): string {
    return (this.config.get<string>("ANAN_ADMIN_TOOLS_URL") || "").replace(/\/$/, "");
  }

  pythonHealthUrl(): string {
    return `${this.baseUrl()}/health/ready`;
  }

  private token(): string {
    return this.config.get<string>("ANAN_ADMIN_TOOLS_TOKEN") || "";
  }

  async pythonHealth(): Promise<{ ok: boolean; version?: string; error?: string }> {
    const url = this.baseUrl();
    const token = this.token();
    if (!url || !token) return { ok: false, error: "not configured" };
    try {
      const response = await fetch(`${url}/health/ready`, {
        headers: { "x-admin-tools-token": token },
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) return { ok: false, error: `HTTP ${response.status}` };
      const payload = await response.json().catch(() => ({}));
      return { ok: true, version: payload.version };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message.slice(0, 200) : "unreachable" };
    }
  }

  private async get(path: string): Promise<any> {
    const url = this.baseUrl();
    const token = this.token();
    if (!url || !token) throw new ServiceUnavailableException("Admin tools service is not configured.");
    let response: Response;
    try {
      response = await fetch(`${url}${path}`, {
        headers: { "x-admin-tools-token": token },
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      throw new ServiceUnavailableException("Admin tools service is unavailable.");
    }
    if (!response.ok) {
      const text = await response.text().catch(() => "");
      throw new ServiceUnavailableException(text.slice(0, 300) || "Admin tools request failed.");
    }
    return response.json();
  }

  private async call(path: string, body: unknown): Promise<any> {
    const url = this.baseUrl();
    const token = this.token();
    if (!url || !token) throw new ServiceUnavailableException("Admin tools service is not configured.");
    let response: Response;
    try {
      response = await fetch(`${url}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-admin-tools-token": token },
        body: JSON.stringify(body ?? {}),
        signal: AbortSignal.timeout(30000),
      });
    } catch {
      throw new ServiceUnavailableException("Admin tools service is unavailable.");
    }
    if (!response.ok) {
      const text = await response.text().catch(() => "");
      throw new ServiceUnavailableException(text.slice(0, 300) || "Admin tools request failed.");
    }
    return response.json();
  }

  /**
   * Run one Python tool call and save the result with its evidence. A failed
   * call is saved as FAILED so system health can report it. The saved row is
   * advisory: nothing here changes a product's review status.
   */
  private async recheckWrite(sessionId: string): Promise<void> {
    await recheckAdminSessionForWrite(this.prisma, sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
  }

  /** Outcome-row write inside a transaction that first re-checks the session. */
  private async guardedRecord<T>(sessionId: string, write: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
      return write(tx);
    });
  }

  private isGuardRefusal(error: unknown): boolean {
    return error instanceof UnauthorizedException || error instanceof ForbiddenException;
  }

  async runAndRecord(
    tool: string,
    actorUserId: string | undefined,
    productId: string | null,
    invoke: () => Promise<any>,
    sessionId: string,
  ): Promise<any> {
    const started = Date.now();
    await this.recheckWrite(sessionId);
    try {
      const payload = await invoke();
      const latencyMs = Date.now() - started;
      const parsedAt = typeof payload?.analyzedAt === "string" ? new Date(payload.analyzedAt) : new Date();
      const analyzedAt = Number.isNaN(parsedAt.getTime()) ? new Date() : parsedAt;
      const run = await this.guardedRecord(sessionId, (tx) => tx.adminToolRun.create({
        data: {
          tool,
          productId: productId || null,
          adminUserId: actorUserId || null,
          serviceVersion: typeof payload?.serviceVersion === "string" ? payload.serviceVersion : null,
          modelVersion: typeof payload?.modelVersion === "string" ? payload.modelVersion : null,
          analyzedAt,
          latencyMs,
          status: "SUCCESS",
          result: JSON.parse(JSON.stringify(payload ?? {})),
        },
        select: { id: true, createdAt: true },
      }));
      return { ...payload, runId: run.id, savedAt: run.createdAt.toISOString() };
    } catch (error) {
      if (this.isGuardRefusal(error)) throw error;
      const message = error instanceof Error ? error.message.slice(0, 300) : "Tool call failed";
      await this.guardedRecord(sessionId, (tx) => tx.adminToolRun.create({
        data: {
          tool,
          productId: productId || null,
          adminUserId: actorUserId || null,
          latencyMs: Date.now() - started,
          status: "FAILED",
          error: message,
        },
      })).catch((recordError: unknown) => {
        // A revoked session records nothing and is refused outright; a
        // storage error must not mask the tool failure it describes.
        if (this.isGuardRefusal(recordError)) throw recordError;
        return undefined;
      });
      throw error;
    }
  }

  /** Save a queued background image job, keyed by its job id. */
  async recordJob(tool: string, actorUserId: string | undefined, productId: string | null, jobId: string, sessionId: string): Promise<void> {
    await this.guardedRecord(sessionId, (tx) => tx.adminToolRun.create({
      data: {
        tool,
        productId: productId || null,
        adminUserId: actorUserId || null,
        jobId,
        status: "QUEUED",
      },
    })).catch((error: unknown) => {
      if (this.isGuardRefusal(error)) throw error;
      return undefined;
    });
  }

  /** Copy the finished job outcome onto the saved run so failures stay visible. */
  async finishJob(tool: string, jobId: string, payload: any, job: any, sessionId: string): Promise<void> {
    const finished = job?.status === "done" || job?.status === "failed";
    if (!finished) return;
    const result = job?.result ? JSON.parse(JSON.stringify(job.result)) : null;
    const analyzedAt = typeof job?.result?.analyzedAt === "string" ? new Date(job.result.analyzedAt) : new Date();
    await this.guardedRecord(sessionId, (tx) => tx.adminToolRun.updateMany({
      where: { jobId, tool },
      data: {
        status: job.status === "done" ? "SUCCESS" : "FAILED",
        result: result ?? undefined,
        error: job.status === "failed" ? String(job.error ?? "Job failed").slice(0, 300) : null,
        serviceVersion: typeof payload?.serviceVersion === "string" ? payload.serviceVersion : null,
        modelVersion: typeof payload?.modelVersion === "string" ? payload.modelVersion : null,
        analyzedAt: Number.isNaN(analyzedAt.getTime()) ? new Date() : analyzedAt,
      },
    })).catch((error: unknown) => {
      if (this.isGuardRefusal(error)) throw error;
      return undefined;
    });
  }

  async history(query: { productId?: string; tool?: string; limit?: number }) {
    const take = Math.min(Math.max(Number(query.limit) || 20, 1), 100);
    const rows = await this.prisma.adminToolRun.findMany({
      where: {
        ...(query.productId ? { productId: query.productId } : {}),
        ...(query.tool ? { tool: query.tool } : {}),
      },
      orderBy: { createdAt: "desc" },
      take,
      select: {
        id: true,
        tool: true,
        productId: true,
        adminUserId: true,
        jobId: true,
        serviceVersion: true,
        modelVersion: true,
        analyzedAt: true,
        latencyMs: true,
        status: true,
        result: true,
        error: true,
        createdAt: true,
      },
    });
    return {
      runs: rows.map((row) => ({
        ...row,
        analyzedAt: row.analyzedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  /** 24-hour performance summary per tool for the system health monitor. */
  async runSummary() {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const groups = await this.prisma.adminToolRun.groupBy({
      by: ["tool", "status"],
      where: { createdAt: { gte: since } },
      _count: { _all: true },
      _avg: { latencyMs: true },
    });
    const tools: Record<string, { runs: number; failures: number; avgLatencyMs: number | null }> = {};
    let failures = 0;
    for (const group of groups) {
      const counts = group._count._all;
      const entry = tools[group.tool] ?? { runs: 0, failures: 0, avgLatencyMs: null };
      entry.runs += counts;
      if (group.status === "FAILED") {
        entry.failures += counts;
        failures += counts;
      }
      if (group._avg.latencyMs !== null && group._avg.latencyMs !== undefined) {
        entry.avgLatencyMs = Math.round(group._avg.latencyMs);
      }
      tools[group.tool] = entry;
    }
    const imageProcessingFailures = await this.prisma.adminToolRun.count({
      where: {
        createdAt: { gte: since },
        status: "FAILED",
        tool: { in: ["image-inspect", "image-moderate"] },
      },
    });
    return { windowHours: 24, tools, failureCount: failures, imageProcessingFailures };
  }

  quality(product: unknown) { return this.call("/analyze/quality", { product }); }
  duplicate(product: unknown, candidates: unknown[]) { return this.call("/analyze/duplicate", { product, candidates }); }
  price(product: unknown, priceHistory?: unknown[]) { return this.call("/analyze/price", { product, priceHistory: priceHistory ?? [] }); }
  seo(product: unknown) { return this.call("/analyze/seo", { product }); }
  bulkValidate(rows: unknown[], categories: unknown[]) { return this.call("/validate/bulk-import", { rows, categories }); }
  inspectImage(imageUrl?: string, imageBase64?: string) { return this.call("/inspect/image", { imageUrl, imageBase64 }); }
  moderateImage(imageUrl?: string, imageBase64?: string) { return this.call("/moderate/image", { imageUrl, imageBase64 }); }
  inventory(product: unknown, stockHistory?: unknown[]) { return this.call("/analyze/inventory", { product, stockHistory: stockHistory ?? [] }); }
  sellerListing(product: unknown, sellerHistory?: unknown[], salesData?: unknown) { return this.call("/analyze/seller-listing", { product, sellerHistory: sellerHistory ?? [], salesData: salesData ?? {} }); }
  recommendations(product: unknown, candidates?: unknown[]) { return this.call("/analyze/recommendations", { product, candidates: candidates ?? [] }); }
  reviewIntelligence(products: unknown[]) { return this.call("/analyze/review-intelligence", { products: products ?? [] }); }
  async submitImageJob(task: "inspect" | "moderate", imageUrl: string | undefined, imageBase64: string | undefined, sessionId: string) {
    await this.recheckWrite(sessionId);
    return this.call("/jobs/image", { task, imageUrl, imageBase64 });
  }
  async imageJob(jobId: string, sessionId: string) {
    // This read records the finished outcome (finishJob), so it re-checks
    // before the external call like the write routes do.
    await this.recheckWrite(sessionId);
    return this.get(`/jobs/${encodeURIComponent(jobId)}`);
  }
  imageJobStats() { return this.get("/jobs/stats"); }
}
