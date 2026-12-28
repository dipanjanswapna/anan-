import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { ADMIN_REVIEW_DECISIONS, reviewNeedsReason, type AdminReviewDecision } from "./pickup-policy";
import { adminWriteTx, type AdminWriteActor } from "./session-guard";

/**
 * Admin → Delivery → Seller pickup addresses.
 *
 * Only an Admin review sets VERIFIED / REJECTED / FLAGGED / SUSPENDED; every
 * decision writes a `PickupAddressAudit` row and an `AdminAuditLog` row. The
 * list shows the seller, usage count and the last audit rows; it never returns
 * customer PII.
 */
@Injectable()
export class AdminPickupService {
  constructor(private readonly prisma: PrismaService) {}

  async list(statusInput?: string) {
    const status = String(statusInput ?? "").trim().toUpperCase();
    const allowed = ["UNVERIFIED", "PENDING", "VERIFIED", "REJECTED", "FLAGGED", "SUSPENDED"];
    if (status && !allowed.includes(status)) throw new BadRequestException("Unknown pickup verification status.");
    const rows = (await this.prisma.sellerPickupAddress.findMany({
      where: { ...(status ? { verificationStatus: status as never } : {}) },
      orderBy: [{ verificationStatus: "asc" }, { createdAt: "desc" }],
      take: 200,
      include: {
        seller: { select: { id: true, storeName: true } },
        audits: { orderBy: { createdAt: "desc" }, take: 5 },
        _count: { select: { shipments: true } },
      },
    })) as unknown as Array<{
      id: string; sellerId: string; label: string; pickupType: string; businessName: string | null;
      contactName: string | null; phone: string | null; altPhone: string | null; addressLine: string;
      area: string | null; upazila: string | null; district: string | null; division: string | null;
      postalCode: string | null; landmark: string | null; mapLink: string | null; pickupDays: string[];
      startTime: string | null; endTime: string | null; preferredTime: string | null; instructions: string | null;
      riderInstructions: string | null; isActive: boolean; isDefault: boolean; verificationStatus: string;
      verificationNote: string | null; verifiedAt: Date | null; lastUsedAt: Date | null;
      createdAt: Date; updatedAt: Date;
      seller: { id: string; storeName: string };
      audits: Array<{ id: string; action: string; actorRole: string; note: string | null; createdAt: Date }>;
      _count: { shipments: number };
    }>;
    return {
      pickups: rows.map((row) => ({
        id: row.id,
        sellerId: row.sellerId,
        sellerName: row.seller.storeName,
        sellerSlug: null as string | null,
        label: row.label,
        pickupType: row.pickupType,
        businessName: row.businessName,
        contactName: row.contactName,
        phone: row.phone,
        altPhone: row.altPhone,
        addressLine: row.addressLine,
        area: row.area,
        upazila: row.upazila,
        district: row.district,
        division: row.division,
        postalCode: row.postalCode,
        landmark: row.landmark,
        mapLink: row.mapLink,
        pickupDays: row.pickupDays,
        startTime: row.startTime,
        endTime: row.endTime,
        preferredTime: row.preferredTime,
        instructions: row.instructions,
        riderInstructions: row.riderInstructions,
        isActive: row.isActive,
        isDefault: row.isDefault,
        verificationStatus: row.verificationStatus,
        verificationNote: row.verificationNote,
        verifiedAt: row.verifiedAt?.toISOString() ?? null,
        lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
        shipmentCount: row._count.shipments,
        audits: row.audits.map((audit) => ({
          id: audit.id, action: audit.action, actorRole: audit.actorRole, note: audit.note,
          createdAt: audit.createdAt.toISOString(),
        })),
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
    };
  }

  async review(actor: AdminWriteActor, id: string, decisionInput: string, note?: string) {
    const actorUserId = actor.userId;
    const decision = String(decisionInput ?? "").trim().toUpperCase() as AdminReviewDecision;
    if (!(decision in ADMIN_REVIEW_DECISIONS)) {
      throw new BadRequestException("Decision must be VERIFY, REJECT, FLAG or SUSPEND.");
    }
    const cleanNote = String(note ?? "").trim().slice(0, 500);
    if (reviewNeedsReason(decision) && !cleanNote) {
      throw new BadRequestException(`Add a reason for the ${decision.toLowerCase()} decision.`);
    }
    const row = await this.prisma.sellerPickupAddress.findUnique({ where: { id } });
    if (!row) throw new NotFoundException("Pickup address not found.");
    const next = ADMIN_REVIEW_DECISIONS[decision];
    const now = new Date();
    const updated = await adminWriteTx(this.prisma, actor, async (tx) => {
      const saved = await tx.sellerPickupAddress.update({
        where: { id },
        data: {
          verificationStatus: next,
          verificationNote: cleanNote || null,
          verifiedAt: decision === "VERIFY" ? now : row.verifiedAt,
          verifiedByUserId: actorUserId,
        },
      });
      await tx.pickupAddressAudit.create({
        data: {
          pickupAddressId: id,
          sellerId: row.sellerId,
          action: next,
          actorRole: "ADMIN",
          actorUserId,
          note: cleanNote || null,
          metadata: { previousStatus: row.verificationStatus, decision } as never,
        },
      });
      await tx.adminAuditLog.create({
        data: {
          actorUserId,
          action: `PICKUP_ADDRESS_${next}`,
          targetType: "SellerPickupAddress",
          targetId: id,
          metadata: { sellerId: row.sellerId, previousStatus: row.verificationStatus, decision, note: cleanNote || null },
        },
      });
      await tx.sellerNotification.create({
        data: {
          sellerProfileId: row.sellerId,
          type: "PICKUP_REVIEW",
          title: `Pickup address ${next.toLowerCase()}`,
          message: `${row.label || row.addressLine} was marked ${next.toLowerCase()} by Admin.${cleanNote ? ` Reason: ${cleanNote}` : ""}`,
        },
      });
      return saved;
    });
    return {
      pickup: {
        id: updated.id,
        verificationStatus: updated.verificationStatus,
        verificationNote: updated.verificationNote,
        verifiedAt: updated.verifiedAt?.toISOString() ?? null,
      },
      message: `Pickup address marked ${next.toLowerCase()}.`,
    };
  }
}
