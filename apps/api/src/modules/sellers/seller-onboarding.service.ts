import {
  ConflictException, Injectable, NotFoundException, Optional, UnauthorizedException,
} from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { AdminAccessService } from "../auth/admin-access.service";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";

const SETTINGS_ID = "default";

export type SellerOnboardingSettingsShape = {
  id: string;
  enabled: boolean;
  phoneRequired: boolean;
  otpEnabled: boolean;
  emailVerificationRequired: boolean;
  manualApproval: boolean;
  waitingListEnabled: boolean;
  businessDocsRequired: boolean;
  autoApproval: boolean;
  maxPending: number;
  dailyLimit: number;
  weeklyLimit: number;
  monthlyLimit: number;
  perCategoryLimit: number;
  cooldownHours: number;
  updatedAt: Date;
  updatedByUserId: string | null;
};

@Injectable()
export class SellerOnboardingService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly access?: AdminAccessService,
  ) {}

  private adminAccess(): AdminAccessService {
    return this.access ?? new AdminAccessService(this.prisma);
  }

  async getSettings(): Promise<SellerOnboardingSettingsShape> {
    try {
      const row = await this.prisma.sellerOnboardingSettings.upsert({
        where: { id: SETTINGS_ID },
        create: { id: SETTINGS_ID },
        update: {},
      });
      return row as SellerOnboardingSettingsShape;
    } catch {
      // Table may not exist yet (pre-migration). Fall back to defaults so the
      // storefront keeps working; admin settings persistence requires the migration.
      return {
        id: SETTINGS_ID, enabled: false, phoneRequired: true, otpEnabled: true,
        emailVerificationRequired: true, manualApproval: true, waitingListEnabled: true,
        businessDocsRequired: false, autoApproval: false, maxPending: 50, dailyLimit: 10,
        weeklyLimit: 50, monthlyLimit: 150, perCategoryLimit: 10, cooldownHours: 24,
        updatedAt: new Date(), updatedByUserId: null,
      };
    }
  }

  async publicConfig() {
    const settings = await this.getSettings();
    const pending = await this.prisma.sellerApplication.count({ where: { status: { in: ["PENDING", "UNDER_REVIEW"] } } });
    const available = settings.enabled && pending < settings.maxPending;
    return {
      enabled: settings.enabled,
      available,
      phoneRequired: settings.phoneRequired,
      otpEnabled: settings.otpEnabled && settings.phoneRequired,
      emailVerificationRequired: settings.emailVerificationRequired,
      manualApproval: settings.manualApproval,
      waitingListEnabled: settings.waitingListEnabled,
      businessDocsRequired: settings.businessDocsRequired,
      autoApproval: settings.autoApproval,
      maxPending: settings.maxPending,
      pendingCount: pending,
      remainingCapacity: Math.max(0, settings.maxPending - pending),
      message: settings.enabled
        ? available
          ? "New applications may start, subject to the configured rules and capacity."
          : "Application capacity reached. Please try again later or join the waiting list."
        : "Seller applications are currently closed.",
      generatedAt: new Date().toISOString(),
    };
  }

  async getAdminSettings(authorization: string | undefined) {
    await this.adminAccess().require(authorization, ADMIN_PERMISSIONS.CATALOG_MANAGE);
    const settings = await this.getSettings();
    return { settings };
  }

  async updateSettings(authorization: string | undefined, input: Partial<SellerOnboardingSettingsShape> & { reason?: string }) {
    const actor = await this.adminAccess().require(authorization, ADMIN_PERMISSIONS.CATALOG_MANAGE);
    const current = await this.getSettings();
    const next = {
      enabled: typeof input.enabled === "boolean" ? input.enabled : current.enabled,
      phoneRequired: typeof input.phoneRequired === "boolean" ? input.phoneRequired : current.phoneRequired,
      otpEnabled: typeof input.otpEnabled === "boolean" ? input.otpEnabled : current.otpEnabled,
      emailVerificationRequired: typeof input.emailVerificationRequired === "boolean" ? input.emailVerificationRequired : current.emailVerificationRequired,
      manualApproval: typeof input.manualApproval === "boolean" ? input.manualApproval : current.manualApproval,
      waitingListEnabled: typeof input.waitingListEnabled === "boolean" ? input.waitingListEnabled : current.waitingListEnabled,
      businessDocsRequired: typeof input.businessDocsRequired === "boolean" ? input.businessDocsRequired : current.businessDocsRequired,
      autoApproval: typeof input.autoApproval === "boolean" ? input.autoApproval : current.autoApproval,
      maxPending: typeof input.maxPending === "number" && input.maxPending > 0 ? input.maxPending : current.maxPending,
      dailyLimit: typeof input.dailyLimit === "number" && input.dailyLimit > 0 ? input.dailyLimit : current.dailyLimit,
      weeklyLimit: typeof input.weeklyLimit === "number" && input.weeklyLimit > 0 ? input.weeklyLimit : current.weeklyLimit,
      monthlyLimit: typeof input.monthlyLimit === "number" && input.monthlyLimit > 0 ? input.monthlyLimit : current.monthlyLimit,
      perCategoryLimit: typeof input.perCategoryLimit === "number" && input.perCategoryLimit > 0 ? input.perCategoryLimit : current.perCategoryLimit,
      cooldownHours: typeof input.cooldownHours === "number" && input.cooldownHours >= 0 ? input.cooldownHours : current.cooldownHours,
    };
    // OTP cannot be on when phone is not required.
    if (!next.phoneRequired) next.otpEnabled = false;
    const updated = await this.prisma.sellerOnboardingSettings.update({
      where: { id: SETTINGS_ID },
      data: { ...next, updatedByUserId: actor.id },
    });
    await this.prisma.adminAuditLog.create({
      data: {
        actorUserId: actor.id,
        action: "SELLER_ONBOARDING_SETTINGS_UPDATED",
        targetType: "SELLER_ONBOARDING_SETTINGS",
        targetId: SETTINGS_ID,
        metadata: { previous: current, next, reason: input.reason ?? null },
      },
    });
    return { settings: updated, message: "Seller onboarding settings updated." };
  }

  async joinWaitlist(input: { email: string; phone?: string; interestCategory?: string; notify?: boolean }) {
    const email = input.email.trim().toLowerCase();
    if (!email) throw new ConflictException("Email is required.");
    const existing = await this.prisma.sellerApplicationWaitlist.findFirst({
      where: { email, status: "WAITING" },
      select: { id: true },
    });
    if (existing) return { message: "You are already on the waiting list.", alreadyListed: true };
    const row = await this.prisma.sellerApplicationWaitlist.create({
      data: {
        email,
        phone: input.phone?.trim() || null,
        interestCategory: input.interestCategory?.trim() || null,
        notify: input.notify !== false,
      },
      select: { id: true, joinedAt: true },
    });
    return { message: "Added to the waiting list.", alreadyListed: false, waitlist: row };
  }

  /**
   * Capacity + duplicate checks performed before creating an application.
   * Throws ConflictException when blocked.
   */
  async enforceCapacityAndDuplicates(input: {
    email: string;
    phone: string;
    businessCategorySlug?: string | null;
  }) {
    const settings = await this.getSettings();
    if (!settings.enabled) {
      throw new ConflictException("Seller applications are currently closed.");
    }
    const pending = await this.prisma.sellerApplication.count({ where: { status: { in: ["PENDING", "UNDER_REVIEW"] } } });
    if (pending >= settings.maxPending) {
      throw new ConflictException("Application capacity reached. Please join the waiting list.");
    }
    // daily/weekly/monthly limits
    const now = new Date();
    const dayAgo = new Date(now.getTime() - 24 * 3600 * 1000);
    const weekAgo = new Date(now.getTime() - 7 * 24 * 3600 * 1000);
    const monthAgo = new Date(now.getTime() - 30 * 24 * 3600 * 1000);
    const [daily, weekly, monthly] = await Promise.all([
      this.prisma.sellerApplication.count({ where: { createdAt: { gte: dayAgo } } }),
      this.prisma.sellerApplication.count({ where: { createdAt: { gte: weekAgo } } }),
      this.prisma.sellerApplication.count({ where: { createdAt: { gte: monthAgo } } }),
    ]);
    if (daily >= settings.dailyLimit) throw new ConflictException("Daily application limit reached. Please try again tomorrow.");
    if (weekly >= settings.weeklyLimit) throw new ConflictException("Weekly application limit reached.");
    if (monthly >= settings.monthlyLimit) throw new ConflictException("Monthly application limit reached.");
    if (input.businessCategorySlug) {
      const catCount = await this.prisma.sellerApplication.count({
        where: { businessCategorySlug: input.businessCategorySlug, status: { in: ["PENDING", "UNDER_REVIEW"] } },
      });
      if (catCount >= settings.perCategoryLimit) throw new ConflictException("Application limit reached for this category.");
    }
    // duplicate active application by email/phone
    const orConditions: Array<Record<string, unknown>> = [{ email: input.email }];
    if (input.phone) orConditions.push({ phone: input.phone });
    const existing = await this.prisma.sellerApplication.findFirst({
      where: { OR: orConditions as never, status: { in: ["PENDING", "UNDER_REVIEW"] } },
      select: { id: true },
    });
    if (existing) throw new ConflictException("An active application already exists for this email or phone.");
    // cooldown after rejection
    if (settings.cooldownHours > 0) {
      const cooldownSince = new Date(now.getTime() - settings.cooldownHours * 3600 * 1000);
      const rejected = await this.prisma.sellerApplication.findFirst({
        where: { OR: orConditions as never, status: "REJECTED", updatedAt: { gte: cooldownSince } },
        select: { id: true },
      });
      if (rejected) throw new ConflictException("You recently had an application rejected. Please try again later.");
    }
    return settings;
  }
}
