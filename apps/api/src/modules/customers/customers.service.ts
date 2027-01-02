import { BadRequestException, ConflictException, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { validateGeoIds } from "../../common/bd-geo";
import { isValidBdMobile, normalizeBdPhone } from "../../common/bd-phone";
import { createHash } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { CreateCustomerAddressDto } from "./dto/create-customer-address.dto";
import { UpdateCustomerAddressDto } from "./dto/update-customer-address.dto";
import { UpdateCustomerProfileDto } from "./dto/update-customer-profile.dto";
import { PromotionsService } from "../promotions/promotions.service";
import { AuthEmailsService } from "../auth/auth-emails.service";
import { EmailVerificationService } from "../auth/email-verification.service";
import { POINTS_EXPIRY_MONTHS } from "./loyalty-policy";
import { PAISA_PER_POINT_VALUE } from "./loyalty.service";
import { lockSessionForWrite, lockUserSessionsForWrite, revokeSessionsLocked } from "./customer-session";

@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly promotions: PromotionsService,
    private readonly authEmails?: AuthEmailsService,
    private readonly emailVerification?: EmailVerificationService,
  ) {}

  private async customerId(authorization?: string): Promise<string> {
    return (await this.customerSession(authorization)).userId;
  }

  private async customerSession(authorization?: string): Promise<{ sessionId: string; userId: string }> {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("A valid customer session is required.");
    const tokenHash = createHash("sha256").update(match[1]).digest("hex");
    const session = await this.prisma.customerSession.findFirst({
      where: {
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { role: "CUSTOMER", isActive: true },
      },
      select: { id: true, userId: true },
    });
    if (!session) throw new UnauthorizedException("Your session has expired. Please sign in again.");
    await this.prisma.customerSession.updateMany({
      where: { id: session.id, revokedAt: null },
      data: { lastUsedAt: new Date() },
    });
    return { sessionId: session.id, userId: session.userId };
  }

  async profile(authorization?: string) {
    const userId = await this.customerId(authorization);
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true, phone: true, role: true, emailVerifiedAt: true, phoneVerifiedAt: true, createdAt: true, passwordHash: true },
    });
    if (!user) throw new UnauthorizedException("Customer account not found.");
    const { passwordHash, ...safeUser } = user;
    return { user: { ...safeUser, hasPassword: Boolean(passwordHash) } };
  }

  async updateProfile(authorization: string | undefined, input: UpdateCustomerProfileDto) {
    const { sessionId, userId } = await this.customerSession(authorization);
    const current = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, normalizedEmail: true },
    });
    const nextEmail = input.email !== undefined ? input.email.trim().toLowerCase() : undefined;
    const previousEmail = current?.email ?? null;
    const emailChanged = nextEmail !== undefined && nextEmail !== (current?.normalizedEmail ?? previousEmail ?? "");
    try {
      const user = await this.prisma.$transaction(async (tx) => {
        await lockSessionForWrite(tx, sessionId, { role: "CUSTOMER" });
        return tx.user.update({
        where: { id: userId },
        data: {
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(nextEmail !== undefined
            ? { email: nextEmail, normalizedEmail: nextEmail, ...(emailChanged ? { emailVerifiedAt: null } : {}) }
            : {}),
        },
        select: { id: true, name: true, email: true, phone: true, role: true, emailVerifiedAt: true, phoneVerifiedAt: true, createdAt: true },
        });
      });
      let verificationEmailSent = false;
      if (emailChanged && nextEmail) {
        if (this.emailVerification) {
          try {
            verificationEmailSent = (await this.emailVerification.requestForUser(userId)).sent;
          } catch {
            verificationEmailSent = false;
          }
        }
        await this.authEmails?.sendEmailChanged(previousEmail, nextEmail);
      }
      return {
        user,
        verificationEmailSent,
        message: emailChanged
          ? verificationEmailSent
            ? "Your profile has been updated. Check your new email for a verification link."
            : "Your profile has been updated. You can resend the verification link from account security."
          : "Your profile has been updated.",
      };
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
        throw new ConflictException("This email address is already linked to another account.");
      }
      throw error;
    }
  }


  async loyalty(authorization?: string) {
    const userId = await this.customerId(authorization);
    const account = await this.prisma.loyaltyAccount.findUnique({
      where: { userId },
      select: {
        pointsBalance: true,
        lifetimeSpendPaisa: true,
        tier: true,
        updatedAt: true,
        entries: {
          orderBy: { createdAt: "desc" },
          take: 25,
          select: { id: true, type: true, points: true, amountPaisa: true, description: true, createdAt: true },
        },
      },
    });
    const current = account ?? {
      pointsBalance: 0,
      lifetimeSpendPaisa: BigInt(0),
      tier: "BRONZE" as const,
      updatedAt: null,
      entries: [],
    };
    const thresholds = { BRONZE: BigInt(0), SILVER: BigInt(500_000), GOLD: BigInt(1_500_000), PLATINUM: BigInt(3_000_000) };
    const nextTier = current.tier === "BRONZE" ? "SILVER" : current.tier === "SILVER" ? "GOLD" : current.tier === "GOLD" ? "PLATINUM" : null;
    const nextThreshold = nextTier ? thresholds[nextTier] : null;
    return {
      membership: {
        tier: current.tier,
        pointsBalance: current.pointsBalance,
        lifetimeSpendPaisa: current.lifetimeSpendPaisa.toString(),
        nextTier,
        spendToNextTierPaisa: nextThreshold === null ? "0" : (nextThreshold > current.lifetimeSpendPaisa ? nextThreshold - current.lifetimeSpendPaisa : BigInt(0)).toString(),
        earnRule: "1 point for every full ৳100 of delivered merchandise value (after discounts, before delivery; calculated per seller order)",
        redemptionRule: `100 points = ৳${(PAISA_PER_POINT_VALUE * 100n) / 100n} off at checkout, capped at the goods total after discounts. The redemption value is borne by the seller(s) of the order, never by ANAN.`,
        expiryRule: `Points expire ${POINTS_EXPIRY_MONTHS} months after they are earned`,
        pointsExpiryMonths: POINTS_EXPIRY_MONTHS,
        updatedAt: current.updatedAt?.toISOString() ?? null,
      },
      ledger: current.entries.map((entry) => ({
        ...entry,
        amountPaisa: entry.amountPaisa.toString(),
        createdAt: entry.createdAt.toISOString(),
      })),
      tierBenefits: [
        { tier: "BRONZE", minimumSpendPaisa: "0", benefits: ["Bronze member status", "Earn 1 point per full ৳100 on delivered orders — same rate at every tier"] },
        { tier: "SILVER", minimumSpendPaisa: "500000", benefits: ["Silver member status", "Earn 1 point per full ৳100 on delivered orders — same rate at every tier"] },
        { tier: "GOLD", minimumSpendPaisa: "1500000", benefits: ["Gold member status", "Earn 1 point per full ৳100 on delivered orders — same rate at every tier"] },
        { tier: "PLATINUM", minimumSpendPaisa: "3000000", benefits: ["Platinum member status", "Earn 1 point per full ৳100 on delivered orders — same rate at every tier"] },
      ],
    };
  }

  /**
   * Active promotion codes for the account portal. Kept at this path for the
   * existing portal, but every code comes from the central promotion engine and
   * is redeemable at checkout.
   */
  async coupons(authorization?: string) {
    await this.customerId(authorization);
    return this.promotions.offers(authorization);
  }

  /**
   * Wallet balance is summed from the append-only ledger, never stored, so the
   * headline figure always matches the transactions underneath it.
   */
  async wallet(authorization?: string) {
    const userId = await this.customerId(authorization);
    const [transactions, credited, debited] = await Promise.all([
      this.prisma.walletTransaction.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        take: 100,
        select: { id: true, type: true, amountPaisa: true, description: true, reference: true, createdAt: true },
      }),
      this.prisma.walletTransaction.aggregate({ where: { userId, type: "CREDIT" }, _sum: { amountPaisa: true } }),
      this.prisma.walletTransaction.aggregate({ where: { userId, type: "DEBIT" }, _sum: { amountPaisa: true } }),
    ]);
    const creditedPaisa = credited._sum.amountPaisa ?? BigInt(0);
    const debitedPaisa = debited._sum.amountPaisa ?? BigInt(0);
    return {
      balancePaisa: (creditedPaisa - debitedPaisa).toString(),
      creditedPaisa: creditedPaisa.toString(),
      debitedPaisa: debitedPaisa.toString(),
      transactions: transactions.map((entry) => ({
        ...entry,
        amountPaisa: entry.amountPaisa.toString(),
        createdAt: entry.createdAt.toISOString(),
      })),
      topUpEnabled: false,
      notice: "Refunds and goodwill credits land here once issued. Wallet top-ups are not enabled yet.",
    };
  }

  /**
   * Orders hold the customer with ON DELETE RESTRICT, so the account is closed
   * rather than erased: identity is anonymised, sessions and shopping state are
   * cleared, and the order history stays intact for accounting.
   */
  async deleteAccount(authorization?: string) {
    const { sessionId, userId } = await this.customerSession(authorization);
    const openSellerOrders = await this.prisma.sellerOrder.count({
      where: {
        order: { userId },
        status: { in: ["PENDING_ACCEPTANCE", "ACCEPTED", "PROCESSING", "SHIPPED"] },
      },
    });
    if (openSellerOrders > 0) {
      throw new ConflictException(
        "You still have orders in progress. Wait until they are delivered or cancelled before closing your account.",
      );
    }
    await this.prisma.$transaction(async (tx) => {
      await lockUserSessionsForWrite(tx, sessionId, userId);
      await revokeSessionsLocked(tx, { userId });
      await tx.cartItem.deleteMany({ where: { userId } });
      await tx.wishlistItem.deleteMany({ where: { userId } });
      await tx.customerAddress.deleteMany({ where: { userId } });
      await tx.user.update({
        where: { id: userId },
        data: {
          isActive: false,
          name: "Closed ANAN account",
          email: null,
          normalizedEmail: null,
          phone: null,
          normalizedPhone: null,
          emailVerifiedAt: null,
          phoneVerifiedAt: null,
        },
      });
    });
    return {
      deleted: true,
      message:
        "Your account is closed and you have been signed out. Order records are kept for accounting, without your name, phone or email.",
    };
  }

  async listAddresses(authorization?: string) {
    const userId = await this.customerId(authorization);
    const addresses = await this.prisma.customerAddress.findMany({
      where: { userId },
      orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
    });
    return { addresses };
  }

  async createAddress(authorization: string | undefined, input: CreateCustomerAddressDto) {
    const { sessionId, userId } = await this.customerSession(authorization);
    const phone = normalizeBdPhone(input.phone);
    if (!isValidBdMobile(phone)) throw new BadRequestException("Enter a valid Bangladeshi mobile number for the recipient, for example 01700000000.");
    const altPhone = input.altPhone ? normalizeBdPhone(input.altPhone) : "";
    if (altPhone && !isValidBdMobile(altPhone)) throw new BadRequestException("The alternate phone is not a valid Bangladeshi mobile number.");
    const geo = validateGeoIds({ divisionId: input.divisionId ?? null, districtId: input.districtId ?? null, upazilaId: input.upazilaId ?? null, postcodeId: input.postcodeId ?? null });
    if (!geo.ok) throw new BadRequestException(geo.errors.join(" "));
    const makeDefault = input.isDefault === true || !(await this.prisma.customerAddress.findFirst({ where: { userId }, select: { id: true } }));
    const address = await this.prisma.$transaction(async (tx) => {
      await lockSessionForWrite(tx, sessionId, { role: "CUSTOMER" });
      if (makeDefault) await tx.customerAddress.updateMany({ where: { userId }, data: { isDefault: false } });
      const created = await tx.customerAddress.create({
        data: {
          userId,
          label: input.label?.trim() || "Home",
          addressType: input.addressType ?? "HOME",
          recipientName: input.recipientName.trim(),
          phone,
          altPhone: altPhone || null,
          deliveryNote: input.deliveryNote?.trim() || null,
          division: input.division.trim(),
          district: input.district.trim(),
          upazila: input.upazila.trim(),
          area: input.area.trim(),
          addressLine: input.addressLine.trim(),
          postalCode: input.postalCode?.trim() || null,
          divisionId: input.divisionId ?? null,
          districtId: input.districtId ?? null,
          upazilaId: input.upazilaId ?? null,
          unionId: input.unionId ?? null,
          cityCorporationId: input.cityCorporationId ?? null,
          postcodeId: input.postcodeId ?? null,
          latitude: input.latitude ?? null,
          longitude: input.longitude ?? null,
          isDefault: makeDefault,
        },
      });
      await tx.customerAddressAudit.create({
        data: {
          addressId: created.id,
          customerId: userId,
          action: "CREATED",
          changedFields: Object.keys(created),
          snapshot: created as never,
        },
      });
      return created;
    });
    return { address, message: "Delivery address saved." };
  }

  async updateAddress(authorization: string | undefined, id: string, input: UpdateCustomerAddressDto) {
    const { sessionId, userId } = await this.customerSession(authorization);
    const existing = await this.prisma.customerAddress.findFirst({
      where: { id, userId },
      select: { id: true, isDefault: true, divisionId: true, districtId: true, upazilaId: true, postcodeId: true },
    });
    if (!existing) throw new NotFoundException("Address not found.");
    const before = await this.prisma.customerAddress.findFirst({ where: { id, userId } });
    if (input.phone !== undefined && !isValidBdMobile(input.phone)) throw new BadRequestException("Enter a valid Bangladeshi mobile number for the recipient, for example 01700000000.");
    if (input.altPhone && !isValidBdMobile(input.altPhone)) throw new BadRequestException("The alternate phone is not a valid Bangladeshi mobile number.");
    const geo = validateGeoIds({
      divisionId: input.divisionId ?? existing.divisionId,
      districtId: input.districtId ?? existing.districtId,
      upazilaId: input.upazilaId ?? existing.upazilaId,
      postcodeId: input.postcodeId ?? existing.postcodeId,
    });
    if (!geo.ok) throw new BadRequestException(geo.errors.join(" "));
    const address = await this.prisma.$transaction(async (tx) => {
      await lockSessionForWrite(tx, sessionId, { role: "CUSTOMER" });
      if (input.isDefault === true) await tx.customerAddress.updateMany({ where: { userId }, data: { isDefault: false } });
      const updated = await tx.customerAddress.update({
        where: { id },
        data: {
          ...(input.label !== undefined ? { label: input.label.trim() } : {}),
          ...(input.addressType !== undefined ? { addressType: input.addressType } : {}),
          ...(input.recipientName !== undefined ? { recipientName: input.recipientName.trim() } : {}),
          ...(input.phone !== undefined ? { phone: normalizeBdPhone(input.phone) } : {}),
          ...(input.altPhone !== undefined ? { altPhone: input.altPhone.trim() ? normalizeBdPhone(input.altPhone) : null } : {}),
          ...(input.deliveryNote !== undefined ? { deliveryNote: input.deliveryNote.trim() || null } : {}),
          ...(input.division !== undefined ? { division: input.division.trim() } : {}),
          ...(input.district !== undefined ? { district: input.district.trim() } : {}),
          ...(input.upazila !== undefined ? { upazila: input.upazila.trim() } : {}),
          ...(input.area !== undefined ? { area: input.area.trim() } : {}),
          ...(input.addressLine !== undefined ? { addressLine: input.addressLine.trim() } : {}),
          ...(input.postalCode !== undefined ? { postalCode: input.postalCode.trim() || null } : {}),
          ...(input.divisionId !== undefined ? { divisionId: input.divisionId } : {}),
          ...(input.districtId !== undefined ? { districtId: input.districtId } : {}),
          ...(input.upazilaId !== undefined ? { upazilaId: input.upazilaId } : {}),
          ...(input.unionId !== undefined ? { unionId: input.unionId } : {}),
          ...(input.cityCorporationId !== undefined ? { cityCorporationId: input.cityCorporationId } : {}),
          ...(input.postcodeId !== undefined ? { postcodeId: input.postcodeId } : {}),
          ...(input.latitude !== undefined ? { latitude: input.latitude } : {}),
          ...(input.longitude !== undefined ? { longitude: input.longitude } : {}),
          ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
        },
      });
      if (input.isDefault === false && existing.isDefault) {
        // Exclude the address that was just un-defaulted, otherwise it can be
        // selected again by the createdAt ordering and remain the default.
        const next = await tx.customerAddress.findFirst({
          where: { userId, id: { not: id } },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: { id: true },
        });
        if (next) await tx.customerAddress.update({ where: { id: next.id }, data: { isDefault: true } });
      }
      const prior = (before ?? {}) as Record<string, unknown>;
      const after = updated as unknown as Record<string, unknown>;
      const changedFields = Object.keys(updated).filter((key) => !["updatedAt", "createdAt"].includes(key) && String(prior[key] ?? "") !== String(after[key] ?? ""));
      await tx.customerAddressAudit.create({
        data: {
          addressId: updated.id,
          customerId: userId,
          action: "UPDATED",
          changedFields,
          snapshot: updated as never,
        },
      });
      return updated;
    });
    return { address, message: "Delivery address updated." };
  }

  async deleteAddress(authorization: string | undefined, id: string) {
    const { sessionId, userId } = await this.customerSession(authorization);
    const existing = await this.prisma.customerAddress.findFirst({ where: { id, userId } });
    if (!existing) throw new NotFoundException("Address not found.");
    await this.prisma.$transaction(async (tx) => {
      await lockSessionForWrite(tx, sessionId, { role: "CUSTOMER" });
      await tx.customerAddressAudit.create({
        data: {
          addressId: existing.id,
          customerId: userId,
          action: "DELETED",
          changedFields: [],
          snapshot: existing as never,
        },
      });
      await tx.customerAddress.delete({ where: { id } });
      if (existing.isDefault) {
        const next = await tx.customerAddress.findFirst({
          where: { userId },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: { id: true },
        });
        if (next) await tx.customerAddress.update({ where: { id: next.id }, data: { isDefault: true } });
      }
    });
    return { deleted: true, message: "Delivery address deleted." };
  }

  async followedStores(authorization?: string) {
    const userId = await this.customerId(authorization);
    const follows = await this.prisma.storeFollower.findMany({
      where: { userId, seller: { status: "APPROVED", isPublished: true } },
      orderBy: { createdAt: "desc" },
      include: {
        seller: {
          select: {
            id: true, storeName: true, storeSlug: true, logoUrl: true, tagline: true,
            verifiedAt: true, businessCategory: true,
            _count: { select: { followers: true } },
          },
        },
      },
    });
    return {
      stores: follows.map((follow) => ({
        id: follow.seller.id,
        storeName: follow.seller.storeName,
        storeSlug: follow.seller.storeSlug,
        logoUrl: follow.seller.logoUrl,
        tagline: follow.seller.tagline,
        businessCategory: follow.seller.businessCategory,
        verified: Boolean(follow.seller.verifiedAt),
        followerCount: follow.seller._count.followers,
        followedAt: follow.createdAt,
      })),
    };
  }

  async followStore(authorization: string | undefined, sellerId: string) {
    const { sessionId, userId } = await this.customerSession(authorization);
    const seller = await this.prisma.sellerProfile.findFirst({
      where: { id: sellerId, status: "APPROVED", isPublished: true },
      select: { id: true, storeName: true },
    });
    if (!seller) throw new NotFoundException("Store not found.");
    await this.prisma.$transaction(async (tx) => {
      await lockSessionForWrite(tx, sessionId, { role: "CUSTOMER" });
      await tx.storeFollower.upsert({
        where: { sellerId_userId: { sellerId, userId } },
        create: { sellerId, userId },
        update: {},
      });
    });
    return { following: true, message: `You are following ${seller.storeName}.` };
  }

  async unfollowStore(authorization: string | undefined, sellerId: string) {
    const { sessionId, userId } = await this.customerSession(authorization);
    await this.prisma.$transaction(async (tx) => {
      await lockSessionForWrite(tx, sessionId, { role: "CUSTOMER" });
      await tx.storeFollower.deleteMany({ where: { sellerId, userId } });
    });
    return { following: false, message: "Store unfollowed." };
  }
}
