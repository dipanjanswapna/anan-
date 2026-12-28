import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { createHash } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { CourierClient } from "./courier-client";
import {
  COURIER_ENV_VARS,
  COURIER_LABELS,
  COURIER_PROVIDERS,
  credentialStatus,
  normalizeBdPhone,
  parseProvider,
  type CourierProvider,
  type CourierCredentials,
} from "./courier-providers";
import { decryptCredentials, encryptCredentials } from "./seller-courier-crypto";
import { CourierPermissionsService } from "./courier-permissions.service";
import { resolveCourierAccount, type CourierAccountStatus } from "./courier-account-resolver";
import { validateGeoIds } from "../../common/bd-geo";
import { isValidBdMobile } from "../../common/bd-phone";
import { normalizePickupDays, normalizePickupTime, normalizePickupType, verificationAfterSellerEdit } from "./pickup-policy";
import { recheckSellerWrite, sellerWriteTx } from "./session-guard";

/**
 * Seller-controlled courier fulfillment.
 *
 * Each seller connects their own courier account (their API credentials are
 * stored encrypted, never returned), keeps pickup addresses, and picks a
 * default courier. Booking an order uses that seller's own account and
 * pickup point. Credentials of one seller are never visible to another.
 *
 * The platform env account remains the fallback only when a seller has not
 * connected that provider and the Admin has enabled the platform courier.
 */

type SellerRow = { id: string; storeName: string };
/** Seller actor for writes/external calls: profile plus the session to re-check. */
export type SellerActor = SellerRow & { sessionId: string };

function parseProviderOrThrow(value: unknown): CourierProvider {
  const provider = parseProvider(value);
  if (!provider) throw new BadRequestException("Choose a supported courier partner.");
  return provider;
}

