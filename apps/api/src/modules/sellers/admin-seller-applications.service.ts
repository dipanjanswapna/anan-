import {
  ConflictException, Injectable, NotFoundException, Optional, UnauthorizedException,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { AdminAccessService } from "../auth/admin-access.service";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { ReviewSellerApplicationDto } from "./dto/review-seller-application.dto";
import { lockAdminSessionForWrite } from "../customers/customer-session";

const REVIEW_PERMISSION = "SELLER_APPLICATIONS_REVIEW";

@Injectable()
export class AdminSellerApplicationsService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly access?: AdminAccessService,
  ) {}

private adminAccess(): AdminAccessService {
    return this.access ?? new AdminAccessService(this.prisma);
  }

  private async adminContext(authorization?: string) {
    const actor = await this.adminAccess().require(authorization, ADMIN_PERMISSIONS.CATALOG_MANAGE);
    return { userId: actor.id, role: actor.role, sessionId: actor.sessionId };
  }

  async list(authorization?: string, status?: string) {
    await this.adminContext(authorization);
    const allowed = ["PENDING", "UNDER_REVIEW", "APPROVED", "REJECTED"];
    if (status && !allowed.includes(status)) throw new ConflictException("Invalid application status filter.");
    const applications = await this.prisma.sellerApplication.findMany({
      where: status ? { status: status as "PENDING" | "UNDER_REVIEW" | "APPROVED" | "REJECTED" } : {},
      orderBy: { createdAt: "asc" }, take: 100,
    });
    return { applications };
  }

  async review(authorization: string | undefined, id: string, input: ReviewSellerApplicationDto) {
    const actor = await this.adminContext(authorization);
    return this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
      const application = await tx.sellerApplication.findUnique({ where: { id } });
      if (!application) throw new NotFoundException("Seller application not found.");
      if (application.status === "APPROVED" || application.status === "REJECTED") {
        throw new ConflictException("This application has already reached a final decision.");
      }
      let provisionedUserId: string | null = null;
      if (input.action === "APPROVED") {
        const byPhone = application.phone
          ? await tx.user.findUnique({ where: { phone: application.phone }, include: { sellerProfile: true } })
          : null;
        const byEmail = await tx.user.findUnique({ where: { email: application.email }, include: { sellerProfile: true } });
        if (byPhone && byEmail && byPhone.id !== byEmail.id) {
          throw new ConflictException("The application phone and email belong to different accounts. Manual identity review is required.");
        }
        const existing = byPhone ?? byEmail;
        if (existing && (
          existing.role !== "SELLER" || existing.sellerProfile ||
          (existing.email !== null && existing.email !== application.email) ||
          (existing.phone !== null && existing.phone !== (application.phone ?? undefined))
        )) {
          throw new ConflictException("An account already uses this phone or email. Resolve identity linking manually before approval.");
        }
        // The password chosen with the application becomes the seller's login
        // password. An existing account that already has a password keeps it.
        const sellerUser = existing
          ? await tx.user.update({
              where: { id: existing.id },
              data: {
                name: existing.name ?? application.contactName,
                email: existing.email ?? application.email,
                normalizedEmail: existing.email ?? application.email,
                phone: existing.phone ?? application.phone,
                normalizedPhone: existing.phone ?? application.phone,
                ...(existing.passwordHash || !application.passwordHash ? {} : { passwordHash: application.passwordHash }),
              },
              select: { id: true },
            })
          : await tx.user.create({
              data: {
                name: application.contactName,
                email: application.email,
                normalizedEmail: application.email,
                phone: application.phone,
                normalizedPhone: application.phone,
                role: "SELLER",
                isActive: true,
                passwordHash: application.passwordHash ?? undefined,
              },
              select: { id: true },
            });
        provisionedUserId = sellerUser.id;
        // A new store starts on ANAN's platform default commission.
        const policy = await tx.commissionPolicy.upsert({
          where: { id: "platform" },
          create: { id: "platform" },
          update: {},
        });
        await tx.sellerProfile.create({
          data: {
            userId: sellerUser.id,
            storeName: application.storeName,
            storeSlug: application.storeSlug,
            status: "APPROVED",
            commissionRateBps: policy.defaultRateBps,
          },
        });
      }
      const updated = await tx.sellerApplication.update({
        where: { id },
        data: { status: input.action, reviewNotes: input.notes?.trim() || null, reviewedAt: new Date(), reviewedByUserId: actor.userId },
        select: { id: true, status: true, reviewNotes: true, reviewedAt: true, reviewedByUserId: true },
      });
      await tx.adminAuditLog.create({
        data: {
          actorUserId: actor.userId,
          action: input.action === "APPROVED" ? "SELLER_APPLICATION_APPROVED" : input.action === "REJECTED" ? "SELLER_APPLICATION_REJECTED" : "SELLER_APPLICATION_MARKED_UNDER_REVIEW",
          targetType: "SELLER_APPLICATION", targetId: id,
          metadata: { provisionedUserId, notesProvided: Boolean(input.notes?.trim()) },
        },
      });
      return {
        application: updated, sellerAccountProvisioned: Boolean(provisionedUserId),
        message: input.action === "APPROVED"
          ? application.passwordHash
            ? "Application approved. The seller can now sign in with the email or mobile number and the password set during application."
            : "Application approved. Seller account is provisioned; the seller can sign in with the email or mobile number and the password set during application."
          : input.action === "REJECTED" ? "Application rejected." : "Application moved to review.",
      };
    }, { isolationLevel: "Serializable" });
  }
}
