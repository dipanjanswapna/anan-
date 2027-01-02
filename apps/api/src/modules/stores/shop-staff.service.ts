import { presenceLabel, shouldWriteHeartbeat } from "./presence-rules";
import { BadRequestException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { StoreAuth } from "./store-auth.service";
import { ROLE_PRESETS, staffCan, vacationActive } from "./staff-rules";

/** Shop staff management (owner-only) + vacation mode + staff workspace. */
@Injectable()
export class ShopStaffService {
  constructor(private readonly prisma: PrismaService, private readonly auth: StoreAuth) {}

  private async owner(authorization?: string) {
    const seller = await this.auth.seller(authorization);
    if (!seller.isOwner) throw new ForbiddenException("Only the shop owner can manage staff. / শুধু মালিক কর্মচারী পরিচালনা করতে পারবেন।");
    return seller;
  }
  private async audit(storeId: string, actorId: string, eventType: string, metadata: Record<string, unknown>) {
    await this.prisma.sellerAuthorizationAudit.create({
      data: { actorId, actorType: "OWNER", storeId, eventType, outcome: "SUCCESS", metadata: metadata as never },
    }).catch(() => undefined);
  }

  async listStaff(authorization?: string) {
    const seller = await this.owner(authorization);
    const [staff, invites] = await Promise.all([
      this.prisma.sellerStaff.findMany({ where: { storeId: seller.id }, orderBy: { createdAt: "asc" } }).catch(() => []),
      this.prisma.shopStaffInvite.findMany({ where: { storeId: seller.id, status: "PENDING" }, orderBy: { createdAt: "desc" } }).catch(() => []),
    ]);
    const users = await this.prisma.user.findMany({
      where: { id: { in: staff.map((s) => s.userId) } }, select: { id: true, name: true, email: true, phone: true },
    }).catch(() => []);
    const byId = new Map(users.map((u) => [u.id, u]));
    return {
      presets: Object.entries(ROLE_PRESETS).map(([key, v]) => ({ key, labelBn: v.labelBn, labelEn: v.labelEn, permissions: v.permissions })),
      staff: staff.map((s) => ({ id: s.id, userId: s.userId, name: byId.get(s.userId)?.name ?? null,
        email: byId.get(s.userId)?.email ?? null, phone: byId.get(s.userId)?.phone ?? null,
        rolePreset: s.rolePreset, permissionSet: s.permissionSet, status: s.status,
        lastLoginAt: s.lastLoginAt?.toISOString() ?? null })),
      invites: invites.map((i) => ({ id: i.id, email: i.email, phone: i.phone, rolePreset: i.rolePreset,
        expiresAt: i.expiresAt.toISOString(), status: i.status })),
    };
  }

  async invite(authorization: string | undefined, input: { email?: string; phone?: string; rolePreset: string; permissionSet?: Record<string, unknown> }) {
    const seller = await this.owner(authorization);
    if (!input.email?.trim() && !input.phone?.trim())
      throw new BadRequestException({ message: "Email or mobile is required.", field: "email",
        fieldErrors: [{ field: "email", messageEn: "Enter staff email or mobile.", messageBn: "কর্মচারীর ইমেইল বা মোবাইল লিখুন।" }] });
    if (!ROLE_PRESETS[input.rolePreset]) throw new BadRequestException("Choose a valid role. / সঠিক ভূমিকা বেছে নিন।");
    const token = randomBytes(32).toString("base64url");
    const invite = await this.prisma.shopStaffInvite.create({
      data: { storeId: seller.id, email: input.email?.trim().toLowerCase() || null, phone: input.phone?.trim() || null,
        rolePreset: input.rolePreset, permissionSet: (input.permissionSet ?? null) as never,
        tokenHash: createHash("sha256").update(token).digest("hex"),
        expiresAt: new Date(Date.now() + 7 * 24 * 3600_000), invitedByUserId: seller.userId },
    });
    await this.audit(seller.id, seller.userId, "STAFF_INVITED", { inviteId: invite.id, rolePreset: input.rolePreset });
    // Token shown once to the owner to share; only its hash is stored.
    return { inviteId: invite.id, inviteToken: token, expiresAt: invite.expiresAt.toISOString(),
      messageBn: "আমন্ত্রণ তৈরি হয়েছে। এই কোড কর্মচারীকে দিন — ৭ দিনের মধ্যে গ্রহণ করতে হবে।" };
  }

  /** Staff accepts with own account (signed in) + invite token. */
  async accept(authorization: string | undefined, input: { token: string }) {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("Sign in with your own account first. / নিজের অ্যাকাউন্টে সাইন ইন করুন।");
    const session = await this.prisma.customerSession.findFirst({
      where: { tokenHash: createHash("sha256").update(match[1]).digest("hex"), revokedAt: null, expiresAt: { gt: new Date() }, user: { isActive: true } },
      select: { userId: true },
    });
    if (!session) throw new UnauthorizedException("Session expired. Sign in again.");
    const invite = await this.prisma.shopStaffInvite.findUnique({
      where: { tokenHash: createHash("sha256").update(input.token ?? "").digest("hex") },
    }).catch(() => null);
    if (!invite || invite.status !== "PENDING" || invite.expiresAt <= new Date())
      throw new BadRequestException({ message: "Invite is invalid or expired.", field: "token",
        fieldErrors: [{ field: "token", messageEn: "Ask the shop owner for a new invite.", messageBn: "মালিকের কাছে নতুন আমন্ত্রণ চান।" }] });
    const shop = await this.prisma.sellerProfile.findUnique({ where: { id: invite.storeId }, select: { userId: true, storeName: true } });
    if (shop?.userId === session.userId) throw new BadRequestException("You are the shop owner. / আপনি নিজেই মালিক।");
    const staff = await this.prisma.$transaction(async (tx) => {
      const row = await tx.sellerStaff.upsert({
        where: { storeId_userId: { storeId: invite.storeId, userId: session.userId } },
        create: { storeId: invite.storeId, userId: session.userId, rolePreset: invite.rolePreset,
          permissionSet: invite.permissionSet as never, status: "ACTIVE", invitedByUserId: invite.invitedByUserId },
        update: { rolePreset: invite.rolePreset, permissionSet: invite.permissionSet as never, status: "ACTIVE" },
      });
      await tx.shopStaffInvite.update({ where: { id: invite.id }, data: { status: "ACCEPTED", acceptedByUserId: session.userId } });
      return row;
    });
    await this.audit(invite.storeId, session.userId, "STAFF_ACCEPTED", { staffId: staff.id });
    return { accepted: true, storeName: shop?.storeName, rolePreset: invite.rolePreset,
      messageBn: `আপনি ${shop?.storeName ?? "দোকান"}-এর কর্মচারী হিসেবে যোগ দিয়েছেন।` };
  }

  async updateStaff(authorization: string | undefined, staffId: string, input: { status?: string; rolePreset?: string; permissionSet?: Record<string, unknown> }) {
    const seller = await this.owner(authorization);
    const staff = await this.prisma.sellerStaff.findFirst({ where: { id: staffId, storeId: seller.id } }).catch(() => null);
    if (!staff) throw new NotFoundException("Staff not found in your shop.");
    const status = input.status && ["ACTIVE", "SUSPENDED", "REVOKED"].includes(input.status) ? input.status : staff.status;
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.sellerStaff.update({ where: { id: staffId }, data: {
        status, rolePreset: input.rolePreset && ROLE_PRESETS[input.rolePreset] ? input.rolePreset : staff.rolePreset,
        permissionSet: (input.permissionSet ?? staff.permissionSet) as never,
      } });
      if (status !== "ACTIVE") {
        // Instant revoke: kill the staff member's sessions.
        await tx.customerSession.updateMany({ where: { userId: staff.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      }
      return row;
    });
    await this.audit(seller.id, seller.userId, `STAFF_${status}`, { staffId, rolePreset: updated.rolePreset });
    return { id: updated.id, status: updated.status, rolePreset: updated.rolePreset };
  }

  /** Multi-shop staff switcher data. */
  async myShops(authorization?: string) {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("Sign in required.");
    const session = await this.prisma.customerSession.findFirst({
      where: { tokenHash: createHash("sha256").update(match[1]).digest("hex"), revokedAt: null, expiresAt: { gt: new Date() } },
      select: { userId: true, user: { select: { sellerProfile: { select: { id: true, storeName: true, storeSlug: true } } } } },
    });
    if (!session) throw new UnauthorizedException("Session expired.");
    const memberships = await this.prisma.sellerStaff.findMany({
      where: { userId: session.userId, status: "ACTIVE" }, select: { storeId: true, rolePreset: true },
    }).catch(() => []);
    const shops = await this.prisma.sellerProfile.findMany({
      where: { id: { in: memberships.map((m) => m.storeId) } }, select: { id: true, storeName: true, storeSlug: true },
    }).catch(() => []);
    return { ownShop: session.user.sellerProfile, staffShops: shops.map((s) => ({ ...s, rolePreset: memberships.find((m) => m.storeId === s.id)?.rolePreset })) };
  }

  /** Panel heartbeat: owner or any authorised staff; throttled write. */
  async heartbeat(authorization: string | undefined) {
    const seller = await this.auth.seller(authorization);
    const profile = await this.prisma.sellerProfile.findUnique({ where: { id: seller.sellerProfileId }, select: { lastSeenAt: true } });
    const now = new Date();
    if (shouldWriteHeartbeat(profile?.lastSeenAt ?? null, now)) {
      await this.prisma.sellerProfile.update({ where: { id: seller.sellerProfileId }, data: { lastSeenAt: now } });
    }
    return { ok: true, presence: presenceLabel(now, now) };
  }

  async setVacation(authorization: string | undefined, input: { vacationMode: boolean; vacationStartsAt?: string | null; vacationEndsAt?: string | null; vacationMessage?: string | null; chatAutoReply?: string | null }) {
    const seller = await this.auth.seller(authorization);
    if (!seller.isOwner && !staffCan(seller, "shop", "edit"))
      throw new ForbiddenException("You cannot change shop settings. / দোকানের সেটিং বদলানোর অনুমতি নেই।");
    const updated = await this.prisma.sellerProfile.update({
      where: { id: seller.id },
      data: { vacationMode: Boolean(input.vacationMode),
        vacationStartsAt: input.vacationStartsAt ? new Date(input.vacationStartsAt) : null,
        vacationEndsAt: input.vacationEndsAt ? new Date(input.vacationEndsAt) : null,
        vacationMessage: input.vacationMessage?.trim() || null,
        ...(input.chatAutoReply !== undefined ? { chatAutoReply: input.chatAutoReply?.trim() || null } : {}) },
      select: { vacationMode: true, vacationStartsAt: true, vacationEndsAt: true, vacationMessage: true, chatAutoReply: true },
    });
    return { ...updated, vacationActive: vacationActive(updated),
      messageBn: updated.vacationMode ? "ছুটির মোড চালু — নতুন অর্ডার বন্ধ, পুরনো অর্ডার চলবে।" : "দোকান খোলা আছে।" };
  }
}
