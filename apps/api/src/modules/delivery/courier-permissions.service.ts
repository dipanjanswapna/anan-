import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { startOfPlatformDay } from "../../database/platform-time";
import { adminWriteTx, type AdminWriteActor } from "./session-guard";
import { COURIER_LABELS, credentialStatus, COURIER_PROVIDERS, type CourierProvider } from "./courier-providers";
import {
  DEFAULT_GLOBAL_COURIER_POLICY,
  approvalAfterTest,
  checkSellerCourierAction,
  initialApprovalStatus,
  resolveCourierAccount,
  type CourierAccountChoice,
  type CourierAccountStatus,
  type CourierPermissionPolicy,
  type GlobalCourierPolicy,
  type SellerCourierAction,
  type SellerCourierPolicy,
} from "./courier-account-resolver";

/**
 * Reads and writes the delivery permission rows, and answers the two questions
 * the delivery module needs:
 *
 * - May this seller manage a courier account of their own?
 * - Which account books this parcel, and if none, why not?
 *
 * The decision rules live in `courier-account-resolver.ts` (pure, unit tested).
 * This service only loads the rows, applies the Dhaka-day counter, and turns a
 * refusal into a `ForbiddenException` with a typed code the UI can explain.
 */

/** How a seller row stores its values. Null means "follow the global value". */
export type SellerPermissionInput = {
  allowOwnCredentials?: boolean | null;
  allowCentralFallback?: boolean | null;
  allowedProviders?: string[];
  dailyShipmentLimit?: number | null;
  note?: string | null;
};

export type GlobalPermissionInput = Partial<GlobalCourierPolicy> & { note?: string | null };

type PermissionRow = {
  allowSellerOwnCredentials: boolean | null;
  allowSellerCourierConnection: boolean | null;
  requireAdminApproval: boolean | null;
  allowAutoApproval: boolean | null;
  allowSellerDisconnect: boolean | null;
  allowSellerSwitching: boolean | null;
  allowCentralFallback: boolean | null;
  allowSellerBulkBooking: boolean | null;
  allowedProviders: string;
  dailyShipmentLimit: number | null;
  note: string | null;
  updatedByUserId: string | null;
  updatedAt: Date;
};

function globalKey() {
  return "GLOBAL";
}

function providerKey(provider: CourierProvider) {
  return `PROVIDER:${provider}`;
}

function sellerKey(sellerId: string) {
  return `SELLER:${sellerId}`;
}

/** Merge one policy row over the shipped defaults. */
export function mergeGlobalPolicy(row: Partial<PermissionRow> | null | undefined): GlobalCourierPolicy {
  const pick = <K extends keyof GlobalCourierPolicy>(field: K): boolean =>
    typeof row?.[field] === "boolean" ? (row[field] as boolean) : DEFAULT_GLOBAL_COURIER_POLICY[field];
  return {
    allowSellerOwnCredentials: pick("allowSellerOwnCredentials"),
    allowSellerCourierConnection: pick("allowSellerCourierConnection"),
    requireAdminApproval: pick("requireAdminApproval"),
    allowAutoApproval: pick("allowAutoApproval"),
    allowSellerDisconnect: pick("allowSellerDisconnect"),
    allowSellerSwitching: pick("allowSellerSwitching"),
    allowCentralFallback: pick("allowCentralFallback"),
    allowSellerBulkBooking: pick("allowSellerBulkBooking"),
  };
}

function parseProviders(value: string): string[] {
  return String(value ?? "")
    .split(",")
    .map((item) => item.trim().toUpperCase())
    .filter((item) => (COURIER_PROVIDERS as readonly string[]).includes(item));
}

@Injectable()
export class CourierPermissionsService {
  constructor(private readonly prisma: PrismaService) {}

  // --------------------------------------------------------------- reading

  async globalPolicy(): Promise<GlobalCourierPolicy> {
    const row = await this.prisma.courierPermission.findUnique({ where: { key: globalKey() } });
    return mergeGlobalPolicy(row);
  }

