import {
  ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";

const CAPABILITY_STATUSES = ["LIVE", "PARTIAL", "PLANNED", "TARGET"] as const;
type CapabilityStatus = (typeof CAPABILITY_STATUSES)[number];

@Injectable()
export class PlatformService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Admin/Staff session check. Reads are open to any staff role; edits require
   * the ADMIN role or the explicit PLATFORM_WRITE permission on a STAFF user.
   */
  private async staffContext(authorization: string | undefined, permission?: string) {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("An administrator session is required.");
    const tokenHash = createHash("sha256").update(match[1]).digest("hex");
    const session = await this.prisma.customerSession.findFirst({
      where: {
        tokenHash, revokedAt: null, expiresAt: { gt: new Date() },
        user: { isActive: true, role: { in: ["ADMIN", "STAFF"] } },
      },
      select: { id: true, userId: true, user: { select: { role: true } } },
    });
    if (!session) throw new UnauthorizedException("An active administrator session is required.");
    if (permission && session.user.role !== "ADMIN") {
      const granted = await this.prisma.adminPermission.findUnique({
        where: { userId_permission: { userId: session.userId, permission } },
        select: { id: true },
      });
      if (!granted) throw new ForbiddenException("You do not have permission to change platform policies.");
    }
    await this.prisma.customerSession.updateMany({
      where: { id: session.id, revokedAt: null },
      data: { lastUsedAt: new Date() },
    });
    return { userId: session.userId };
  }

  private shape(
    capabilities: Array<{
      key: string; area: string; label: string; status: CapabilityStatus; summary: string;
      detail: string | null; sortOrder: number; updatedAt: Date;
    }>,
    supportSla: Array<{ priority: string; targetMinutes: number }>,
    launchPhases: Array<{ key: string; label: string; status: string; detail: string | null }>,
  ) {
    const items = capabilities.map((capability) => ({
      key: capability.key,
      area: capability.area,
      label: capability.label,
      status: capability.status,
      summary: capability.summary,
      detail: capability.detail,
      updatedAt: capability.updatedAt.toISOString(),
    }));
    const groupMap = new Map<string, typeof items>();
    for (const item of items) {
      const bucket = groupMap.get(item.area) ?? [];
      bucket.push(item);
      groupMap.set(item.area, bucket);
    }
    return {
      capabilities: items,
      groups: [...groupMap.entries()].map(([area, groupItems]) => ({ area, items: groupItems })),
      payments: items.filter((item) => item.key.startsWith("payment.")),
      supportSla: supportSla.map((target) => ({
        priority: target.priority,
        targetMinutes: target.targetMinutes,
      })),
      launchPhases,
      generatedAt: new Date().toISOString(),
    };
  }

  async getPublic() {
    const [capabilities, supportSla, launchPhases] = await Promise.all([
      this.prisma.platformCapability.findMany({
        orderBy: [{ area: "asc" }, { sortOrder: "asc" }],
        select: {
          key: true, area: true, label: true, status: true, summary: true,
          detail: true, sortOrder: true, updatedAt: true,
        },
      }),
      this.prisma.supportSlaTarget.findMany({ orderBy: { sortOrder: "asc" } }),
      this.prisma.launchPhase.findMany({ orderBy: { sortOrder: "asc" } }),
    ]);
    return this.shape(capabilities, supportSla, launchPhases);
  }

  async getAdmin(authorization: string | undefined) {
    await this.staffContext(authorization);
    const [overview, counts] = await Promise.all([
      this.getPublic(),
      this.queueCounts(),
    ]);
    return { ...overview, counts };
  }

  private async queueCounts() {
    const [products, images, applications, returns, orders, notifications, sellers] = await Promise.all([
      this.prisma.product.count({ where: { status: "PENDING_APPROVAL" } }),
      this.prisma.productImage.count({ where: { status: "PENDING" } }),
      this.prisma.sellerApplication.count({ where: { status: { in: ["PENDING", "UNDER_REVIEW"] } } }),
      this.prisma.returnRequest.count({ where: { status: { in: ["REQUESTED", "ITEM_RECEIVED"] } } }),
      this.prisma.order.count({ where: { status: "PENDING_SELLER_ACCEPTANCE" } }),
      this.prisma.adminNotification.count({ where: { readAt: null } }),
      this.prisma.sellerProfile.count({ where: { status: "APPROVED" } }),
    ]);
    return { products, images, applications, returns, orders, notifications, sellers };
  }

  async updateCapability(
    authorization: string | undefined,
    key: string,
    input: { status?: string; summary?: string },
  ) {
    const actor = await this.staffContext(authorization, "PLATFORM_WRITE");
    if (!CAPABILITY_STATUSES.includes(input.status as CapabilityStatus)) {
      throw new ConflictException("Choose a valid capability status.");
    }
    const summary = typeof input.summary === "string" ? input.summary.trim() : "";
    if (summary.length < 8 || summary.length > 500) {
      throw new ConflictException("The public summary must be between 8 and 500 characters.");
    }
    return this.prisma.$transaction(async (tx) => {
      const capability = await tx.platformCapability.findUnique({ where: { key }, select: { id: true, label: true } });
      if (!capability) throw new NotFoundException("Capability not found.");
      const updated = await tx.platformCapability.update({
        where: { id: capability.id },
        data: { status: input.status as CapabilityStatus, summary, updatedByUserId: actor.userId },
        select: { key: true, label: true, status: true, summary: true, updatedAt: true },
      });
      await tx.adminAuditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "PLATFORM_CAPABILITY_UPDATED",
          targetType: "PLATFORM_CAPABILITY",
          targetId: capability.id,
          metadata: { key, label: capability.label, status: updated.status, summary },
        },
      });
      return { capability: { ...updated, updatedAt: updated.updatedAt.toISOString() }, message: "Platform policy updated." };
    });
  }
}
