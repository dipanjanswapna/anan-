import { Controller, Get, ServiceUnavailableException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { evaluateMediaStorage } from "../media/media-storage-preflight";

@Controller("health")
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  check() {
    return {
      status: "ok",
      service: "anan-api",
      timestamp: new Date().toISOString(),
    };
  }

  @Get("live")
  liveness() {
    return {
      status: "alive",
      service: "anan-api",
      timestamp: new Date().toISOString(),
    };
  }

  /** Deep health: DB latency + queue/incident counts (no secrets). */
  @Get("deep")
  async deep() {
    const started = Date.now();
    let database: string = "ok";
    try { await this.prisma.$queryRaw`SELECT 1`; } catch { database = "unavailable"; }
    const [openIncidents, pendingRecovery] = await Promise.all([
      this.prisma.systemIncident.count({ where: { status: { not: "RESOLVED" } } }).catch(() => -1),
      this.prisma.recoveryJob.count({ where: { status: { in: ["PENDING", "RUNNING"] } } }).catch(() => -1),
    ]);
    return {
      status: database === "ok" ? "ok" : "degraded",
      service: "anan-api",
      database, dbLatencyMs: Date.now() - started,
      queues: { openIncidents, pendingRecoveryJobs: pendingRecovery },
      mediaStorage: evaluateMediaStorage(process.env).driver,
      timestamp: new Date().toISOString(),
    };
  }

  @Get("ready")
  async readiness() {
    // KI-091 plan item 8: production with local-only media storage is
    // degraded (uploads lost on deploy/restart) but must not fail readiness:
    // this route is the Render healthCheckPath, and failing it would take a
    // service that legitimately lacks storage vars yet out of rotation.
    const media = evaluateMediaStorage(process.env);
    const mediaStorage = media.degraded
      ? "local_only_degraded"
      : media.driver === "local"
        ? "local"
        : "ok";
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return {
        status: "ready",
        service: "anan-api",
        degraded: media.degraded,
        dependencies: { database: "ok", mediaStorage },
        timestamp: new Date().toISOString(),
      };
    } catch {
      throw new ServiceUnavailableException({
        status: "not_ready",
        service: "anan-api",
        degraded: media.degraded,
        dependencies: { database: "unavailable", mediaStorage },
        timestamp: new Date().toISOString(),
      });
    }
  }
}