  /** Provider-wise switch for seller-owned credentials. Off unless set. */
  async providerOwnCredentialsAllowed(provider: CourierProvider): Promise<boolean> {
    const row = await this.prisma.courierPermission.findUnique({ where: { key: providerKey(provider) } });
    return row?.allowSellerOwnCredentials === true;
  }

  async sellerPolicy(sellerId: string): Promise<SellerCourierPolicy | null> {
    const row = await this.prisma.courierPermission.findUnique({ where: { key: sellerKey(sellerId) } });
    if (!row) return null;
    const shipmentsToday = await this.shipmentsToday(sellerId);
    return {
      allowOwnCredentials: row.allowSellerOwnCredentials,
      allowCentralFallback: row.allowCentralFallback,
      allowedProviders: parseProviders(row.allowedProviders),
      dailyShipmentLimit: row.dailyShipmentLimit,
      shipmentsToday,
    };
  }

  private async shipmentsToday(sellerId: string): Promise<number> {
    return this.prisma.courierShipment.count({
      where: { sellerOrder: { sellerId }, createdAt: { gte: startOfPlatformDay(new Date()) } },
    });
  }

  /** Everything the resolver needs for one seller and one provider. */
  async policyFor(
    sellerId: string,
    provider: CourierProvider,
    providerLabel: string = COURIER_LABELS[provider],
  ): Promise<CourierPermissionPolicy> {
    const [globalRow, providerRow, setting, seller] = await Promise.all([
      this.prisma.courierPermission.findUnique({ where: { key: globalKey() } }),
      this.prisma.courierPermission.findUnique({ where: { key: providerKey(provider) } }),
      this.prisma.courierSetting.findUnique({ where: { provider } }),
      this.sellerPolicy(sellerId),
    ]);
    return {
      providerLabel,
      global: mergeGlobalPolicy(globalRow),
      providerOwnCredentialsAllowed: providerRow?.allowSellerOwnCredentials === true,
      providerEnabled: Boolean(setting?.enabled),
      centralAccountReady: credentialStatus()[provider],
      seller,
    };
  }

  // ------------------------------------------------------------- decisions

  /**
   * Throw when the seller may not connect, test, disconnect, switch or
   * bulk-book. Called by the seller routes before any credential is saved, so
   * a policy change stops new work at once while existing shipments keep
   * tracking with the account they were booked with.
   */
  async assertSellerAction(
    sellerId: string,
    provider: CourierProvider,
    action: SellerCourierAction,
  ): Promise<void> {
    const policy = await this.policyFor(sellerId, provider);
    const result = checkSellerCourierAction(policy, action);
    if (!result.allowed) throw new ForbiddenException({ code: result.code, message: result.message });
  }

  /** The approval state a new or re-saved seller account starts in. */
  async initialApproval(sellerId: string, provider: CourierProvider): Promise<CourierAccountStatus> {
    return initialApprovalStatus(await this.policyFor(sellerId, provider));
  }

  /** Approval state after a successful connection test. */
  async approvalAfterSuccessfulTest(
    sellerId: string,
    provider: CourierProvider,
    current: CourierAccountStatus,
  ): Promise<CourierAccountStatus> {
    return approvalAfterTest(await this.policyFor(sellerId, provider), current);
  }

