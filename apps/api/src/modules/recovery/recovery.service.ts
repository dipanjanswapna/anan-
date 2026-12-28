import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";
import { decideRecoveryRetry } from "../../common/recovery-policy";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { lockAdminSessionForWrite } from "../customers/customer-session";

export interface EnqueueRecoveryJobInput {
  jobKey: string;
  operation: string;
  relatedEntityType?: string;
  relatedEntityId?: string;
  incidentId?: string;
  payload?: Prisma.InputJsonValue;
  maxAttempts?: number;
  financialExposure?: boolean;
}

export interface RecoveryJobListFilter {
  status?: string;
  operation?: string;
  page?: number;
  limit?: number;
}

const MAX_LIMIT = 100;

/**
 * Session-guard exceptions: enqueue/claim/complete/fail are worker writes
 * with no user session (the processor and incident/payment paths call
 * them), so there is no session to re-check. The one admin write route,
 * retry, is guarded in-transaction below.
 */
@Injectable()
export class RecoveryService {
  private readonly logger = new Logger(RecoveryService.name);

  constructor(private readonly prisma: PrismaService) {}

  async enqueue(input: EnqueueRecoveryJobInput) {
    const maxAttempts = input.maxAttempts && input.maxAttempts > 0 ? input.maxAttempts : undefined;
    return this.prisma.recoveryJob.upsert({
      where: { jobKey: input.jobKey },
      create: {
        jobKey: input.jobKey,
        operation: input.operation,
        status: "PENDING",
        maxAttempts: maxAttempts ?? 8,
        relatedEntityType: input.relatedEntityType ?? null,
        relatedEntityId: input.relatedEntityId ?? null,
        incidentId: input.incidentId ?? null,
        payload: input.payload,
      },
      update: {
        // A re-enqueue must not resurrect a completed job or overwrite a
        // job that is already being processed.
        status: undefined,
      },
    });
  }

  async list(filter: RecoveryJobListFilter) {
    const page = Math.max(1, Math.floor(filter.page ?? 1));
    const limit = Math.min(MAX_LIMIT, Math.max(1, Math.floor(filter.limit ?? 25)));
    const where: Prisma.RecoveryJobWhereInput = {};
    if (filter.status) where.status = filter.status;
    if (filter.operation) where.operation = filter.operation;
    const [rows, total] = await Promise.all([
      this.prisma.recoveryJob.findMany({
        where,
        orderBy: [{ status: "asc" }, { availableAt: "asc" }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.recoveryJob.count({ where }),
    ]);
    return { jobs: rows, pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) } };
  }

  async detail(id: string) {
    const job = await this.prisma.recoveryJob.findUnique({ where: { id } });
    if (!job) throw new NotFoundException("Recovery job not found.");
    return job;
  }

  async claim(jobId: string, workerId: string, leaseMs = 120_000) {
    const now = new Date();
    const lease = new Date(now.getTime() + leaseMs);
    const result = await this.prisma.recoveryJob.updateMany({
      where: { id: jobId, status: "PENDING", availableAt: { lte: now } },
      data: { status: "PROCESSING", attempts: { increment: 1 }, lockedBy: workerId, leaseExpiresAt: lease },
    });
    if (result.count !== 1) return null;
    return this.prisma.recoveryJob.findUnique({ where: { id: jobId } });
  }

  async complete(jobId: string, workerId: string, note?: string) {
    const now = new Date();
    const result = await this.prisma.recoveryJob.updateMany({
      where: { id: jobId, lockedBy: workerId, status: "PROCESSING" },
      data: { status: "COMPLETED", completedAt: now, lockedBy: null, leaseExpiresAt: null, lastError: note ?? null },
    });
    if (result.count !== 1) throw new NotFoundException("Recovery job not found or not owned by this worker.");
    return this.prisma.recoveryJob.findUnique({ where: { id: jobId } });
  }

  async fail(jobId: string, workerId: string, error: unknown, financialExposure = false) {
    const job = await this.prisma.recoveryJob.findUnique({ where: { id: jobId } });
    if (!job) throw new NotFoundException("Recovery job not found.");
    const decision = decideRecoveryRetry({
      operation: job.operation,
      attemptCount: job.attempts,
      maxAttempts: job.maxAttempts,
      financialExposure,
    });
    const message = error instanceof Error ? error.message : String(error);
    const now = new Date();
    if (decision.deadLetter) {
      await this.prisma.recoveryJob.updateMany({
        where: { id: jobId, lockedBy: workerId },
        data: { status: "DEAD_LETTER", lockedBy: null, leaseExpiresAt: null, lastError: message.slice(0, 500) },
      });
      return this.prisma.recoveryJob.findUnique({ where: { id: jobId } });
    }
    const availableAt = new Date(now.getTime() + decision.delayMs);
    await this.prisma.recoveryJob.updateMany({
      where: { id: jobId, lockedBy: workerId },
      data: { status: "PENDING", availableAt, lockedBy: null, leaseExpiresAt: null, lastError: message.slice(0, 500) },
    });
    return this.prisma.recoveryJob.findUnique({ where: { id: jobId } });
  }

  async retry(jobId: string, sessionId: string) {
    return this.prisma.$transaction(async (tx) => {
      // Mirror the controller's upfront PLATFORM_MANAGE check inside the
      // writing transaction, before the job is requeued.
      await lockAdminSessionForWrite(tx, sessionId, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
      const job = await tx.recoveryJob.findUnique({ where: { id: jobId } });
      if (!job) throw new NotFoundException("Recovery job not found.");
      return tx.recoveryJob.update({
        where: { id: jobId },
        data: { status: "PENDING", availableAt: new Date(), lockedBy: null, leaseExpiresAt: null },
      });
    });
  }
}