function accountView(row: {
  id: string; provider: string; label: string; isActive: boolean; isDefault: boolean;
  connectionStatus: string; lastTestedAt: Date | null; lastTestError: string | null;
  encryptedFields: string; apiBaseUrl: string | null; createdAt: Date; updatedAt: Date;
  approvalStatus: string; reviewNote: string | null; approvedAt: Date | null; suspendedAt: Date | null;
}) {
  const fields = row.encryptedFields ? row.encryptedFields.split(",").filter(Boolean) : [];
  return {
    id: row.id,
    provider: row.provider,
    label: row.label || COURIER_LABELS[row.provider as CourierProvider] || row.provider,
    isActive: row.isActive,
    isDefault: row.isDefault,
    connectionStatus: row.connectionStatus,
    approvalStatus: row.approvalStatus,
    reviewNote: row.reviewNote,
    approvedAt: row.approvedAt?.toISOString() ?? null,
    suspendedAt: row.suspendedAt?.toISOString() ?? null,
    lastTestedAt: row.lastTestedAt?.toISOString() ?? null,
    lastTestError: row.lastTestError,
    configuredFields: fields,
    hasCredentials: fields.length > 0,
    apiBaseUrl: row.apiBaseUrl,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function pickupView(row: {
  id: string; label: string; contactName: string | null; phone: string | null;
  addressLine: string; area: string | null; upazila: string | null; district: string | null;
  division: string | null; postalCode: string | null; isDefault: boolean;
  divisionId?: number | null; districtId?: number | null; upazilaId?: number | null;
  postcodeId?: number | null; latitude?: number | null; longitude?: number | null;
  instructions?: string | null; isActive?: boolean;
  pickupType?: string; businessName?: string | null; designation?: string | null;
  altPhone?: string | null; landmark?: string | null; mapLink?: string | null;
  pickupDays?: string[]; startTime?: string | null; endTime?: string | null; preferredTime?: string | null;
  emergencyContactName?: string | null; emergencyContactPhone?: string | null; riderInstructions?: string | null;
  verificationStatus?: string; verificationNote?: string | null; verifiedAt?: Date | null;
  lastUsedAt?: Date | null;
  createdAt: Date; updatedAt: Date;
}) {
  return {
    id: row.id, label: row.label, contactName: row.contactName, phone: row.phone,
    addressLine: row.addressLine, area: row.area, upazila: row.upazila,
    district: row.district, division: row.division, postalCode: row.postalCode,
    divisionId: row.divisionId ?? null, districtId: row.districtId ?? null,
    upazilaId: row.upazilaId ?? null, postcodeId: row.postcodeId ?? null,
    latitude: row.latitude ?? null, longitude: row.longitude ?? null,
    instructions: row.instructions ?? null, isActive: row.isActive ?? true,
    pickupType: row.pickupType ?? "SHOP", businessName: row.businessName ?? null,
    designation: row.designation ?? null, altPhone: row.altPhone ?? null,
    landmark: row.landmark ?? null, mapLink: row.mapLink ?? null,
    pickupDays: row.pickupDays ?? [], startTime: row.startTime ?? null, endTime: row.endTime ?? null,
    preferredTime: row.preferredTime ?? null,
    emergencyContactName: row.emergencyContactName ?? null, emergencyContactPhone: row.emergencyContactPhone ?? null,
    riderInstructions: row.riderInstructions ?? null,
    verificationStatus: row.verificationStatus ?? "UNVERIFIED",
    verificationNote: row.verificationNote ?? null,
    verifiedAt: row.verifiedAt?.toISOString() ?? null,
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    isDefault: row.isDefault,
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
  };
}

@Injectable()
export class SellerCouriersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly client: CourierClient,
    private readonly permissions: CourierPermissionsService,
  ) {}

  /** Decrypted credentials for one account row. Internal callers only. */
  accountCredentials(account: { credentialsEncrypted: string } | null) {
    return this.sellerCredentials(account);
  }

  /** Resolve the seller's decrypted credentials for one provider, if connected. */
  private sellerCredentials(account: { credentialsEncrypted: string } | null): CourierCredentials | null {
    if (!account?.credentialsEncrypted) return null;
    try {
      const creds = decryptCredentials(account.credentialsEncrypted);
      return Object.keys(creds).length ? creds : null;
    } catch {
      return null;
    }
  }

  private overridesFor(creds: CourierCredentials | null, provider: CourierProvider) {
    return creds ? ({ [provider]: creds } as Partial<Record<CourierProvider, CourierCredentials>>) : undefined;
  }

  /** The connected seller account for a provider (active only), or null. */
  async sellerAccount(sellerId: string, provider: CourierProvider) {
    return this.prisma.sellerCourierAccount.findFirst({
      where: { sellerId, provider, isActive: true },
    });
  }

  /**
   * Whether a seller may book with this provider right now: they have their
   * own connected, active account (tested or not), OR the platform courier
   * is enabled with server keys. Admin provider switch always wins.
   */
  async bookingAccess(sellerId: string, provider: CourierProvider) {
    const [account, setting] = await Promise.all([
      this.sellerAccount(sellerId, provider),
      this.prisma.courierSetting.findUnique({ where: { provider } }),
    ]);
    const creds = this.sellerCredentials(account);
    return {
      account,
      credentials: creds,
      platformEnabled: Boolean(setting?.enabled),
      platformReady: credentialStatus()[provider],
    };
  }

  /** All supported couriers for the seller's setup screen. */
  async supportedCouriers(seller: SellerRow) {
    const accounts = await this.prisma.sellerCourierAccount.findMany({
      where: { sellerId: seller.id },
      orderBy: { provider: "asc" },
    });
    const byProvider = new Map(accounts.map((row) => [row.provider, row]));
    const platform = credentialStatus();
    return {
      couriers: COURIER_PROVIDERS.map((provider) => {
        const account = byProvider.get(provider);
        return {
          provider,
          label: COURIER_LABELS[provider],
          requiredFields: COURIER_ENV_VARS[provider],
          account: account ? accountView(account) : null,
          platformReady: platform[provider],
        };
      }),
    };
  }

  /** Connect (or update) the seller's own courier account. */
  async connectCourier(seller: SellerActor, providerInput: string, credentials: Record<string, string>, label?: string) {
    const provider = parseProviderOrThrow(providerInput);
    // Admin policy first: a switched-off policy refuses before anything is saved.
    await this.permissions.assertSellerAction(seller.id, provider, "CONNECT");
    const required = COURIER_ENV_VARS[provider];
    const provided: Record<string, string> = {};
    for (const field of required) {
      const value = String(credentials[field] ?? "").trim();
      if (value) provided[field] = value.slice(0, 500);
    }
    if (provider === "REDX" && provided["REDX_ENVIRONMENT"]) {
      const envText = provided["REDX_ENVIRONMENT"].trim().toLowerCase();
      if (envText === "sandbox" || envText === "development") provided["REDX_ENVIRONMENT"] = "sandbox";
      else if (envText === "production" || envText === "live" || envText === "prod") provided["REDX_ENVIRONMENT"] = "production";
      else throw new BadRequestException("For REDX, choose sandbox or production. A sandbox token only works with sandbox.");
    }
    if (!Object.keys(provided).length) {
      throw new BadRequestException(`Enter at least one credential field for ${COURIER_LABELS[provider]}.`);
    }
    const existing = await this.prisma.sellerCourierAccount.findUnique({
      where: { sellerId_provider: { sellerId: seller.id, provider } },
    });
    // Merge with anything saved before, so editing one field keeps the rest.
    const prior = this.sellerCredentials(existing);
    const merged = { ...(prior ?? {}), ...provided };
    // A first connection needs every field the provider needs (Paperfly: user
    // name, password and key). An existing account may update one field, such
    // as a rotated password, and keeps the rest. The merged set must be whole.
    const stillMissing = required.filter((field) => !String(merged[field] ?? "").trim());
    if (stillMissing.length) {
      throw new BadRequestException(`Enter all ${COURIER_LABELS[provider]} credential fields: ${stillMissing.join(", ")}.`);
    }
    const credentialsChanged = JSON.stringify(prior ?? {}) !== JSON.stringify(merged);
    const { encrypted, fields } = encryptCredentials(merged);

    // New or re-saved credentials go back through Admin review when the policy
    // requires approval. A grandfathered account is only re-opened when the
    // seller actually changes its credentials.
    const approvalStatus = await this.permissions.initialApproval(seller.id, provider);
    const now = new Date();
    const row = await sellerWriteTx(this.prisma, seller.sessionId, async (tx) => {
      const saved = await tx.sellerCourierAccount.upsert({
      where: { sellerId_provider: { sellerId: seller.id, provider } },
      create: {
        sellerId: seller.id,
        provider,
        label: (label ?? "").trim().slice(0, 80),
        credentialsEncrypted: encrypted,
        encryptedFields: fields.join(","),
        isActive: true,
        connectionStatus: "UNTESTED",
        approvalStatus,
        submittedAt: now,
        approvedAt: approvalStatus === "APPROVED" ? now : null,
      },
      update: {
        label: (label ?? "").trim().slice(0, 80) || existing?.label || "",
        credentialsEncrypted: encrypted,
        encryptedFields: fields.join(","),
        isActive: true,
        connectionStatus: "UNTESTED",
        approvalStatus,
        submittedAt: now,
        approvedAt: approvalStatus === "APPROVED" ? now : null,
        approvedByUserId: null,
        suspendedAt: null,
        reviewNote: null,
        lastTestError: null,
      },
    });
      await tx.courierAccountApproval.create({
      data: {
        accountId: saved.id,
        action: existing && credentialsChanged ? "SUBMITTED" : approvalStatus === "APPROVED" ? "APPROVED" : "SUBMITTED",
        actorRole: "SELLER",
        note: existing && credentialsChanged
          ? "Credentials changed; the account goes through review again when policy requires it."
          : approvalStatus === "APPROVED" ? "Approval is not required by current policy." : "Account submitted for Admin approval.",
      },
      });
      return saved;
    });
    return {
      account: accountView(row),
      message:
        approvalStatus === "APPROVED"
          ? `${COURIER_LABELS[provider]} account saved. Test the connection before booking.`
          : `${COURIER_LABELS[provider]} account saved and sent for Admin approval. Test the connection now; booking starts after approval.`,
    };
  }

  /** Test a seller's courier connection without booking anything. */
  async testCourier(seller: SellerActor, providerInput: string) {
    const provider = parseProviderOrThrow(providerInput);
    const account = await this.sellerAccount(seller.id, provider);
    if (!account) throw new NotFoundException(`Connect your ${COURIER_LABELS[provider]} account first.`);
    const creds = this.sellerCredentials(account);
    if (!creds) throw new BadRequestException(`No saved credentials for ${COURIER_LABELS[provider]}. Connect the account again.`);

    const now = new Date();
    await recheckSellerWrite(this.prisma, seller.sessionId);
    try {
      if (provider === "PATHAO") {
        await this.client.testPathaoCredentials(creds);
      } else if (provider === "REDX") {
        await this.client.probeConnection(provider, this.overridesFor(creds, provider));
      } else if (provider === "PAPERFLY" || provider === "STEADFAST") {
        await this.client.probeConnection(provider, this.overridesFor(creds, provider));
      }
      // Other providers have no cheap ping in RouteXpress; a connected,
      // well-formed credential set is accepted as tested. The first real
      // booking still reports the provider's own error if the keys are bad.
      // A good test records the technical result. It only changes the approval
      // state when the Admin allowed automatic approval after verification.
      const nextApproval = await this.permissions.approvalAfterSuccessfulTest(
        seller.id,
        provider,
        account.approvalStatus as CourierAccountStatus,
      );
      await sellerWriteTx(this.prisma, seller.sessionId, async (tx) => {
        await tx.sellerCourierAccount.update({
          where: { id: account.id },
          data: {
            connectionStatus: "CONNECTED",
            lastTestedAt: now,
            lastTestError: null,
            ...(nextApproval !== account.approvalStatus
              ? { approvalStatus: nextApproval, approvedAt: now }
              : {}),
          },
        });
        if (nextApproval !== account.approvalStatus) {
          await tx.courierAccountApproval.create({
            data: {
              accountId: account.id,
              action: "APPROVED",
              actorRole: "SYSTEM",
              note: "Auto-approved after a successful connection test (policy allows automatic approval).",
            },
          });
        }
      });
      return {
        provider,
        status: "CONNECTED",
        approvalStatus: nextApproval,
        testedAt: now.toISOString(),
        message:
          nextApproval === "APPROVED"
            ? `${COURIER_LABELS[provider]} connection works.`
            : `${COURIER_LABELS[provider]} connection works. The account is waiting for Admin approval before booking.`,
      };
    } catch (error) {
      if (error instanceof UnauthorizedException || error instanceof ForbiddenException) throw error;
      const message = error instanceof Error ? error.message : "The courier could not be reached.";
      await sellerWriteTx(this.prisma, seller.sessionId, (tx) =>
        tx.sellerCourierAccount.update({
          where: { id: account.id },
          data: { connectionStatus: "FAILED", lastTestedAt: now, lastTestError: message.slice(0, 300) },
        }),
      );
      throw new ServiceUnavailableException(`${COURIER_LABELS[provider]} test failed: ${message}`);
    }
  }

  async disconnectCourier(seller: SellerActor, providerInput: string) {
    const provider = parseProviderOrThrow(providerInput);
    await this.permissions.assertSellerAction(seller.id, provider, "DISCONNECT");
    const account = await this.prisma.sellerCourierAccount.findFirst({ where: { sellerId: seller.id, provider } });
    if (!account) throw new NotFoundException("That courier account is not connected.");
    await sellerWriteTx(this.prisma, seller.sessionId, async (tx) => {
      await tx.sellerCourierAccount.update({
        where: { id: account.id },
        data: { isActive: false, isDefault: false, credentialsEncrypted: "", encryptedFields: "", connectionStatus: "UNTESTED", lastTestError: null },
      });
      await tx.sellerCourierPreferences.updateMany({
        where: { sellerId: seller.id, defaultCourierAccountId: account.id },
        data: { defaultCourierAccountId: null },
      });
    });
    return { provider, message: `${COURIER_LABELS[provider]} disconnected. Saved credentials were removed.` };
  }

  /** Pickup addresses for the seller, each with its recent review timeline. */
  async listPickups(seller: SellerRow) {
    const rows = await this.prisma.sellerPickupAddress.findMany({
      where: { sellerId: seller.id, isActive: true },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    });
    const ids = rows.map((row) => row.id);
    const audits = ids.length
      ? await this.prisma.pickupAddressAudit.findMany({
          where: { pickupAddressId: { in: ids } },
          orderBy: { createdAt: "desc" },
          take: 30,
        })
      : [];
    const byPickup = new Map<string, typeof audits>();
    for (const audit of audits) {
      const list = byPickup.get(audit.pickupAddressId) ?? [];
      if (list.length < 8) list.push(audit);
      byPickup.set(audit.pickupAddressId, list);
    }
    return {
      pickups: rows.map((row) => ({
        ...pickupView(row),
        timeline: (byPickup.get(row.id) ?? []).map((audit) => ({
          id: audit.id,
          action: audit.action,
          actorRole: audit.actorRole,
          note: audit.note,
          createdAt: audit.createdAt.toISOString(),
        })),
      })),
    };
  }

  async createPickup(seller: SellerActor, input: {
    label?: string; contactName?: string; phone?: string; addressLine: string;
    area?: string; upazila?: string; district?: string; division?: string; postalCode?: string; isDefault?: boolean;
    divisionId?: number; districtId?: number; upazilaId?: number; postcodeId?: number;
    latitude?: number; longitude?: number; instructions?: string;
    pickupType?: string; businessName?: string; designation?: string; altPhone?: string;
    landmark?: string; mapLink?: string; pickupDays?: string[]; startTime?: string; endTime?: string;
    preferredTime?: string; emergencyContactName?: string; emergencyContactPhone?: string; riderInstructions?: string;
  }) {
    if (!input.addressLine?.trim()) throw new BadRequestException("Pickup address is required.");
    if (input.phone?.trim() && !isValidBdMobile(input.phone)) throw new BadRequestException("Enter a valid Bangladeshi mobile number for the pickup contact.");
    if (input.altPhone?.trim() && !isValidBdMobile(input.altPhone)) throw new BadRequestException("Enter a valid Bangladeshi mobile number for the alternate pickup contact.");
    if (input.startTime?.trim() && !normalizePickupTime(input.startTime)) throw new BadRequestException("Pickup start time must be HH:MM (24-hour), for example 09:00.");
    if (input.endTime?.trim() && !normalizePickupTime(input.endTime)) throw new BadRequestException("Pickup end time must be HH:MM (24-hour), for example 18:00.");
    const geo = validateGeoIds({ divisionId: input.divisionId ?? null, districtId: input.districtId ?? null, upazilaId: input.upazilaId ?? null, postcodeId: input.postcodeId ?? null });
    if (!geo.ok) throw new BadRequestException(geo.errors.join(" "));
    const makeDefault = input.isDefault === true;
    const row = await sellerWriteTx(this.prisma, seller.sessionId, async (tx) => {
      if (makeDefault) {
        await tx.sellerPickupAddress.updateMany({ where: { sellerId: seller.id }, data: { isDefault: false } });
      }
      const anyExisting = await tx.sellerPickupAddress.count({ where: { sellerId: seller.id } });
      return tx.sellerPickupAddress.create({
        data: {
          sellerId: seller.id,
          label: (input.label ?? "").trim().slice(0, 80),
          contactName: input.contactName?.trim().slice(0, 120) || null,
          phone: input.phone ? normalizeBdPhone(input.phone) || null : null,
          addressLine: input.addressLine.trim().slice(0, 500),
          area: input.area?.trim().slice(0, 120) || null,
          upazila: input.upazila?.trim().slice(0, 120) || null,
          district: input.district?.trim().slice(0, 120) || null,
          division: input.division?.trim().slice(0, 120) || null,
          postalCode: input.postalCode?.trim().slice(0, 20) || null,
          divisionId: input.divisionId ?? null,
          districtId: input.districtId ?? null,
          upazilaId: input.upazilaId ?? null,
          postcodeId: input.postcodeId ?? null,
          latitude: input.latitude ?? null,
          longitude: input.longitude ?? null,
          instructions: input.instructions?.trim().slice(0, 500) || null,
          pickupType: normalizePickupType(input.pickupType),
          businessName: input.businessName?.trim().slice(0, 120) || null,
          designation: input.designation?.trim().slice(0, 80) || null,
          altPhone: input.altPhone?.trim() ? normalizeBdPhone(input.altPhone) : null,
          landmark: input.landmark?.trim().slice(0, 200) || null,
          mapLink: input.mapLink?.trim().slice(0, 500) || null,
          pickupDays: normalizePickupDays(input.pickupDays),
          startTime: normalizePickupTime(input.startTime),
          endTime: normalizePickupTime(input.endTime),
          preferredTime: input.preferredTime?.trim().slice(0, 80) || null,
          emergencyContactName: input.emergencyContactName?.trim().slice(0, 120) || null,
          emergencyContactPhone: input.emergencyContactPhone?.trim() ? normalizeBdPhone(input.emergencyContactPhone) : null,
          riderInstructions: input.riderInstructions?.trim().slice(0, 500) || null,
          // A new pickup waits for an Admin review; a technical save never verifies.
          verificationStatus: "PENDING",
          isDefault: makeDefault || anyExisting === 0,
        },
      });
    });
    await this.pickupAudit(seller.sessionId, "CREATED", row.id, seller.id, "SELLER", null, { verificationStatus: "PENDING" });
    return { pickup: pickupView(row), message: "Pickup address saved and sent for Admin review." };
  }

  /** Append one pickup history row. Never throws away the seller action on a log error. */
  private async pickupAudit(
    sessionId: string,
    action: string,
    pickupAddressId: string,
    sellerId: string,
    actorRole: "SELLER" | "ADMIN" | "SYSTEM",
    note: string | null,
    metadata?: Record<string, unknown>,
    actorUserId: string | null = null,
  ) {
    // Best-effort and guarded: the pickup write already committed under the
    // session lock, so a log failure (or a revoke landing after it) must not
    // throw away the seller action — but no audit row is written either.
    await sellerWriteTx(this.prisma, sessionId, (tx) =>
      tx.pickupAddressAudit.create({
        data: { pickupAddressId, sellerId, action, actorRole, actorUserId, note, metadata: (metadata ?? null) as never },
      }),
    ).catch(() => undefined);
  }

  async updatePickup(seller: SellerActor, id: string, input: Partial<{
    label: string; contactName: string; phone: string; addressLine: string;
    area: string; upazila: string; district: string; division: string; postalCode: string; isDefault: boolean;
    divisionId: number; districtId: number; upazilaId: number; postcodeId: number;
    latitude: number; longitude: number; instructions: string;
    pickupType: string; businessName: string; designation: string; altPhone: string;
    landmark: string; mapLink: string; pickupDays: string[]; startTime: string; endTime: string;
    preferredTime: string; emergencyContactName: string; emergencyContactPhone: string; riderInstructions: string;
  }>) {
    const row = await this.prisma.sellerPickupAddress.findFirst({ where: { id, sellerId: seller.id, isActive: true } });
    if (!row) throw new NotFoundException("Pickup address not found.");
    if (input.phone?.trim() && !isValidBdMobile(input.phone)) throw new BadRequestException("Enter a valid Bangladeshi mobile number for the pickup contact.");
    if (input.altPhone?.trim() && !isValidBdMobile(input.altPhone)) throw new BadRequestException("Enter a valid Bangladeshi mobile number for the alternate pickup contact.");
    if (input.startTime?.trim() && !normalizePickupTime(input.startTime)) throw new BadRequestException("Pickup start time must be HH:MM (24-hour), for example 09:00.");
    if (input.endTime?.trim() && !normalizePickupTime(input.endTime)) throw new BadRequestException("Pickup end time must be HH:MM (24-hour), for example 18:00.");
    // Location facts decide which provider store fits; editing any of them
    // sends a VERIFIED pickup back to PENDING for a fresh Admin review.
    const criticalChanged = ["addressLine", "area", "upazila", "district", "division", "postalCode", "divisionId", "districtId", "upazilaId", "postcodeId", "pickupType", "businessName"].some((key) => key in input);
    const nextStatus = verificationAfterSellerEdit(row.verificationStatus, criticalChanged);
    const geo = validateGeoIds({
      divisionId: input.divisionId ?? row.divisionId,
      districtId: input.districtId ?? row.districtId,
      upazilaId: input.upazilaId ?? row.upazilaId,
      postcodeId: input.postcodeId ?? row.postcodeId,
    });
    if (!geo.ok) throw new BadRequestException(geo.errors.join(" "));
    const updated = await sellerWriteTx(this.prisma, seller.sessionId, async (tx) => {
      if (input.isDefault === true) {
        await tx.sellerPickupAddress.updateMany({ where: { sellerId: seller.id }, data: { isDefault: false } });
      }
      return tx.sellerPickupAddress.update({
        where: { id },
        data: {
          ...(input.label !== undefined ? { label: input.label.trim().slice(0, 80) } : {}),
          ...(input.contactName !== undefined ? { contactName: input.contactName.trim().slice(0, 120) || null } : {}),
          ...(input.phone !== undefined ? { phone: input.phone ? normalizeBdPhone(input.phone) || null : null } : {}),
          ...(input.addressLine !== undefined ? { addressLine: input.addressLine.trim().slice(0, 500) } : {}),
          ...(input.area !== undefined ? { area: input.area.trim().slice(0, 120) || null } : {}),
          ...(input.upazila !== undefined ? { upazila: input.upazila.trim().slice(0, 120) || null } : {}),
          ...(input.district !== undefined ? { district: input.district.trim().slice(0, 120) || null } : {}),
          ...(input.division !== undefined ? { division: input.division.trim().slice(0, 120) || null } : {}),
          ...(input.postalCode !== undefined ? { postalCode: input.postalCode.trim().slice(0, 20) || null } : {}),
          ...(input.divisionId !== undefined ? { divisionId: input.divisionId } : {}),
          ...(input.districtId !== undefined ? { districtId: input.districtId } : {}),
          ...(input.upazilaId !== undefined ? { upazilaId: input.upazilaId } : {}),
          ...(input.postcodeId !== undefined ? { postcodeId: input.postcodeId } : {}),
          ...(input.latitude !== undefined ? { latitude: input.latitude } : {}),
          ...(input.longitude !== undefined ? { longitude: input.longitude } : {}),
          ...(input.instructions !== undefined ? { instructions: input.instructions.trim().slice(0, 500) || null } : {}),
          ...(input.pickupType !== undefined ? { pickupType: normalizePickupType(input.pickupType) } : {}),
          ...(input.businessName !== undefined ? { businessName: input.businessName.trim().slice(0, 120) || null } : {}),
          ...(input.designation !== undefined ? { designation: input.designation.trim().slice(0, 80) || null } : {}),
          ...(input.altPhone !== undefined ? { altPhone: input.altPhone.trim() ? normalizeBdPhone(input.altPhone) : null } : {}),
          ...(input.landmark !== undefined ? { landmark: input.landmark.trim().slice(0, 200) || null } : {}),
          ...(input.mapLink !== undefined ? { mapLink: input.mapLink.trim().slice(0, 500) || null } : {}),
          ...(input.pickupDays !== undefined ? { pickupDays: normalizePickupDays(input.pickupDays) } : {}),
          ...(input.startTime !== undefined ? { startTime: normalizePickupTime(input.startTime) } : {}),
          ...(input.endTime !== undefined ? { endTime: normalizePickupTime(input.endTime) } : {}),
          ...(input.preferredTime !== undefined ? { preferredTime: input.preferredTime.trim().slice(0, 80) || null } : {}),
          ...(input.emergencyContactName !== undefined ? { emergencyContactName: input.emergencyContactName.trim().slice(0, 120) || null } : {}),
          ...(input.emergencyContactPhone !== undefined ? { emergencyContactPhone: input.emergencyContactPhone.trim() ? normalizeBdPhone(input.emergencyContactPhone) : null } : {}),
          ...(input.riderInstructions !== undefined ? { riderInstructions: input.riderInstructions.trim().slice(0, 500) || null } : {}),
          verificationStatus: nextStatus,
          ...(nextStatus !== row.verificationStatus ? { verificationNote: nextStatus === "PENDING" && row.verificationStatus === "VERIFIED" ? "Pickup details changed after verification; waiting for a new Admin review." : row.verificationNote } : {}),
          ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
        },
      });
    });
    await this.pickupAudit(seller.sessionId, "UPDATED", id, seller.id, "SELLER", null, { verificationStatus: nextStatus, criticalChanged });
    return { pickup: pickupView(updated), message: nextStatus === "PENDING" ? "Pickup address updated and sent for Admin review." : "Pickup address updated." };
  }

  async setDefaultPickup(seller: SellerActor, id: string) {
    const row = await this.prisma.sellerPickupAddress.findFirst({ where: { id, sellerId: seller.id } });
    if (!row) throw new NotFoundException("Pickup address not found.");
    await sellerWriteTx(this.prisma, seller.sessionId, async (tx) => {
      await tx.sellerPickupAddress.updateMany({ where: { sellerId: seller.id }, data: { isDefault: false } });
      await tx.sellerPickupAddress.update({ where: { id }, data: { isDefault: true } });
    });
    await this.pickupAudit(seller.sessionId, "DEFAULT_SET", id, seller.id, "SELLER", null, {});
    return { id, message: "Default pickup address updated." };
  }

  async deletePickup(seller: SellerActor, id: string) {
    const row = await this.prisma.sellerPickupAddress.findFirst({ where: { id, sellerId: seller.id, isActive: true } });
    if (!row) throw new NotFoundException("Pickup address not found.");
    // Archive, never hard delete: booked shipments keep their pickup link and
    // their own pickup snapshot; the old row stays for history.
    await sellerWriteTx(this.prisma, seller.sessionId, async (tx) => {
      await tx.sellerPickupAddress.update({ where: { id }, data: { isActive: false, archivedAt: new Date(), isDefault: false } });
      if (row.isDefault) {
        const next = await tx.sellerPickupAddress.findFirst({
          where: { sellerId: seller.id, isActive: true, id: { not: id } },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: { id: true },
        });
        if (next) await tx.sellerPickupAddress.update({ where: { id: next.id }, data: { isDefault: true } });
      }
    });
    await this.pickupAudit(seller.sessionId, "ARCHIVED", id, seller.id, "SELLER", null, {});
    return { id, message: "Pickup address archived. Past shipments keep their record." };
  }

  /** Preferences: default courier, default pickup, booking mode. */
  async preferences(seller: SellerRow) {
    const [prefs, accounts, pickups] = await Promise.all([
      this.prisma.sellerCourierPreferences.findUnique({ where: { sellerId: seller.id } }),
      this.prisma.sellerCourierAccount.findMany({ where: { sellerId: seller.id, isActive: true } }),
      this.prisma.sellerPickupAddress.findMany({ where: { sellerId: seller.id } }),
    ]);
    const defaultAccount = prefs?.defaultCourierAccountId
      ? accounts.find((row) => row.id === prefs.defaultCourierAccountId) ?? null
      : accounts.find((row) => row.isDefault) ?? null;
    const defaultPickup = prefs?.defaultPickupAddressId
      ? pickups.find((row) => row.id === prefs.defaultPickupAddressId) ?? null
      : pickups.find((row) => row.isDefault) ?? null;
    return {
      preferences: {
        bookingMode: prefs?.bookingMode ?? "MANUAL",
        serviceType: prefs?.serviceType ?? "STANDARD",
        codEnabled: prefs?.codEnabled ?? true,
        defaultCourierAccountId: defaultAccount?.id ?? null,
        defaultProvider: defaultAccount?.provider ?? null,
        defaultPickupAddressId: defaultPickup?.id ?? null,
      },
      accounts: accounts.map(accountView),
      pickups: pickups.map(pickupView),
    };
  }

  async updatePreferences(seller: SellerActor, input: {
    defaultProvider?: string; defaultCourierAccountId?: string | null;
    defaultPickupAddressId?: string | null; bookingMode?: string; serviceType?: string; codEnabled?: boolean;
  }) {
    let accountId: string | null | undefined;
    if (input.defaultProvider !== undefined) {
      const provider = parseProviderOrThrow(input.defaultProvider);
      const account = await this.sellerAccount(seller.id, provider);
      if (!account) throw new BadRequestException(`Connect your ${COURIER_LABELS[provider]} account before making it default.`);
      accountId = account.id;
    } else if (input.defaultCourierAccountId !== undefined) {
      accountId = input.defaultCourierAccountId;
      if (accountId) {
        const account = await this.prisma.sellerCourierAccount.findFirst({ where: { id: accountId, sellerId: seller.id, isActive: true } });
        if (!account) throw new BadRequestException("That courier account is not connected to your store.");
      }
    }
    let pickupId: string | null | undefined;
    if (input.defaultPickupAddressId !== undefined) {
      pickupId = input.defaultPickupAddressId;
      if (pickupId) {
        const pickup = await this.prisma.sellerPickupAddress.findFirst({ where: { id: pickupId, sellerId: seller.id } });
        if (!pickup) throw new BadRequestException("That pickup address does not belong to your store.");
      }
    }
    const bookingMode = input.bookingMode;
    if (bookingMode !== undefined && !["MANUAL", "AUTOMATIC"].includes(bookingMode)) {
      throw new BadRequestException("Booking mode must be MANUAL or AUTOMATIC.");
    }
    const serviceType = input.serviceType?.trim().toUpperCase().slice(0, 40);

    if (accountId) {
      const current = await this.prisma.sellerCourierPreferences.findUnique({ where: { sellerId: seller.id } });
      if (current?.defaultCourierAccountId !== accountId) {
        const target = await this.prisma.sellerCourierAccount.findUnique({ where: { id: accountId } });
        if (target) {
          await this.permissions.assertSellerAction(seller.id, target.provider, "SWITCH");
        }
      }
    }

    const row = await sellerWriteTx(this.prisma, seller.sessionId, async (tx) => {
      const saved = await tx.sellerCourierPreferences.upsert({
      where: { sellerId: seller.id },
      create: {
        sellerId: seller.id,
        defaultCourierAccountId: accountId ?? null,
        defaultPickupAddressId: pickupId ?? null,
        bookingMode: bookingMode ?? "MANUAL",
        serviceType: serviceType || "STANDARD",
        codEnabled: input.codEnabled ?? true,
      },
      update: {
        ...(accountId !== undefined ? { defaultCourierAccountId: accountId } : {}),
        ...(pickupId !== undefined ? { defaultPickupAddressId: pickupId } : {}),
        ...(bookingMode !== undefined ? { bookingMode } : {}),
        ...(serviceType ? { serviceType } : {}),
        ...(input.codEnabled !== undefined ? { codEnabled: input.codEnabled } : {}),
      },
    });
      if (accountId) {
        await tx.sellerCourierAccount.updateMany({ where: { sellerId: seller.id }, data: { isDefault: false } });
        await tx.sellerCourierAccount.update({ where: { id: accountId }, data: { isDefault: true } });
      }
      return saved;
    });
    return {
      preferences: {
        bookingMode: row.bookingMode,
        serviceType: row.serviceType,
        codEnabled: row.codEnabled,
        defaultCourierAccountId: row.defaultCourierAccountId,
        defaultPickupAddressId: row.defaultPickupAddressId,
      },
      message: "Courier preferences saved.",
    };
  }

  /**
   * Courier options for one shipment: the seller's connected couriers first,
   * then platform-enabled couriers. Never includes another seller's account.
   */
  async courierOptions(seller: SellerRow, _sellerOrderId: string) {
    const [accounts, prefs] = await Promise.all([
      this.prisma.sellerCourierAccount.findMany({ where: { sellerId: seller.id } }),
      this.prisma.sellerCourierPreferences.findUnique({ where: { sellerId: seller.id } }),
    ]);
    const byProvider = new Map(accounts.map((row) => [row.provider, row]));
    const defaultAccount = prefs?.defaultCourierAccountId
      ? accounts.find((row) => row.id === prefs.defaultCourierAccountId)
      : accounts.find((row) => row.isDefault);
    // The same resolver the booking uses decides what is offered, so the list
    // never shows a courier that booking would then refuse.
    const options = [];
    for (const provider of COURIER_PROVIDERS) {
      const policy = await this.permissions.policyFor(seller.id, provider);
      const account = byProvider.get(provider) ?? null;
      const choice = resolveCourierAccount({
        provider,
        policy,
        serviceable: null,
        pickupAllowed: null,
        account: account
          ? {
              id: account.id,
              approvalStatus: account.approvalStatus as CourierAccountStatus,
              isActive: account.isActive,
              hasCredentials: Boolean(account.credentialsEncrypted),
            }
          : null,
      });
      if (!choice.ok) continue;
      options.push({
        provider,
        label: COURIER_LABELS[provider],
        source: choice.accountType === "SELLER" ? "SELLER_ACCOUNT" : "PLATFORM",
        isDefault: defaultAccount ? defaultAccount.id === account?.id : false,
        connectionStatus: account?.connectionStatus ?? null,
        approvalStatus: account?.approvalStatus ?? null,
      });
    }
    return {
      options,
      bookingMode: prefs?.bookingMode ?? "MANUAL",
      serviceType: prefs?.serviceType ?? "STANDARD",
    };
  }

  /** Decrypted credentials for a booked shipment's account (status refresh / cancel). */
  async shipmentCredentials(shipment: { sellerCourierAccountId: string | null; provider: string | null }) {
    if (!shipment.sellerCourierAccountId || !shipment.provider) return undefined;
    const account = await this.prisma.sellerCourierAccount.findUnique({ where: { id: shipment.sellerCourierAccountId } });
    const creds = this.sellerCredentials(account);
    if (!creds) return undefined;
    const provider = shipment.provider as CourierProvider;
    return { [provider]: creds } as Partial<Record<CourierProvider, CourierCredentials>>;
  }

  /**
   * RedX area list / pickup stores / charge quote / pickup-store creation
   * on the SELLER's own token. Each call uses only this seller's saved
   * credentials, so one seller can never read another seller's areas or
   * stores. Failures surface the courier's own message, never a fake list.
   */
  private async redxOverrides(seller: SellerRow) {
    const account = await this.sellerAccount(seller.id, "REDX");
    const creds = this.sellerCredentials(account);
    if (!creds?.["REDX_API_KEY"]) {
      throw new BadRequestException("Connect your REDX account first (API access token), then test the connection.");
    }
    return this.overridesFor(creds, "REDX");
  }

  async redxAreas(seller: SellerActor, filter?: { postCode?: string; districtName?: string }) {
    const overrides = await this.redxOverrides(seller);
    await recheckSellerWrite(this.prisma, seller.sessionId);
    const areas = await this.client.redxAreas(overrides, filter);
    return { areas, count: areas.length };
  }

  async redxPickupStores(seller: SellerActor) {
    const overrides = await this.redxOverrides(seller);
    await recheckSellerWrite(this.prisma, seller.sessionId);
    const stores = await this.client.redxStores(overrides);
    return { stores, count: stores.length };
  }

  async redxChargeQuote(seller: SellerActor, input: { deliveryAreaId: number; pickupAreaId: number; codAmountPaisa: bigint; weightGrams?: number | null }) {
    const overrides = await this.redxOverrides(seller);
    await recheckSellerWrite(this.prisma, seller.sessionId);
    const quote = await this.client.redxCharge(input, overrides);
    return {
      deliveryChargePaisa: quote.deliveryChargePaisa.toString(),
      codChargePaisa: quote.codChargePaisa.toString(),
      totalPaisa: quote.totalPaisa.toString(),
    };
  }

  async createRedxPickupStore(seller: SellerActor, input: { name: string; phone: string; address: string; areaId: number }) {
    const overrides = await this.redxOverrides(seller);
    await recheckSellerWrite(this.prisma, seller.sessionId);
    const created = await this.client.createRedxStore(input, overrides);
    return { store: created, message: `Pickup store "${created.name}" created on your REDX account.` };
  }

  async redxPickupStoreInfo(seller: SellerActor, storeId: string) {
    const overrides = await this.redxOverrides(seller);
    await recheckSellerWrite(this.prisma, seller.sessionId);
    const store = await this.client.redxStoreInfo(storeId, overrides);
    return { store };
  }

  /** Stable idempotency key for one seller-order booking. */
  bookingKey(sellerOrderId: string): string {
    return createHash("sha256").update(`seller-book:${sellerOrderId}`).digest("hex").slice(0, 48);
  }
}
