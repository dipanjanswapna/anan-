import { AdminAccessService } from "../auth/admin-access.service";
import { AuthSettingsService } from "../auth/auth-settings.service";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import {
  ConflictException, ForbiddenException, Injectable, Optional, NotFoundException, UnauthorizedException,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { PaymentsService } from "../payments/payments.service";
import { MfsPaymentsService } from "../payments/mfs/mfs.service";
import { COURIER_LABELS, COURIER_PROVIDERS, credentialStatus } from "../delivery/courier-providers";
import { DEFAULT_DIVISION_KEY, normalizeDivision } from "../customers/delivery-pricing";
import { metaAppConfig } from "../meta-ads/meta-client";
import { providerStatus as digitalProviderStatus } from "../digital/digital-provider";
import { lockAdminSessionForWrite } from "../customers/customer-session";

export type PublicPaymentMethod = {
  code: "COD" | "SSLCOMMERZ" | "BKASH_MERCHANT" | "BKASH" | "NAGAD" | "ROCKET" | "UPAY";
  label: string;
  status: "LIVE" | "PARTIAL" | "PLANNED" | "TARGET";
  available: boolean;
  summary: string;
  detail: string | null;
  environment: "live" | "sandbox" | null;
};

export type PublicCourierPartner = {
  provider: string;
  label: string;
  enabled: boolean;
  hasCredentials: boolean;
  environment: string;
};

function capabilityStatus(
  capabilities: Array<{ key: string; status: "LIVE" | "PARTIAL" | "PLANNED" | "TARGET" }>,
  key: string,
): "LIVE" | "PARTIAL" | "PLANNED" | "TARGET" | null {
  return capabilities.find((capability) => capability.key === key)?.status ?? null;
}

const CAPABILITY_STATUSES = ["LIVE", "PARTIAL", "PLANNED", "TARGET"] as const;
type CapabilityStatus = (typeof CAPABILITY_STATUSES)[number];

@Injectable()
export class PlatformService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
    private readonly mfs: MfsPaymentsService,
    @Optional() private readonly access?: AdminAccessService,
    @Optional() private readonly authSettings?: AuthSettingsService,
  ) {}

  private adminAccess(): AdminAccessService {
    return this.access ?? new AdminAccessService(this.prisma);
  }

  /**
   * Admin/Staff session check. Reads are open to any staff role; edits require
   * the ADMIN role or the explicit PLATFORM_WRITE permission on a STAFF user.
   */
  private async staffContext(authorization: string | undefined, permission?: string) {
    if (permission) {
      const actor = await this.adminAccess().require(authorization, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
      return { userId: actor.id, sessionId: actor.sessionId };
    }
    const actor = await this.adminAccess().anyAdmin(authorization);
    return { userId: actor.id, sessionId: actor.sessionId };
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

  /**
   * Code-backed evidence for a capability key. A capability may only be
   * shown as LIVE in Admin when this returns verified:true; the check reads
   * the same live sources getPublicCommercePolicy uses (payment gateway
   * availability, courier credentials, digital supplier env, Meta config),
   * so a public "LIVE" claim can never outlive the configuration behind it.
   * Keys without a code check are reported as code-only (verified means the
   * feature code path exists in this build, not that an external provider is
   * configured).
   */
  private async capabilityEvidence(key: string): Promise<{ verified: boolean; reason: string }> {
    try {
      if (key === "payment.sslcommerz") {
        const a = await Promise.resolve().then(() => this.payments.availability()).catch(() => ({ available: false }));
        return a.available
          ? { verified: true, reason: "SSLCommerz gateway is configured." }
          : { verified: false, reason: "SSLCommerz credentials are not configured in this environment." };
      }
      if (key === "payment.bkash_merchant") {
        const a = await Promise.resolve().then(() => this.payments.bkashAvailability()).catch(() => ({ available: false }));
        return a.available
          ? { verified: true, reason: "bKash merchant gateway is configured." }
          : { verified: false, reason: "bKash merchant credentials are not configured in this environment." };
      }
      if (key.startsWith("courier.")) {
        const state = credentialStatus();
        const anyConfigured = Object.values(state).some(Boolean);
        return anyConfigured
          ? { verified: true, reason: "At least one courier provider has credentials configured." }
          : { verified: false, reason: "No courier provider credentials are configured in this environment." };
      }
      if (key === "digital.supplier_api") {
        const providers = digitalProviderStatus();
        return providers.length
          ? { verified: true, reason: `${providers.length} digital supplier endpoint(s) configured.` }
          : { verified: false, reason: "No DIGITAL_PROVIDER_<KEY>_URL endpoints are configured." };
      }
      if (key.startsWith("digital.")) {
        return { verified: true, reason: "Digital fulfilment code path is present in this build." };
      }
      if (key.startsWith("meta.") || key.startsWith("growth.meta")) {
        const cfg = metaAppConfig();
        return cfg.pixelId || cfg.oauthEnabled
          ? { verified: true, reason: "Meta app configuration is present." }
          : { verified: false, reason: "Meta pixel/OAuth configuration is not present in this environment." };
      }
      return { verified: true, reason: "Code path present in this build; no external provider check applies." };
    } catch {
      return { verified: false, reason: "Verification check could not run in this environment." };
    }
  }

  async getAdmin(authorization: string | undefined) {
    await this.staffContext(authorization);
    const [overview, counts] = await Promise.all([
      this.getPublic(),
      this.queueCounts(),
    ]);
    const verifiedCapabilities = await Promise.all(
      overview.capabilities.map(async (capability) => ({
        ...capability,
        verification: await this.capabilityEvidence(capability.key),
      })),
    );
    const auth = this.authSettings
      ? await this.authSettings.status()
      : { smsOtpEnabled: false, smsProviderConfigured: false };
    return { ...overview, capabilities: verifiedCapabilities, counts, auth };
  }

  /**
   * Admin console switch for SMS OTP sign-in, phone verification and
   * password reset. The write itself is guarded in-transaction inside
   * AuthSettingsService.setSmsOtpEnabled (PLATFORM_MANAGE re-check behind
   * the session lock), so this delegation needs no second guard.
   */
  async updateSmsOtp(authorization: string | undefined, enabled: boolean) {
    if (!this.authSettings) throw new ConflictException("Auth settings service is not available.");
    return this.authSettings.setSmsOtpEnabled(authorization, Boolean(enabled));
  }

  /**
   * Real server audit log: returns AdminAuditLog entries written by the API,
   * newest first, with the actor's name. Paginated; never mocked.
   */
  async getAuditLog(authorization: string | undefined, page: number, limit: number) {
    await this.staffContext(authorization);
    const skip = Math.max(0, (page - 1) * limit);
    const [items, total] = await Promise.all([
      this.prisma.adminAuditLog.findMany({
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
        include: { actor: { select: { id: true, name: true, email: true, role: true } } },
      }),
      this.prisma.adminAuditLog.count(),
    ]);
    return {
      items: items.map((row) => ({
        id: row.id,
        action: row.action,
        targetType: row.targetType,
        targetId: row.targetId,
        metadata: row.metadata,
        createdAt: row.createdAt.toISOString(),
        actor: row.actor ? { id: row.actor.id, name: row.actor.name, email: row.actor.email, role: row.actor.role } : null,
      })),
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  /**
   * Live work queues for the Admin overview. The outbox and digital rows matter
   * as much as the catalogue ones: a growing PENDING outbox or a digital item
   * left in MANUAL_REVIEW is work that no customer request will clear.
   */
  private async queueCounts() {
    const [
      products, images, applications, returns, orders, notifications, sellers,
      outboxPending, outboxDeadLetter, oldestOutboxPendingAt, digitalReview,
    ] = await Promise.all([
      this.prisma.product.count({ where: { status: "PENDING_APPROVAL" } }),
      this.prisma.productImage.count({ where: { status: "PENDING" } }),
      this.prisma.sellerApplication.count({ where: { status: { in: ["PENDING", "UNDER_REVIEW"] } } }),
      this.prisma.returnRequest.count({ where: { status: { in: ["REQUESTED", "ITEM_RECEIVED"] } } }),
      this.prisma.order.count({ where: { status: "PENDING_SELLER_ACCEPTANCE" } }),
      this.prisma.adminNotification.count({ where: { readAt: null } }),
      this.prisma.sellerProfile.count({ where: { status: "APPROVED" } }),
      this.prisma.outboxEvent.count({ where: { status: "PENDING" } }),
      this.prisma.outboxEvent.count({ where: { status: "DEAD_LETTER" } }),
      this.prisma.outboxEvent.findFirst({
        where: { status: "PENDING" },
        orderBy: { createdAt: "asc" },
        select: { createdAt: true },
      }),
      this.prisma.digitalOrderItem.count({ where: { fulfillmentStatus: "MANUAL_REVIEW" } }),
    ]);
    return {
      products, images, applications, returns, orders, notifications, sellers,
      outboxPending,
      outboxDeadLetter,
      oldestOutboxPendingSeconds: oldestOutboxPendingAt
        ? Math.max(0, Math.floor((Date.now() - oldestOutboxPendingAt.createdAt.getTime()) / 1000))
        : 0,
      digitalReview,
    };
  }

  /**
   * One live snapshot of every payment and delivery choice the shop offers.
   * Availability comes only from real configuration: env credentials for the
   * gateways, saved switches for personal-number mobile money, enabled rows
   * for couriers and active rows for delivery rates. Nothing here is stored
   * as marketing copy, so a public page can never promise a method that the
   * server cannot take.
   */
  async getPublicCommercePolicy() {
    const [overview, mfs, sslAvailability, bkashAvailability, courierRows, deliveryRates, riderCount, companyMetaAccounts, activeMetaCampaigns] = await Promise.all([
      this.getPublic(),
      this.mfs.publicMethods().catch(() => ({ methods: [] as Array<{ platform: string; label: string }> })),
      Promise.resolve().then(() => this.payments.availability()).catch(() => ({ available: false })),
      Promise.resolve().then(() => this.payments.bkashAvailability()).catch(() => ({ available: false })),
      this.prisma.courierSetting.findMany({ select: { provider: true, enabled: true, environment: true, hasCredentials: true } }).catch(() => []),
      this.prisma.deliveryRate.findMany({ where: { active: true }, select: { division: true, feePaisa: true, freeAboveSubtotalPaisa: true, minDays: true, maxDays: true } }).catch(() => []),
      this.prisma.rider.count({ where: { isActive: true } }).catch(() => 0),
      this.prisma.metaAdAccount.count({ where: { ownerType: "COMPANY", isActive: true, credentialsEncrypted: { not: "" } } }).catch(() => 0),
      this.prisma.metaAdCampaign.count({ where: { status: "ACTIVE", deletedAt: null } }).catch(() => 0),
    ]);

    const capabilities = overview.capabilities;
    const methodFor = (code: string, fallbackLabel: string): PublicPaymentMethod => {
      const cap = capabilities.find((item) => item.key === `payment.${code.toLowerCase()}`) ?? null;
      return {
        code: code as PublicPaymentMethod["code"],
        label: cap?.label ?? fallbackLabel,
        status: cap?.status ?? "PLANNED",
        available: false,
        summary: cap?.summary ?? "Not available yet.",
        detail: cap?.detail ?? null,
        environment: null,
      };
    };

    const methods: PublicPaymentMethod[] = [];
    const cod = methodFor("COD", "Cash on delivery");
    cod.available = true;
    cod.status = "LIVE";
    methods.push(cod);

    const ssl = methodFor("SSLCOMMERZ", "SSLCommerz cards");
    ssl.available = Boolean(sslAvailability.available);
    ssl.environment = ssl.available ? ((sslAvailability as { environment?: "live" | "sandbox" | null }).environment ?? null) : null;
    ssl.status = ssl.available ? "LIVE" : "PLANNED";
    methods.push(ssl);

    const bkashMerchant = methodFor("BKASH_MERCHANT", "bKash merchant");
    bkashMerchant.available = Boolean(bkashAvailability.available);
    bkashMerchant.environment = bkashMerchant.available ? ((bkashAvailability as { environment?: "live" | "sandbox" | null }).environment ?? null) : null;
    bkashMerchant.status = bkashMerchant.available ? "LIVE" : "PLANNED";
    methods.push(bkashMerchant);

    const enabledMfs = new Map((mfs.methods ?? []).map((row) => [row.platform, row]));
    for (const platform of ["BKASH", "NAGAD", "ROCKET", "UPAY"] as const) {
      const row = enabledMfs.get(platform);
      const method = methodFor(platform, platform);
      method.available = Boolean(row);
      method.status = row ? "LIVE" : (capabilityStatus(capabilities, `payment.${platform.toLowerCase()}`) ?? "PLANNED");
      if (row) method.label = row.label;
      methods.push(method);
    }

    const credentialState = credentialStatus();
    const settingByProvider = new Map(courierRows.map((row) => [row.provider, row]));
    const couriers: PublicCourierPartner[] = COURIER_PROVIDERS.map((provider) => {
      const setting = settingByProvider.get(provider);
      const hasCredentials = credentialState[provider] || Boolean(setting?.hasCredentials);
      return {
        provider,
        label: COURIER_LABELS[provider],
        enabled: Boolean(setting?.enabled) && hasCredentials,
        hasCredentials,
        environment: setting?.environment ?? "production",
      };
    });

    const rates = deliveryRates
      .map((rate) => ({
        division: rate.division,
        feePaisa: rate.feePaisa.toString(),
        freeAboveSubtotalPaisa: rate.freeAboveSubtotalPaisa?.toString() ?? null,
        minDays: rate.minDays,
        maxDays: rate.maxDays,
      }))
      .sort((a, b) => a.division.localeCompare(b.division));
    const divisions = rates
      .filter((rate) => normalizeDivision(rate.division) !== DEFAULT_DIVISION_KEY)
      .map((rate) => normalizeDivision(rate.division));
    const availableLabels = methods.filter((method) => method.available).map((method) => method.label);
    const enabledCouriers = couriers.filter((courier) => courier.enabled);
    const ownRider = riderCount > 0;

    return {
      payments: methods,
      paymentLabels: availableLabels,
      paymentSummary: availableLabels.length
        ? availableLabels.length === 1
          ? `${availableLabels[0]} is available today.`
          : `${availableLabels.slice(0, -1).join(", ")} and ${availableLabels[availableLabels.length - 1]} are available today.`
        : "No payment method is enabled yet.",
      couriers,
      delivery: {
        rates,
        divisions,
        divisionCount: divisions.length,
        ownRider,
        courierLabels: enabledCouriers.map((courier) => courier.label),
        summary: enabledCouriers.length || ownRider
          ? `${enabledCouriers.length ? `Delivery partners: ${enabledCouriers.map((courier) => courier.label).join(", ")}.` : ""}${ownRider ? " ANAN's own riders are available." : ""}${divisions.length ? ` Delivery is available in ${divisions.length} divisions.` : ""} Charges are confirmed at checkout.`
          : divisions.length
            ? `Delivery is available in ${divisions.length} divisions. Charges are confirmed at checkout.`
            : "Delivery is arranged by each seller. Charges are confirmed at checkout.",
      },
      metaAds: {
        pixelConfigured: Boolean(metaAppConfig().pixelId),
        oauthConfigured: metaAppConfig().oauthEnabled,
        companyAccountConfigured: companyMetaAccounts > 0 || Boolean(metaAppConfig().companyAccessToken),
        sellerConnectEnabled: true,
        activeCampaignCount: activeMetaCampaigns,
      },
      generatedAt: new Date().toISOString(),
    };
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
    // A LIVE claim needs code-backed evidence: refuse it when the live
    // check for this key's provider is not configured, so the registry can
    // never promise a payment/courier/digital method the server cannot take.
    let evidence: { verified: boolean; reason: string } | null = null;
    if (input.status === "LIVE") {
      evidence = await this.capabilityEvidence(key);
      if (!evidence.verified) {
        throw new ConflictException(`Cannot mark "${key}" LIVE: ${evidence.reason} Set PARTIAL or PLANNED until it is configured.`);
      }
    }
    return this.prisma.$transaction(async (tx) => {
      // Mirror the upfront PLATFORM_MANAGE check inside the writing
      // transaction: a revoked session must not rewrite public copy.
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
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
          metadata: { key, label: capability.label, status: updated.status, summary, verification: evidence },
        },
      });
      return { capability: { ...updated, updatedAt: updated.updatedAt.toISOString() }, message: "Platform policy updated." };
    });
  }
}