  /**
   * Pick the courier account for one booking. Returns the choice plus the
   * seller's account row (null for a central booking). A refusal is a
   * `ForbiddenException` carrying the typed code, so the seller sees the exact
   * reason and no booking attempt is written.
   */
  async resolveBookingAccount(
    sellerId: string,
    provider: CourierProvider,
    options: { serviceable?: boolean | null; pickupAllowed?: boolean | null } = {},
  ): Promise<{ choice: Extract<CourierAccountChoice, { ok: true }>; account: { id: string; credentialsEncrypted: string } | null }> {
    const [policy, account] = await Promise.all([
      this.policyFor(sellerId, provider),
      this.prisma.sellerCourierAccount.findUnique({ where: { sellerId_provider: { sellerId, provider } } }),
    ]);
    const choice = resolveCourierAccount({
      provider,
      policy,
      serviceable: options.serviceable ?? null,
      pickupAllowed: options.pickupAllowed ?? null,
      account: account
        ? {
            id: account.id,
            approvalStatus: account.approvalStatus as CourierAccountStatus,
            isActive: account.isActive,
            hasCredentials: Boolean(account.credentialsEncrypted),
          }
        : null,
    });
    if (!choice.ok) throw new ForbiddenException({ code: choice.code, message: choice.message });
    // A central booking never carries another seller's account row.
    const usedAccount =
      choice.accountType === "SELLER" && account && account.id === choice.accountId ? account : null;
    return { choice, account: usedAccount };
  }

  // ---------------------------------------------------------- admin views

  async adminPolicyView() {
    const rows = await this.prisma.courierPermission.findMany({
      where: { scope: { in: ["GLOBAL", "PROVIDER"] } },
    });
    const globalRow = rows.find((row) => row.key === globalKey()) ?? null;
    const providerRows = new Map(rows.filter((row) => row.scope === "PROVIDER").map((row) => [row.provider, row]));
    return {
      global: mergeGlobalPolicy(globalRow),
      globalNote: globalRow?.note ?? null,
      globalUpdatedAt: globalRow?.updatedAt.toISOString() ?? null,
      globalUpdatedByUserId: globalRow?.updatedByUserId ?? null,
      providers: COURIER_PROVIDERS.map((provider) => {
        const row = providerRows.get(provider);
        return {
          provider,
          allowSellerOwnCredentials: row?.allowSellerOwnCredentials === true,
          note: row?.note ?? null,
          updatedAt: row?.updatedAt.toISOString() ?? null,
          updatedByUserId: row?.updatedByUserId ?? null,
        };
      }),
    };
  }

  async sellerPolicyView(query: { q?: string } = {}) {
    const rows = await this.prisma.courierPermission.findMany({
      where: {
        scope: "SELLER",
        ...(query.q?.trim()
          ? { seller: { is: { storeName: { contains: query.q.trim(), mode: "insensitive" } } } }
          : {}),
      },
      include: { seller: { select: { id: true, storeName: true, status: true } } },
      orderBy: { updatedAt: "desc" },
      take: 100,
    });
    return {
      sellers: rows.map((row) => ({
        sellerId: row.sellerId,
        storeName: row.seller?.storeName ?? "",
        sellerStatus: row.seller?.status ?? null,
        allowOwnCredentials: row.allowSellerOwnCredentials,
        allowCentralFallback: row.allowCentralFallback,
        allowedProviders: parseProviders(row.allowedProviders),
        dailyShipmentLimit: row.dailyShipmentLimit,
        note: row.note,
        updatedByUserId: row.updatedByUserId,
        updatedAt: row.updatedAt.toISOString(),
      })),
    };
  }

  // --------------------------------------------------------- admin writes

