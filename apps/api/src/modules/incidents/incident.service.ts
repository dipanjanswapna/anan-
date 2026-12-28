import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { lockAdminSessionForWrite } from "../customers/customer-session";
import { RecoveryService } from "../recovery/recovery.service";
import { classifyFailure, FailureCategory, FailureSeverity, RecoveryPolicy } from "../../common/failure-classification";
import {
  canTransitionIncident,
  higherSeverity,
  incidentKey,
  isTerminalIncidentStatus,
  nextRecoveryState,
  sanitizeIncidentMessage,
  shouldEscalateIncident,
  type IncidentStatus,
} from "../../common/incident-rules";

export interface RecordIncidentInput {
  code?: string;
  title?: string;
  message?: string;
  category?: FailureCategory;
  severity?: FailureSeverity;
  subsystem?: string;
  relatedEntityType?: string;
  relatedEntityId?: string;
  orderId?: string;
  paymentId?: string;
  shipmentId?: string;
  sellerId?: string;
  customerId?: string;
  provider?: string;
  financialExposure?: boolean;
  recoveryPolicy?: RecoveryPolicy;
}

export interface IncidentListFilter {
  status?: string;
  severity?: string;
  category?: string;
  search?: string;
  page?: number;
  limit?: number;
}

const MAX_LIMIT = 100;