  async updateGlobal(input: GlobalPermissionInput, actor: AdminWriteActor) {
    const actorUserId = actor.userId;
    const data = {
      allowSellerOwnCredentials: input.allowSellerOwnCredentials,
      allowSellerCourierConnection: input.allowSellerCourierConnection,
      requireAdminApproval: input.requireAdminApproval,
      allowAutoApproval: input.allowAutoApproval,
      allowSellerDisconnect: input.allowSellerDisconnect,
      allowSellerSwitching: input.allowSellerSwitching,
      allowCentralFallback: input.allowCentralFallback,
      allowSellerBulkBooking: input.allowSellerBulkBooking,
      ...(input.note !== undefined ? { note: input.note?.slice(0, 500) || null } : {}),
      updatedByUserId: actorUserId,
    };
    // Undefined fields must not overwrite a stored value.
    const clean = Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined));
    const row = await adminWriteTx(this.prisma, actor, (tx) => tx.courierPermission.upsert({
      where: { key: globalKey() },
      create: { key: globalKey(), scope: "GLOBAL", ...clean, updatedByUserId: actorUserId },
      update: clean,
    }));
    return { global: mergeGlobalPolicy(row), updatedAt: row.updatedAt.toISOString() };
  }

  async updateProviderOwnCredentials(provider: CourierProvider, allowed: boolean, actor: AdminWriteActor, note?: string | null) {
    const actorUserId = actor.userId;
    const row = await adminWriteTx(this.prisma, actor, (tx) => tx.courierPermission.upsert({
      where: { key: providerKey(provider) },
      create: {
        key: providerKey(provider),
        scope: "PROVIDER",
        provider,
        allowSellerOwnCredentials: allowed,
        note: note?.slice(0, 500) || null,
        updatedByUserId: actorUserId,
      },
      update: {
        allowSellerOwnCredentials: allowed,
        ...(note !== undefined ? { note: note?.slice(0, 500) || null } : {}),
        updatedByUserId: actorUserId,
      },
    }));
    return { provider, allowSellerOwnCredentials: row.allowSellerOwnCredentials === true, updatedAt: row.updatedAt.toISOString() };
  }

  /** Upsert one seller's override. `null` clears the override and the row. */
  async updateSellerOverride(sellerId: string, input: SellerPermissionInput, actor: AdminWriteActor) {
    const actorUserId = actor.userId;
    const seller = await this.prisma.sellerProfile.findUnique({ where: { id: sellerId }, select: { id: true, storeName: true } });
    if (!seller) throw new NotFoundException("That seller does not exist.");

    const clears =
      input.allowOwnCredentials === null &&
      input.allowCentralFallback === null &&
      !input.allowedProviders?.length &&
      input.dailyShipmentLimit === null;
    if (clears) {
      await adminWriteTx(this.prisma, actor, (tx) => tx.courierPermission.deleteMany({ where: { key: sellerKey(sellerId) } }));
      return { sellerId, cleared: true, message: "Seller override removed. The global policy applies." };
    }

    const allowedProviders = (input.allowedProviders ?? [])
      .map((value) => String(value).trim().toUpperCase())
      .filter((value) => (COURIER_PROVIDERS as readonly string[]).includes(value));
    const row = await adminWriteTx(this.prisma, actor, (tx) => tx.courierPermission.upsert({
      where: { key: sellerKey(sellerId) },
      create: {
        key: sellerKey(sellerId),
        scope: "SELLER",
        sellerId,
        allowSellerOwnCredentials: input.allowOwnCredentials ?? null,
        allowCentralFallback: input.allowCentralFallback ?? null,
        allowedProviders: allowedProviders.join(","),
        dailyShipmentLimit: input.dailyShipmentLimit ?? null,
        note: input.note?.slice(0, 500) || null,
        updatedByUserId: actorUserId,
      },
      update: {
        ...(input.allowOwnCredentials !== undefined ? { allowSellerOwnCredentials: input.allowOwnCredentials } : {}),
        ...(input.allowCentralFallback !== undefined ? { allowCentralFallback: input.allowCentralFallback } : {}),
        ...(input.allowedProviders !== undefined ? { allowedProviders: allowedProviders.join(",") } : {}),
        ...(input.dailyShipmentLimit !== undefined ? { dailyShipmentLimit: input.dailyShipmentLimit } : {}),
        ...(input.note !== undefined ? { note: input.note?.slice(0, 500) || null } : {}),
        updatedByUserId: actorUserId,
      },
    }));
    return {
      sellerId,
      storeName: seller.storeName,
      allowOwnCredentials: row.allowSellerOwnCredentials,
      allowCentralFallback: row.allowCentralFallback,
      allowedProviders: parseProviders(row.allowedProviders),
      dailyShipmentLimit: row.dailyShipmentLimit,
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