@Injectable()
export class IncidentService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly recovery?: RecoveryService,
  ) {}

  /**
   * Record a failure. Repeated failures with the same correlation key update
   * the existing incident instead of creating duplicates.
   *
   * Session-guard exception: this is a system/worker write (delivery,
   * payments and outbox dead-letter paths call it with no user session), so
   * there is no session to re-check. The admin transition routes below are
   * guarded in-transaction instead.
   */
  async record(input: RecordIncidentInput) {
    const classification = classifyFailure({
      code: input.code,
      affectedMoney: input.financialExposure,
    });
    const category = input.category ?? classification.category;
    const severity = input.severity ?? classification.severity;
    const recoveryPolicy = input.recoveryPolicy ?? classification.recoveryPolicy;
    const key = incidentKey({
      category,
      errorCode: input.code,
      subsystem: input.subsystem,
      relatedEntityType: input.relatedEntityType,
      relatedEntityId: input.relatedEntityId,
      provider: input.provider,
    });
    const now = new Date();
    const message = sanitizeIncidentMessage(input.message);
    const title = (input.title ?? input.code ?? "System failure").slice(0, 200);

    const existing = await this.prisma.systemIncident.findUnique({ where: { incidentKey: key } });
    if (existing) {
      const nextSeverity = higherSeverity(existing.severity as FailureSeverity, severity);
      const ageMinutes = Math.max(0, Math.floor((now.getTime() - existing.firstOccurrenceAt.getTime()) / 60000));
      const attemptCount = existing.attemptCount + 1;
      const escalation = existing.escalationRequired || shouldEscalateIncident({
        severity: nextSeverity,
        attemptCount,
        ageMinutes,
        recoveryPolicy,
        financialExposure: input.financialExposure || existing.financialExposure,
      });
      const reopened = isTerminalIncidentStatus(existing.status as IncidentStatus);
      const updated = await this.prisma.systemIncident.update({
        where: { id: existing.id },
        data: {
          severity: nextSeverity,
          status: reopened ? "OPEN" : existing.status,
          sanitizedMessage: message || existing.sanitizedMessage,
          lastOccurrenceAt: now,
          attemptCount,
          escalationRequired: escalation,
          financialExposure: input.financialExposure || existing.financialExposure,
          recoveryPolicy,
          resolvedAt: reopened ? null : existing.resolvedAt,
          resolvedByUserId: reopened ? null : existing.resolvedByUserId,
        },
      });
      await this.prisma.incidentAction.create({
        data: {
          incidentId: existing.id,
          action: reopened ? "REOPENED" : "OCCURRENCE_RECORDED",
          note: message || null,
          metadata: { attemptCount, severity: nextSeverity },
        },
      });
      await this.enqueueRecoveryJobBestEffort(key, existing.id, input);
      return updated;
    }

    const escalation = shouldEscalateIncident({
      severity,
      attemptCount: 1,
      ageMinutes: 0,
      recoveryPolicy,
      financialExposure: input.financialExposure,
    });
    const created = await this.prisma.$transaction(async (tx) => {
      const created = await tx.systemIncident.create({
        data: {
          incidentKey: key,
          category,
          severity,
          status: "OPEN",
          title,
          errorCode: input.code ?? null,
          sanitizedMessage: message || null,
          subsystem: input.subsystem ?? null,
          relatedEntityType: input.relatedEntityType ?? null,
          relatedEntityId: input.relatedEntityId ?? null,
          orderId: input.orderId ?? null,
          paymentId: input.paymentId ?? null,
          shipmentId: input.shipmentId ?? null,
          sellerId: input.sellerId ?? null,
          customerId: input.customerId ?? null,
          provider: input.provider ?? null,
          financialExposure: Boolean(input.financialExposure),
          recoveryPolicy,
          recoveryState: "NONE",
          attemptCount: 1,
          firstOccurrenceAt: now,
          lastOccurrenceAt: now,
          escalationRequired: escalation,
        },
      });
      await tx.incidentAction.create({
        data: {
          incidentId: created.id,
          action: "CREATED",
          note: message || null,
          metadata: { severity, category },
        },
      });
      return created;
    });
    await this.enqueueRecoveryJobBestEffort(key, created.id, input);
    return created;
  }

  private async enqueueRecoveryJobBestEffort(jobKey: string, incidentId: string, input: RecordIncidentInput): Promise<void> {
    if (!this.recovery) return;
    try {
      await this.recovery.enqueue({
        jobKey: `recovery:${jobKey}`,
        operation: "INCIDENT_REPLAY",
        relatedEntityType: input.relatedEntityType,
        relatedEntityId: input.relatedEntityId,
        incidentId,
        payload: { code: input.code, subsystem: input.subsystem } as any,
      });
    } catch (error) {
      // Incident recording must not fail because recovery enqueue failed.
    }
  }

  async list(filter: IncidentListFilter) {
    const page = Math.max(1, Math.floor(filter.page ?? 1));
    const limit = Math.min(MAX_LIMIT, Math.max(1, Math.floor(filter.limit ?? 25)));
    const where: Prisma.SystemIncidentWhereInput = {};
    if (filter.status) where.status = filter.status;
    if (filter.severity) where.severity = filter.severity;
    if (filter.category) where.category = filter.category;
    if (filter.search) {
      const search = filter.search.trim().slice(0, 100);
      if (search) {
        where.OR = [
          { title: { contains: search, mode: "insensitive" } },
          { errorCode: { contains: search, mode: "insensitive" } },
          { relatedEntityId: { contains: search, mode: "insensitive" } },
          { orderId: { contains: search, mode: "insensitive" } },
        ];
      }
    }
    const [rows, total] = await Promise.all([
      this.prisma.systemIncident.findMany({
        where,
        orderBy: [{ escalationRequired: "desc" }, { lastOccurrenceAt: "desc" }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.systemIncident.count({ where }),
    ]);
    return {
      incidents: rows,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  async detail(id: string) {
    const incident = await this.prisma.systemIncident.findUnique({
      where: { id },
      include: { actions: { orderBy: { createdAt: "asc" } } },
    });
    if (!incident) throw new NotFoundException("Incident not found.");
    return incident;
  }

  async transition(
    id: string,
    to: IncidentStatus,
    input: { actorUserId?: string; sessionId: string; note?: string; evidence?: Prisma.InputJsonValue },
  ) {
    const incident = await this.prisma.systemIncident.findUnique({ where: { id } });
    if (!incident) throw new NotFoundException("Incident not found.");
    if (!canTransitionIncident(incident.status as IncidentStatus, to)) {
      throw new ConflictException(`Incident cannot move from ${incident.status} to ${to}.`);
    }
    if ((to === "RESOLVED" || to === "CLOSED") && !input.note?.trim() && !input.evidence) {
      throw new BadRequestException("A resolution note or evidence is required.");
    }
    return this.prisma.$transaction(async (tx) => {
      // Mirror the controller's upfront PLATFORM_MANAGE check inside the
      // writing transaction: a session revoked (or permission removed)
      // after that check must not land the transition.
      await lockAdminSessionForWrite(tx, input.sessionId, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
      const updated = await tx.systemIncident.update({
        where: { id },
        data: {
          status: to,
          resolvedAt: to === "RESOLVED" || to === "CLOSED" ? new Date() : null,
          resolvedByUserId: to === "RESOLVED" || to === "CLOSED" ? input.actorUserId ?? null : null,
          resolutionEvidence: input.evidence ?? incident.resolutionEvidence ?? undefined,
        },
      });
      await tx.incidentAction.create({
        data: {
          incidentId: id,
          actorUserId: input.actorUserId ?? null,
          action: `STATUS_${to}`,
          note: input.note?.trim().slice(0, 1000) || null,
          metadata: input.evidence ? { evidence: input.evidence } : undefined,
        },
      });
      return updated;
    });
  }

  /**
   * Session-guard exception: no route calls this; it is the recovery
   * processor's outcome callback and runs without a user session.
   */
  async recordRecoveryOutcome(
    id: string,
    outcome: "RETRY_SCHEDULED" | "RECOVERED" | "FAILED" | "MANUAL_REQUIRED",
    input: { actorUserId?: string; note?: string } = {},
  ) {
    const incident = await this.prisma.systemIncident.findUnique({ where: { id } });
    if (!incident) throw new NotFoundException("Incident not found.");
    const recoveryState = nextRecoveryState({ current: incident.recoveryState, outcome });
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.systemIncident.update({
        where: { id },
        data: {
          recoveryState,
          status: outcome === "RECOVERED" ? "RESOLVED" : incident.status,
          resolvedAt: outcome === "RECOVERED" ? new Date() : incident.resolvedAt,
          resolvedByUserId: outcome === "RECOVERED" ? input.actorUserId ?? null : incident.resolvedByUserId,
        },
      });
      await tx.incidentAction.create({
        data: {
          incidentId: id,
          actorUserId: input.actorUserId ?? null,
          action: `RECOVERY_${outcome}`,
          note: input.note?.trim().slice(0, 1000) || null,
        },
      });
      return updated;
    });
  }
}
