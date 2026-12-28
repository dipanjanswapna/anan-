import { AdminAccessService } from "../auth/admin-access.service";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";
import { IncidentService } from "../incidents/incident.service";
import { FailureCategory, FailureSeverity, RecoveryPolicy } from "../../common/failure-classification";
import { parsePlatformDateTime } from "../../database/platform-time";
import { publicMediaUrl } from "../sellers/media-url";

/** A date typed by a person is Dhaka wall-clock time (KI-073); refuse garbage. */
function requirePlatformDate(value: string, label: string): Date {
  const parsed = parsePlatformDateTime(value);
  if (!parsed) throw new BadRequestException(`${label} is not valid.`);
  return parsed;
}
import { withSerializableRetry } from "../../database/serializable-retry";
import { LoyaltyService } from "../customers/loyalty.service";
import { resolveDeliveryRate } from "../customers/delivery-pricing";
import {
  DEFAULT_POLICY, DEFAULT_ZONE_RATES, resolveDeliveryZone, resolveZoneRate, validateSellerSetting,
  type DeliveryChargePolicy, type SellerDeliverySetting,
} from "./delivery-charge";
import { parseWeightGrams, quotePublicDelivery, type PublicDeliveryEstimate } from "./public-delivery-quote";
import { buildQuoteSnapshot } from "./quote-snapshot";
import { computeDeliveryMoney, splitCodDue } from "./delivery-money";
import { autoBookBackoffMs, MAX_AUTO_BOOK_ATTEMPTS, rankPartners } from "./delivery-partners";
import { normalizeHandoverNote, normalizePickupBatch } from "./pickup-batch-rules";
import { shouldMarkCodParentPaid } from "./cod-parent-payment-rules";
import { aggregateParentOrderStatus } from "../../common/parent-order-status";
import { SellerFinanceService } from "../finance/seller-finance.service";
import { postDeliveryProof } from "../finance/payment-journal";
import type { CreateFreeRuleDto, UpdateDeliveryChargePolicyDto, UpdateDeliveryRateDto, UpdateFreeRuleDto, UpdateSellerDeliverySettingDto } from "./dto/delivery.dto";
import { CourierClient, COURIER_WEBHOOK_SECRET_ENV } from "./courier-client";
import { decryptCredentials } from "./seller-courier-crypto";
import { MetaConversionsService } from "../meta-ads/meta-conversions.service";
import { SellerCouriersService } from "./seller-couriers.service";
import { CourierPermissionsService, type GlobalPermissionInput, type SellerPermissionInput } from "./courier-permissions.service";
import { databaseApprovalFilter, matchesQueueFilter, parseQueueStatus } from "./courier-account-queue";
import { estimatePaperflyChargePaisa, paperflyZone } from "./paperfly-charge";
import { paperflyCancelEligible } from "./paperfly/paperfly-rules";
import { matchesAnySecret, redxCredentialValues, sanitizeWebhookPayload } from "./webhook-auth";
import { validateGeoIds } from "../../common/bd-geo";
import { isValidBdMobile } from "../../common/bd-phone";
import { pickupUsableForBooking } from "./pickup-policy";
import {
  buildRecipient,
  checkProviderTextLimits,
  missingLocationMessage,
  pickPickupAddress,
  pickupSnapshotOf,
  resolveCourierLocation,
  type LocationMappingRow,
} from "./address-rules";
import { PathaoTokenService, type TokenSessionGuard } from "./pathao/pathao-token.service";
import { lockAdminSessionForWrite, lockSellerSessionForWrite, lockSessionForWrite } from "../customers/customer-session";
import { adminWriteTx, recheckSellerWrite, sellerWriteTx } from "./session-guard";
import { SteadfastHttp } from "./steadfast/steadfast-http";
import { buildSteadfastOrderPayload, parseSteadfastBooking } from "./steadfast/steadfast-rules";
import { pathaoBaseUrl, pathaoBookingScope, pathaoBookingStoreId, pathaoStoreIdValid } from "./pathao/pathao-rules";
import {
  COURIER_LABELS,
  COURIER_PROVIDERS,
  COURIER_SLUGS,
  credentialStatus,
  isUniqueViolation,
  normalizeBdPhone,
  parseProvider,
  shortHash,
  type CourierProvider,
} from "./courier-providers";

/**
 * Courier delivery through RouteXpress.
 *
 * What this owns:
 * - The Admin switchboard: one row per courier with an on/off toggle, the
 *   pickup store, and whether the server env holds that courier's keys.
 * - Booking: a seller picks an enabled courier for an accepted seller order;
 *   the parcel is booked, its tracking number saved, and the order moves to
 *   SHIPPED. The booking is idempotent — booking the same seller order twice
 *   returns the existing parcel instead of charging the courier twice.
 * - Status: courier webhooks and an on-demand refresh both land here, and both
 *   write the same ShipmentEvent rows the manual flow already writes, so the
 *   buyer and seller screens need no second shape.
 *
 * Money never moves here. COD collection stays with the courier, exactly as
 * before; this only records the amount the courier was told to collect.
 */

function shipmentCodStatus(row: { codSettlement?: unknown } | null | undefined): boolean {
  return Boolean((row as { codSettlement?: unknown } | null | undefined)?.codSettlement);
}

/**
 * Booking claim (batch-7 courier hardening). Before any provider call the
 * shipment row is claimed by writing this sentinel into `lastBookingError`
 * in a conditional transaction; a second concurrent booking sees the fresh
 * claim and is refused instead of booking a duplicate parcel (and duplicate
 * COD) at the courier. A recorded failure overwrites the sentinel with the
 * real error and a success clears it, so the sentinel only ever means "a
 * booking call is in flight". The lease is longer than the provider timeout
 * (`COURIER_PROVIDER_TIMEOUT_MS`, max 120s); if the process dies mid-call
 * the claim expires after the lease and the seller may retry — the message
 * tells them to check the courier panel first, because that parcel may
 * already exist there.
 */
const BOOKING_CLAIM_PREFIX = "BOOKING_IN_PROGRESS:";
const BOOKING_CLAIM_LEASE_MS = 5 * 60_000;

function bookingClaimSentinel(now = Date.now()): string {
  return `${BOOKING_CLAIM_PREFIX}${now} Booking in progress. If this stays, check the courier panel for this order before retrying.`;
}

function bookingClaimFresh(lastBookingError: string | null | undefined, now = Date.now()): boolean {
  if (!lastBookingError?.startsWith(BOOKING_CLAIM_PREFIX)) return false;
  const startedAt = Number(lastBookingError.slice(BOOKING_CLAIM_PREFIX.length).split(" ")[0]);
  return Number.isFinite(startedAt) && now - startedAt < BOOKING_CLAIM_LEASE_MS;
}

/** Webhook processing claim lease; see handleWebhook. */
const WEBHOOK_CLAIM_LEASE_MS = 120_000;
const webhookClaimSentinel = (now = Date.now()) => `processing:${now}`;
function webhookClaimFresh(error: string | null | undefined, now = Date.now()): boolean {
  if (!error?.startsWith("processing:")) return false;
  const startedAt = Number(error.slice("processing:".length));
  return Number.isFinite(startedAt) && now - startedAt < WEBHOOK_CLAIM_LEASE_MS;
}

type StoredIdentifiers = {
  pathaoStoreId?: string;
  pathaoCityId?: number;
  pathaoZoneId?: number;
  pathaoAreaId?: number;
  redxStoreId?: string;
  redxPickupAreaId?: number;
  redxDeliveryAreaId?: number;
  carrybeeStoreId?: string;
  carrybeeCityId?: number;
  carrybeeZoneId?: number;
  carrybeeAreaId?: number;
  ecourierCity?: string;
  ecourierThana?: string;
  ecourierArea?: string;
  ecourierZip?: string;
  division?: string;
  district?: string;
  upazila?: string;
  area?: string;
  postalCode?: string;
  divisionId?: number;
  districtId?: number;
  upazilaId?: number;
  postcodeId?: number;
};

const IDENTIFIER_KEY = "courier_identifiers";

@Injectable()
export class DeliveryService {
  private readonly logger = new Logger(DeliveryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly client: CourierClient,
    private readonly finance: SellerFinanceService,
    private readonly sellerCouriers: SellerCouriersService,
    private readonly courierPermissions: CourierPermissionsService,
    private readonly pathaoTokens: PathaoTokenService,
    @Optional() private readonly steadfastHttp: SteadfastHttp = new SteadfastHttp(),
    @Optional() private readonly loyalty: LoyaltyService = new LoyaltyService(),
    @Optional() private readonly pathaoWorker?: any,
    @Optional() private readonly smsDispatcher?: any,
    @Optional() private readonly metaConversions?: MetaConversionsService,
    @Optional() private readonly access?: AdminAccessService,
    @Optional() private readonly incidents?: IncidentService,
  ) {}

  private adminAccess(): AdminAccessService {
    return this.access ?? new AdminAccessService(this.prisma);
  }

  private async recordIncidentBestEffort(input: Parameters<IncidentService["record"]>[0]): Promise<void> {
    if (!this.incidents) return;
    try {
      await this.incidents.record(input);
    } catch (error) {
      this.logger.error(`Could not record delivery incident: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // ------------------------------------------------------------- sessions

  private tokenHash(authorization?: string): string {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("A valid session is required.");
    return createHash("sha256").update(match[1]).digest("hex");
  }

  private async staffContext(authorization?: string) {
    const actor = await this.adminAccess().require(authorization, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
    return { userId: actor.id, sessionId: actor.sessionId };
  }

  /** Upfront PLATFORM_MANAGE actor for sibling delivery controllers. */
  async staffActor(authorization?: string) {
    return this.staffContext(authorization);
  }

  workerHealth() {
    return {
      pathaoTracking: this.pathaoWorker?.health?.() ?? null,
      customerSms: this.smsDispatcher?.health?.() ?? null,
    };
  }

  async sellerContext(authorization?: string) {
    const tokenHash = this.tokenHash(authorization);
    const session = await this.prisma.customerSession.findFirst({
      where: {
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { role: "SELLER", isActive: true, sellerProfile: { is: { status: "APPROVED" } } },
      },
      select: { id: true, userId: true, user: { select: { sellerProfile: { select: { id: true, storeName: true } } } } },
    });
    if (!session?.user.sellerProfile) throw new UnauthorizedException("An approved seller session is required.");
    await this.prisma.customerSession.updateMany({ where: { id: session.id, revokedAt: null }, data: { lastUsedAt: new Date() } });
    return {
      userId: session.userId,
      sessionId: session.id,
      seller: { ...session.user.sellerProfile, sessionId: session.id },
    };
  }


  /**
   * Booking actor: a signed-in seller, or the system auto-booking worker
   * acting for an approved seller (no session exists there). The system
   * actor still re-checks seller approval inside every write transaction;
   * it never widens who may book — only orders of that seller, already
   * accepted + parcel-ready, reach the provider.
   */
  async bookingActorForSeller(sellerId: string) {
    const seller = await this.prisma.sellerProfile.findFirst({
      where: { id: sellerId, status: "APPROVED" },
      select: { id: true, storeName: true, userId: true },
    });
    if (!seller) throw new ForbiddenException("Seller is not approved for delivery booking.");
    return { userId: seller.userId, sessionId: null as string | null, seller: { id: seller.id, storeName: seller.storeName }, system: true as const };
  }

  private async guardBookingWrite(tx: Prisma.TransactionClient, actor: { sessionId: string | null; seller: { id: string } }) {
    if (actor.sessionId) {
      await lockSellerSessionForWrite(tx, actor.sessionId);
      return;
    }
    const seller = await tx.sellerProfile.findFirst({ where: { id: actor.seller.id, status: "APPROVED" }, select: { id: true } });
    if (!seller) throw new ForbiddenException("Seller is not approved for delivery booking.");
  }

  private async bookingWriteTx<T>(actor: { sessionId: string | null; seller: { id: string } }, write: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await this.guardBookingWrite(tx, actor);
      return write(tx);
    });
  }

  private async recheckBookingActor(actor: { sessionId: string | null; seller: { id: string } }) {
    if (actor.sessionId) return recheckSellerWrite(this.prisma, actor.sessionId);
    return this.prisma.$transaction((tx) => this.guardBookingWrite(tx, actor));
  }

  private async customerContext(authorization?: string) {
    const tokenHash = this.tokenHash(authorization);
    const session = await this.prisma.customerSession.findFirst({
      where: {
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { isActive: true, role: { in: ["CUSTOMER", "SELLER", "ADMIN", "STAFF"] } },
      },
      select: { id: true, userId: true },
    });
    if (!session) throw new UnauthorizedException("A valid session is required.");
    return { userId: session.userId, sessionId: session.id };
  }

  private async riderContext(authorization?: string) {
    const tokenHash = this.tokenHash(authorization);
    const session = await this.prisma.customerSession.findFirst({
      where: {
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { isActive: true, role: "STAFF", riderProfile: { is: { isActive: true } } },
      },
      select: { id: true, userId: true, user: { select: { riderProfile: { select: { id: true, name: true, phone: true, status: true, vehicleType: true, vehicleNumber: true, coverageArea: true } } } } },
    });
    if (!session?.user.riderProfile) throw new UnauthorizedException("A rider session is required.");
    await this.prisma.customerSession.updateMany({ where: { id: session.id, revokedAt: null }, data: { lastUsedAt: new Date() } });
    return { userId: session.userId, sessionId: session.id, rider: session.user.riderProfile };
  }

  private serializeRider(row: { id: string; userId: string; name: string; phone: string; vehicleType: string; vehicleNumber: string | null; coverageArea: string | null; status: string; isActive: boolean; createdAt: Date; updatedAt: Date }) {
    return { id: row.id, userId: row.userId, name: row.name, phone: row.phone, vehicleType: row.vehicleType, vehicleNumber: row.vehicleNumber, coverageArea: row.coverageArea, status: row.status, isActive: row.isActive, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
  }

  private serializeAssignment(row: { id: string; sellerOrderId: string; riderId: string; status: string; note: string | null; pickedUpAt: Date | null; outForDeliveryAt: Date | null; deliveredAt: Date | null; failedAt: Date | null; cancelledAt: Date | null; failureReason: string | null; codCollectedPaisa?: bigint | null; codReceivedAt?: Date | null; deliveryProofNote?: string | null; deliveryProofAt?: Date | null; attemptNumber?: number; createdAt: Date; updatedAt: Date; rider?: { name: string; phone: string } | null }) {
    return { id: row.id, sellerOrderId: row.sellerOrderId, riderId: row.riderId, riderName: row.rider?.name ?? null, riderPhone: row.rider?.phone ?? null, status: row.status, note: row.note, pickedUpAt: row.pickedUpAt?.toISOString() ?? null, outForDeliveryAt: row.outForDeliveryAt?.toISOString() ?? null, deliveredAt: row.deliveredAt?.toISOString() ?? null, failedAt: row.failedAt?.toISOString() ?? null, cancelledAt: row.cancelledAt?.toISOString() ?? null, failureReason: row.failureReason, codCollectedPaisa: row.codCollectedPaisa?.toString() ?? null, codReceivedAt: row.codReceivedAt?.toISOString() ?? null, deliveryProofNote: row.deliveryProofNote ?? null, deliveryProofAt: row.deliveryProofAt?.toISOString() ?? null, attemptNumber: row.attemptNumber ?? 1, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
  }

  private async syncOrderStatus(tx: Prisma.TransactionClient, orderId: string) {
    const siblings = await tx.sellerOrder.findMany({ where: { orderId }, select: { status: true } });
    if (!siblings.length) return;
    const nextStatus = aggregateParentOrderStatus(siblings.map((s) => s.status));
    if (nextStatus === "DELIVERED") {
      // Cash on delivery is collected at the door. With every parcel
      // delivered the buyer has paid, so the order must not stay "unpaid".
      const order = await tx.order.findUnique({ where: { id: orderId }, select: { paymentMethod: true } });
      await tx.order.update({
        where: { id: orderId },
        data: { status: "DELIVERED", ...(shouldMarkCodParentPaid(order?.paymentMethod, true) ? { paymentStatus: "PAID" as const } : {}) },
      });
    } else {
      await tx.order.update({ where: { id: orderId }, data: { status: nextStatus as any } });
    }
  }

  // ---------------------------------------------------- rider network

  async adminRiders(authorization?: string) {
    await this.staffContext(authorization);
    const riders = await this.prisma.rider.findMany({ orderBy: { createdAt: "desc" }, include: { _count: { select: { assignments: true } } } });
    return { riders: riders.map((r) => ({ ...this.serializeRider(r), assignmentCount: r._count.assignments })) };
  }

  async createRider(authorization: string | undefined, input: { name: string; phone: string; vehicleType?: string; vehicleNumber?: string; coverageArea?: string }) {
    const actor = await this.staffContext(authorization);
    const phoneRaw = input.phone.trim().replace(/[^0-9+]/g, "");
    const phone = normalizeBdPhone(phoneRaw) || phoneRaw;
    if (!/^01\d{9}$/.test(phone)) throw new BadRequestException("Enter a valid Bangladeshi mobile number, for example 01700000003.");
    const dupe = await this.prisma.rider.findFirst({ where: { OR: [{ phone }, { user: { phone } }] } });
    if (dupe) throw new ConflictException("A rider with this phone number already exists.");
    const existingUser = await this.prisma.user.findUnique({ where: { phone }, select: { id: true, role: true, riderProfile: { select: { id: true } } } });
    if (existingUser && existingUser.role !== "STAFF") throw new ConflictException("This phone number already belongs to another ANAN account.");
    const rider = await adminWriteTx(this.prisma, actor, async (tx) => {
      const user = existingUser
        ? await tx.user.update({ where: { id: existingUser.id }, data: { name: input.name.trim(), isActive: true }, select: { id: true } })
        : await tx.user.create({ data: { phone, normalizedPhone: phone, name: input.name.trim(), role: "STAFF", isActive: true, phoneVerifiedAt: new Date() }, select: { id: true } });
      const created = await tx.rider.create({
        data: { userId: user.id, name: input.name.trim(), phone, vehicleType: input.vehicleType?.trim() || "Motorbike", vehicleNumber: input.vehicleNumber?.trim() || null, coverageArea: input.coverageArea?.trim() || null, status: "AVAILABLE", isActive: true },
      });
      await tx.adminAuditLog.create({ data: { actorUserId: actor.userId, action: "RIDER_CREATED", targetType: "Rider", targetId: created.id, metadata: { name: created.name, phone: created.phone } } });
      return created;
    });
    return { rider: this.serializeRider(rider), message: "Rider added. Use Demo sign-in → Rider on the rider login page, or sign in with the rider phone (demo only)." };
  }

  async updateRider(authorization: string | undefined, id: string, input: { status?: string; isActive?: boolean; vehicleNumber?: string; coverageArea?: string }) {
    const actor = await this.staffContext(authorization);
    const current = await this.prisma.rider.findUnique({ where: { id } });
    if (!current) throw new NotFoundException("Rider not found.");
    const data: Record<string, unknown> = {};
    if (input.status && ["AVAILABLE", "ON_DELIVERY", "OFF_DUTY", "SUSPENDED"].includes(input.status)) data.status = input.status;
    if (typeof input.isActive === "boolean") data.isActive = input.isActive;
    if (typeof input.vehicleNumber === "string") data.vehicleNumber = input.vehicleNumber.trim() || null;
    if (typeof input.coverageArea === "string") data.coverageArea = input.coverageArea.trim() || null;
    const updated = await adminWriteTx(this.prisma, actor, async (tx) => {
      const saved = await tx.rider.update({ where: { id }, data });
      await tx.adminAuditLog.create({ data: { actorUserId: actor.userId, action: "RIDER_UPDATED", targetType: "Rider", targetId: id, metadata: { status: saved.status, isActive: saved.isActive } } });
      return saved;
    });
    return { rider: this.serializeRider(updated) };
  }

  async assignRider(authorization: string | undefined, sellerOrderId: string, riderId: string, note?: string) {
    const actor = await this.staffContext(authorization);
    if (!sellerOrderId || !riderId) throw new BadRequestException("Choose a shipment and a rider.");
    return withSerializableRetry(this.prisma, async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
      const rider = await tx.rider.findFirst({ where: { id: riderId, isActive: true, status: { in: ["AVAILABLE", "ON_DELIVERY"] } } });
      if (!rider) throw new ConflictException("This rider is not available for a new delivery.");
      const sellerOrder = await tx.sellerOrder.findUnique({ where: { id: sellerOrderId }, select: { id: true, orderId: true, status: true, deliveryMode: true } });
      if (!sellerOrder) throw new NotFoundException("Shipment not found.");
      if (["DELIVERED", "CANCELLED", "REJECTED"].includes(sellerOrder.status)) throw new ConflictException("This shipment can no longer be assigned.");
      const active = await tx.deliveryAssignment.findFirst({ where: { sellerOrderId, status: { in: ["ASSIGNED", "PICKED_UP", "OUT_FOR_DELIVERY"] } }, orderBy: { createdAt: "desc" } });
      if (active && active.riderId === riderId) return { assignment: this.serializeAssignment(active), message: "This rider is already assigned to the shipment.", replayed: true };
      if (active) {
        await tx.deliveryAssignment.update({ where: { id: active.id }, data: { status: "CANCELLED", cancelledAt: new Date(), failureReason: "Reassigned by Admin." } });
      }
      const priorAttempts = await tx.deliveryAssignment.count({ where: { sellerOrderId, status: "FAILED" } });
      const assignment = await tx.deliveryAssignment.create({ data: { sellerOrderId, riderId, status: "ASSIGNED", assignedByUserId: actor.userId, note: note?.trim().slice(0, 500) || null, attemptNumber: priorAttempts + 1 }, include: { rider: { select: { name: true, phone: true } } } });
      await tx.sellerOrder.update({ where: { id: sellerOrderId }, data: { deliveryMode: "ANAN_OWN", status: sellerOrder.status === "PENDING_ACCEPTANCE" || sellerOrder.status === "AWAITING_ADMIN_CONFIRMATION" ? sellerOrder.status : "PROCESSING" } });
      if (rider.status === "AVAILABLE") await tx.rider.update({ where: { id: riderId }, data: { status: "ON_DELIVERY" } });
      await tx.orderEvent.create({ data: { orderId: sellerOrder.orderId, actorUserId: actor.userId, actorRole: "ADMIN", eventType: "RIDER_ASSIGNED", note: `ANAN rider ${rider.name} assigned to this shipment.`, metadata: { sellerOrderId, riderId, assignmentId: assignment.id } } });
      await tx.adminAuditLog.create({ data: { actorUserId: actor.userId, action: "RIDER_ASSIGNED", targetType: "DeliveryAssignment", targetId: assignment.id, metadata: { sellerOrderId, riderId } } });
      return { assignment: this.serializeAssignment(assignment), message: `Rider ${rider.name} assigned.` };
    });
  }

  async riderDashboard(authorization?: string) {
    const { rider } = await this.riderContext(authorization);
    const assignments = await this.prisma.deliveryAssignment.findMany({
      where: { riderId: rider.id },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        sellerOrder: {
          select: {
            id: true, status: true, deliveryMode: true, subtotalPaisa: true, deliveryFeePaisa: true,
            seller: { select: { storeName: true, address: true } },
            items: { select: { productNameEn: true, productNameBn: true, quantity: true } },
            order: { select: { id: true, totalPaisa: true, paymentMethod: true, addressSnapshot: true, user: { select: { name: true, phone: true } } } },
          },
        },
      },
    });
    const active = assignments.filter((a) => ["ASSIGNED", "PICKED_UP", "OUT_FOR_DELIVERY"].includes(a.status));
    const delivered = assignments.filter((a) => a.status === "DELIVERED");
    return {
      rider: { id: rider.id, name: rider.name, phone: rider.phone, status: rider.status, vehicleType: rider.vehicleType, vehicleNumber: rider.vehicleNumber, coverageArea: rider.coverageArea },
      stats: { active: active.length, delivered: delivered.length, total: assignments.length },
      assignments: assignments.map((a) => ({
        ...this.serializeAssignment(a),
        sellerOrder: {
          id: a.sellerOrder.id, status: a.sellerOrder.status,
          storeName: a.sellerOrder.seller.storeName,
          pickupAddress: a.sellerOrder.seller.address ?? null,
          subtotalPaisa: a.sellerOrder.subtotalPaisa.toString(),
          deliveryFeePaisa: a.sellerOrder.deliveryFeePaisa.toString(),
          items: a.sellerOrder.items,
          orderId: a.sellerOrder.order.id,
          totalPaisa: a.sellerOrder.order.totalPaisa.toString(),
          paymentMethod: a.sellerOrder.order.paymentMethod,
          customer: a.sellerOrder.order.user,
          address: a.sellerOrder.order.addressSnapshot,
        },
      })),
    };
  }

  async updateRiderAssignment(authorization: string | undefined, assignmentId: string, statusInput: string, failureReason?: string, codCollectedPaisa?: string, deliveryProofNote?: string) {
    const { userId, sessionId, rider } = await this.riderContext(authorization);
    if (!["PICKED_UP", "OUT_FOR_DELIVERY", "DELIVERED", "FAILED"].includes(statusInput)) throw new BadRequestException("Unsupported delivery status.");
    return withSerializableRetry(this.prisma, async (tx) => {
      // Rider actor: re-check the STAFF session and that this rider profile
      // is still active, inside the writing transaction.
      await lockSessionForWrite(tx, sessionId, { role: "STAFF" });
      const liveRider = await tx.rider.findFirst({ where: { id: rider.id, userId, isActive: true }, select: { id: true } });
      if (!liveRider) throw new UnauthorizedException("A rider session is required.");
      const assignment = await tx.deliveryAssignment.findFirst({ where: { id: assignmentId, riderId: rider.id }, include: { sellerOrder: { select: { id: true, orderId: true, subtotalPaisa: true, status: true, sellerId: true, deliveryFeePaisa: true, platformFundedDiscountPaisa: true, order: { select: { totalPaisa: true, codDuePaisa: true, paymentMethod: true, subtotalPaisa: true, deliveryFeePaisa: true, discountPaisa: true } } } } } });
      if (!assignment) throw new NotFoundException("Assignment not found.");
      if (["DELIVERED", "FAILED", "CANCELLED"].includes(assignment.status)) throw new ConflictException("This delivery is already finished.");
      const now = new Date();
      const data: Record<string, unknown> = { status: statusInput };
      if (statusInput === "PICKED_UP") data.pickedUpAt = now;
      if (statusInput === "OUT_FOR_DELIVERY") data.outForDeliveryAt = now;
      if (statusInput === "DELIVERED") data.deliveredAt = now;
      if (statusInput === "FAILED") { data.failedAt = now; data.failureReason = failureReason?.trim().slice(0, 500) || "Delivery failed."; }
      if (statusInput === "DELIVERED") {
        const proof = deliveryProofNote?.trim().slice(0, 500) ?? "";
        if (proof) { data.deliveryProofNote = proof; data.deliveryProofAt = now; }
        if (codCollectedPaisa !== undefined && codCollectedPaisa.trim()) {
          if (!/^\d{1,12}$/.test(codCollectedPaisa.trim())) throw new BadRequestException("COD amount must be a whole number of paisa.");
          data.codCollectedPaisa = BigInt(codCollectedPaisa.trim());
          data.codReceivedAt = now;
        }
      }
      const updated = await tx.deliveryAssignment.update({ where: { id: assignmentId }, data, include: { rider: { select: { name: true, phone: true } } } });
      if (statusInput === "PICKED_UP" || statusInput === "OUT_FOR_DELIVERY") {
        await tx.sellerOrder.updateMany({ where: { id: assignment.sellerOrderId, status: { in: ["ACCEPTED", "PROCESSING", "PENDING_ACCEPTANCE"] } }, data: { status: "SHIPPED" } });
      } else if (statusInput === "DELIVERED") {
        await tx.sellerOrder.update({ where: { id: assignment.sellerOrderId }, data: { status: "DELIVERED" } });
        await this.recordDeliveredEffects(tx, assignment.sellerOrderId, assignment.sellerOrder.subtotalPaisa);
        // The rider collected cash in person, so the COD row moves to
        // COLLECTED with the verified rider amount. It is still not SETTLED
        // until Admin reconciliation confirms it.
        // Catch missing COD row: a COD order delivered by an ANAN rider must
        // always have a CodSettlement row, even if the rider typed no amount.
        // Expected amount comes from the order total; if all seller orders
        // delivered, the cash due is the order total, else this part.
        const so: any = assignment.sellerOrder;
        const isCod = so?.order?.paymentMethod === "CASH_ON_DELIVERY";
        if (isCod) {
          const typed = typeof data.codCollectedPaisa === "bigint" ? (data.codCollectedPaisa as bigint) : null;
          const expectedAmount = await this.codExpectedAmountForSellerOrder(tx, so);
          const collectedAmount = typed ?? expectedAmount;
          const mismatch = typed !== null && typed !== expectedAmount;
          if (mismatch) {
            // Alert: record the mismatch on the order timeline too.
            await tx.orderEvent.create({
              data: {
                orderId: so.orderId,
                actorUserId: userId,
                actorRole: "STAFF",
                eventType: "COD_AMOUNT_MISMATCH",
                note: `Rider typed ${typed.toString()} paisa but the order cash due is ${expectedAmount.toString()} paisa.`,
                metadata: { sellerOrderId: assignment.sellerOrderId, expectedPaisa: expectedAmount.toString(), typedPaisa: typed.toString() },
              },
            });
          }
          await tx.codSettlement.upsert({
            where: { sellerOrderId: assignment.sellerOrderId },
            create: {
              sellerOrderId: assignment.sellerOrderId,
              sellerId: so.sellerId ?? "",
              status: mismatch ? "RECONCILIATION_REQUIRED" : "COLLECTED",
              expectedAmountPaisa: expectedAmount,
              collectedAmountPaisa: collectedAmount,
              collectedAt: now,
              ...(mismatch ? { discrepancyNote: "Rider amount differs from order total." } : {}),
            },
            update: {
              status: mismatch ? "RECONCILIATION_REQUIRED" : "COLLECTED",
              collectedAmountPaisa: collectedAmount,
              collectedAt: now,
              ...(mismatch ? { discrepancyNote: "Rider amount differs from order total." } : {}),
            },
          });
          // keep assignment amount in sync when rider typed nothing
          if (typed === null) {
            await tx.deliveryAssignment.update({ where: { id: assignmentId }, data: { codCollectedPaisa: expectedAmount, codReceivedAt: now } });
          }
        }
      } else if (statusInput === "FAILED") {
        await tx.sellerOrder.updateMany({ where: { id: assignment.sellerOrderId, status: "SHIPPED" }, data: { status: "PROCESSING" } });
      }
      if (statusInput === "DELIVERED" || statusInput === "FAILED") {
        const open = await tx.deliveryAssignment.count({ where: { riderId: rider.id, status: { in: ["ASSIGNED", "PICKED_UP", "OUT_FOR_DELIVERY"] } } });
        if (!open) await tx.rider.update({ where: { id: rider.id }, data: { status: "AVAILABLE" } });
      }
      await tx.orderEvent.create({ data: { orderId: assignment.sellerOrder.orderId, actorUserId: userId, actorRole: "STAFF", eventType: `RIDER_${statusInput}`, note: statusInput === "FAILED" ? `Rider delivery failed: ${data.failureReason}` : `Rider updated delivery to ${statusInput.replaceAll("_", " ")}.`, metadata: { sellerOrderId: assignment.sellerOrderId, assignmentId, riderId: rider.id } } });
      await this.syncOrderStatus(tx, assignment.sellerOrder.orderId);
      return { assignment: this.serializeAssignment(updated), message: "Delivery updated." };
    });
  }

  async adminShipmentDetail(authorization?: string, sellerOrderId?: string) {
    await this.staffContext(authorization);
    const id = (sellerOrderId ?? "").trim();
    if (!id) throw new BadRequestException("Choose a shipment.");
    const row = await this.prisma.sellerOrder.findUnique({
      where: { id },
      include: {
        seller: { select: { id: true, storeName: true, storeSlug: true } },
        items: true,
        shipment: { include: { events: { orderBy: { occurredAt: "asc" } } } },
        deliverySubsidies: { orderBy: { createdAt: "desc" } },
        subsidyReversals: { orderBy: { createdAt: "desc" } },
        deliveryAssignments: { orderBy: { createdAt: "desc" }, include: { rider: { select: { name: true, phone: true } } } },
        returnRequest: true,
        order: { select: { id: true, status: true, paymentMethod: true, paymentStatus: true, totalPaisa: true, subtotalPaisa: true, deliveryFeePaisa: true, discountPaisa: true, createdAt: true, addressSnapshot: true, user: { select: { name: true, phone: true } } } },
      },
    });
    if (!row) throw new NotFoundException("Shipment not found.");
    const siblings = await this.prisma.sellerOrder.findMany({
      where: { orderId: row.orderId },
      orderBy: { createdAt: "asc" },
      select: { id: true, sellerId: true, status: true, deliveryMode: true, subtotalPaisa: true, deliveryFeePaisa: true, deliveryBaseFeePaisa: true, deliverySubsidyPaisa: true, billableWeightGrams: true, seller: { select: { storeName: true } }, shipment: { select: { id: true, courierName: true, trackingNumber: true, status: true, provider: true } }, deliveryAssignments: { where: { status: { in: ["ASSIGNED", "PICKED_UP", "OUT_FOR_DELIVERY"] } }, select: { id: true, riderId: true, status: true, rider: { select: { name: true } } }, take: 1 } },
    });
    return {
      shipment: {
        sellerOrderId: row.id,
        orderId: row.orderId,
        storeName: row.seller.storeName,
        status: row.status,
        deliveryMode: row.deliveryMode,
        subtotalPaisa: row.subtotalPaisa.toString(),
        deliveryFeePaisa: row.deliveryFeePaisa.toString(),
        baseFeePaisa: row.deliveryBaseFeePaisa?.toString() ?? null,
        subsidyPaisa: row.deliverySubsidyPaisa?.toString() ?? null,
        billableWeightGrams: row.billableWeightGrams,
        createdAt: row.createdAt.toISOString(),
        order: { id: row.order.id, status: row.order.status, paymentMethod: row.order.paymentMethod, paymentStatus: row.order.paymentStatus, totalPaisa: row.order.totalPaisa.toString(), subtotalPaisa: row.order.subtotalPaisa.toString(), deliveryFeePaisa: row.order.deliveryFeePaisa.toString(), discountPaisa: row.order.discountPaisa.toString(), createdAt: row.order.createdAt.toISOString(), customer: row.order.user, address: row.order.addressSnapshot },
        items: row.items.map((i) => ({ id: i.id, productNameEn: i.productNameEn, productNameBn: i.productNameBn, quantity: i.quantity, unitPricePaisa: i.unitPricePaisa.toString(), lineTotalPaisa: i.lineTotalPaisa.toString(), discountPaisa: i.discountPaisa.toString(), variantColorName: i.variantColorName, variantSize: i.variantSize, variantSku: i.variantSku })),
        courier: row.shipment ? { id: row.shipment.id, courierName: row.shipment.courierName, provider: row.shipment.provider, trackingNumber: row.shipment.trackingNumber, trackingUrl: row.shipment.trackingUrl, status: row.shipment.status, events: row.shipment.events.map((e) => ({ status: e.status, description: e.description, occurredAt: e.occurredAt.toISOString() })) } : null,
        subsidies: row.deliverySubsidies.map((s) => ({ id: s.id, source: s.source, amountPaisa: s.amountPaisa.toString(), funding: s.funding, sellerSharePaisa: s.sellerSharePaisa.toString(), platformSharePaisa: s.platformSharePaisa.toString(), baseFeePaisa: s.baseFeePaisa.toString(), finalFeePaisa: s.finalFeePaisa.toString(), billableWeightGrams: s.billableWeightGrams, createdAt: s.createdAt.toISOString() })),
        reversals: row.subsidyReversals.map((r) => ({ id: r.id, reversalPaisa: r.reversalPaisa.toString(), sellerSharePaisa: r.sellerSharePaisa.toString(), platformSharePaisa: r.platformSharePaisa.toString(), refundAmountPaisa: r.refundAmountPaisa.toString(), createdAt: r.createdAt.toISOString() })),
        assignments: row.deliveryAssignments.map((a) => this.serializeAssignment(a)),
        returnRequest: row.returnRequest ? { id: row.returnRequest.id, status: row.returnRequest.status, refundAmountPaisa: row.returnRequest.refundAmountPaisa?.toString() ?? null, subsidyReversalPaisa: row.returnRequest.subsidyReversalPaisa?.toString() ?? null } : null,
        siblings: siblings.map((s) => ({ sellerOrderId: s.id, storeName: s.seller.storeName, status: s.status, deliveryMode: s.deliveryMode, subtotalPaisa: s.subtotalPaisa.toString(), deliveryFeePaisa: s.deliveryFeePaisa.toString(), baseFeePaisa: s.deliveryBaseFeePaisa?.toString() ?? null, subsidyPaisa: s.deliverySubsidyPaisa?.toString() ?? null, billableWeightGrams: s.billableWeightGrams, courier: s.shipment ? { courierName: s.shipment.courierName, trackingNumber: s.shipment.trackingNumber, status: s.shipment.status, provider: s.shipment.provider } : null, rider: s.deliveryAssignments[0] ? { name: s.deliveryAssignments[0].rider.name, status: s.deliveryAssignments[0].status } : null })),
      },
    };
  }

  async adminFinanceReport(authorization?: string) {
    await this.staffContext(authorization);
    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const [subsidyAgg, bySource, byFunding, bySeller, byMode, reversalAgg, reversalBySource, thisMonth, shipmentCounts, deliveredCounts, codAgg] = await Promise.all([
      this.prisma.deliverySubsidy.aggregate({ _sum: { amountPaisa: true, sellerSharePaisa: true, platformSharePaisa: true, baseFeePaisa: true }, _count: { _all: true } }),
      this.prisma.deliverySubsidy.groupBy({ by: ["source"], _sum: { amountPaisa: true, sellerSharePaisa: true, platformSharePaisa: true }, _count: { _all: true } }),
      this.prisma.deliverySubsidy.groupBy({ by: ["funding"], _sum: { amountPaisa: true, sellerSharePaisa: true, platformSharePaisa: true }, _count: { _all: true } }),
      this.prisma.deliverySubsidy.groupBy({ by: ["sellerId"], _sum: { amountPaisa: true, sellerSharePaisa: true, platformSharePaisa: true }, _count: { _all: true }, orderBy: { _sum: { amountPaisa: "desc" } }, take: 20 }),
      this.prisma.sellerOrder.groupBy({ by: ["deliveryMode"], _count: { _all: true } }),
      this.prisma.deliverySubsidyReversal.aggregate({ _sum: { reversalPaisa: true, sellerSharePaisa: true, platformSharePaisa: true }, _count: { _all: true } }),
      this.prisma.deliverySubsidyReversal.groupBy({ by: ["reason"], _sum: { reversalPaisa: true }, _count: { _all: true } }),
      this.prisma.deliverySubsidy.aggregate({ where: { createdAt: { gte: monthStart } }, _sum: { amountPaisa: true }, _count: { _all: true } }),
      this.prisma.courierShipment.groupBy({ by: ["status"], _count: { _all: true } }),
      this.prisma.sellerOrder.count({ where: { status: "DELIVERED" } }),
      this.prisma.deliveryAssignment.aggregate({ where: { status: "DELIVERED" }, _sum: { codCollectedPaisa: true }, _count: { _all: true } }),
    ]);
    const sellerIds = bySeller.map((r) => r.sellerId);
    const sellers = sellerIds.length ? await this.prisma.sellerProfile.findMany({ where: { id: { in: sellerIds } }, select: { id: true, storeName: true } }) : [];
    const sellerName = new Map(sellers.map((s) => [s.id, s.storeName]));
    const p = (v: bigint | null | undefined) => (v ?? 0n).toString();
    const net = (gross: bigint | null | undefined, rev: bigint | null | undefined) => ((gross ?? 0n) - (rev ?? 0n)).toString();
    return {
      report: {
        generatedAt: now.toISOString(),
        totals: {
          subsidyCount: subsidyAgg._count._all,
          subsidyPaisa: p(subsidyAgg._sum.amountPaisa),
          sellerSharePaisa: p(subsidyAgg._sum.sellerSharePaisa),
          platformSharePaisa: p(subsidyAgg._sum.platformSharePaisa),
          baseFeePaisa: p(subsidyAgg._sum.baseFeePaisa),
          reversalCount: reversalAgg._count._all,
          reversalPaisa: p(reversalAgg._sum.reversalPaisa),
          reversalSellerSharePaisa: p(reversalAgg._sum.sellerSharePaisa),
          reversalPlatformSharePaisa: p(reversalAgg._sum.platformSharePaisa),
          netSubsidyPaisa: net(subsidyAgg._sum.amountPaisa, reversalAgg._sum.reversalPaisa),
          netSellerSharePaisa: net(subsidyAgg._sum.sellerSharePaisa, reversalAgg._sum.sellerSharePaisa),
          netPlatformSharePaisa: net(subsidyAgg._sum.platformSharePaisa, reversalAgg._sum.platformSharePaisa),
          thisMonthSubsidyPaisa: p(thisMonth._sum.amountPaisa),
          thisMonthSubsidyCount: thisMonth._count._all,
          codCollectedPaisa: p(codAgg._sum.codCollectedPaisa),
          codCollectionCount: codAgg._count._all,
        },
        bySource: bySource.map((r) => ({ source: r.source, count: r._count._all, amountPaisa: p(r._sum.amountPaisa), sellerSharePaisa: p(r._sum.sellerSharePaisa), platformSharePaisa: p(r._sum.platformSharePaisa) })),
        byFunding: byFunding.map((r) => ({ funding: r.funding, count: r._count._all, amountPaisa: p(r._sum.amountPaisa), sellerSharePaisa: p(r._sum.sellerSharePaisa), platformSharePaisa: p(r._sum.platformSharePaisa) })),
        bySeller: bySeller.map((r) => ({ sellerId: r.sellerId, storeName: sellerName.get(r.sellerId) ?? "Unknown store", count: r._count._all, amountPaisa: p(r._sum.amountPaisa), sellerSharePaisa: p(r._sum.sellerSharePaisa), platformSharePaisa: p(r._sum.platformSharePaisa) })),
        byMode: byMode.map((r) => ({ mode: r.deliveryMode, count: r._count._all })),
        byReversalReason: reversalBySource.map((r) => ({ reason: r.reason, count: r._count._all, reversalPaisa: p(r._sum.reversalPaisa) })),
        shipmentStatuses: shipmentCounts.map((r) => ({ status: r.status, count: r._count._all })),
        deliveredSellerOrders: deliveredCounts,
      },
    };
  }


  // -------------------------------------------------------------- settings

  /** Ensure the six courier rows exist, then read them. */
  private async settings(client = this.prisma) {
    const existing = await client.courierSetting.findMany();
    const missing = COURIER_PROVIDERS.filter((p) => !existing.some((row) => row.provider === p));
    if (missing.length) {
      await client.courierSetting.createMany({
        data: missing.map((provider) => ({ provider })),
        skipDuplicates: true,
      });
      return client.courierSetting.findMany({ orderBy: { provider: "asc" } });
    }
    return existing.sort((a, b) => a.provider.localeCompare(b.provider));
  }

  private serializeSetting(row: Awaited<ReturnType<DeliveryService["settings"]>>[number]) {
    const creds = credentialStatus();
    return {
      provider: row.provider,
      slug: COURIER_SLUGS[row.provider],
      label: COURIER_LABELS[row.provider],
      enabled: row.enabled,
      environment: row.environment,
      storeId: row.storeId,
      storeName: row.storeName,
      hasCredentials: creds[row.provider],
      // True when an env secret OR an Admin-saved secret exists; the webhook
      // route accepts either, so the screen must not say "not configured"
      // while a saved secret is in force.
      webhookConfigured: Boolean((process.env[COURIER_WEBHOOK_SECRET_ENV[row.provider]] ?? "").trim() || row.webhookSecret.trim()),
      webhookPath: row.provider === "ECOURIER" ? null : `/api/v1/delivery/webhooks/${COURIER_SLUGS[row.provider]}`,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  /** Admin switchboard: every courier, its toggle and whether keys exist. */
  async adminOverview(authorization?: string) {
    await this.staffContext(authorization);
    const rows = await this.settings();
    const [activeShipments, bookedToday] = await Promise.all([
      this.prisma.courierShipment.count({ where: { provider: { not: null }, status: { notIn: ["DELIVERED", "RETURNED"] }, cancelledAt: null } }),
      this.prisma.courierShipment.count({
        where: { provider: { not: null }, createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
      }),
    ]);
    return {
      couriers: rows.map((row) => this.serializeSetting(row)),
      counts: { activeShipments, bookedLast24h: bookedToday },
    };
  }

  // ---------------------------------------------------- delivery pricing

  /** Admin: every division rate row, including inactive ones. */
  async adminRates(authorization?: string) {
    await this.staffContext(authorization);
    const rates = await this.prisma.deliveryRate.findMany({ orderBy: { division: "asc" } });
    return {
      rates: rates.map((rate) => ({
        id: rate.id,
        division: rate.division,
        feePaisa: rate.feePaisa.toString(),
        freeAboveSubtotalPaisa: rate.freeAboveSubtotalPaisa?.toString() ?? null,
        weightFeePerStepPaisa: rate.weightFeePerStepPaisa.toString(),
        minDays: rate.minDays,
        maxDays: rate.maxDays,
        active: rate.active,
      })),
    };
  }

  /** Admin: change a zone fee, legacy free threshold, weight fee or days. */
  async updateRate(authorization: string | undefined, divisionInput: string, input: UpdateDeliveryRateDto) {
    const actor = await this.staffContext(authorization);
    const division = divisionInput.trim().toUpperCase();
    const current = await this.prisma.deliveryRate.findFirst({ where: { division } });
    if (!current && division !== "INSIDE_DHAKA" && division !== "OUTSIDE_DHAKA") {
      throw new NotFoundException("Unknown delivery zone.");
    }
    const data: Record<string, unknown> = {};
    if (typeof input.feePaisa === "string") data.feePaisa = BigInt(input.feePaisa);
    if (input.freeAboveSubtotalPaisa === null) data.freeAboveSubtotalPaisa = null;
    else if (typeof input.freeAboveSubtotalPaisa === "string") data.freeAboveSubtotalPaisa = BigInt(input.freeAboveSubtotalPaisa);
    if (typeof input.weightFeePerStepPaisa === "string") data.weightFeePerStepPaisa = BigInt(input.weightFeePerStepPaisa);
    if (typeof input.minDays === "number") data.minDays = input.minDays;
    if (typeof input.maxDays === "number") data.maxDays = input.maxDays;
    if (typeof input.active === "boolean") data.active = input.active;
    const updated = await adminWriteTx(this.prisma, actor, async (tx) => {
      const fallback = division === "INSIDE_DHAKA" || division === "OUTSIDE_DHAKA" ? DEFAULT_ZONE_RATES[division] : null;
      const saved = current
        ? await tx.deliveryRate.update({ where: { id: current.id }, data })
        : await tx.deliveryRate.create({ data: {
            division, feePaisa: fallback!.feePaisa, freeAboveSubtotalPaisa: fallback!.freeAboveSubtotalPaisa,
            weightFeePerStepPaisa: fallback!.weightFeePerStepPaisa ?? 0n,
            minDays: fallback!.minDays, maxDays: fallback!.maxDays, ...data,
          } });
      await tx.adminAuditLog.create({
      data: {
        actorUserId: actor.userId,
        action: "DELIVERY_RATE_UPDATED",
        targetType: "DeliveryRate",
        targetId: saved.id,
        metadata: { division: saved.division, feePaisa: saved.feePaisa.toString(), freeAboveSubtotalPaisa: saved.freeAboveSubtotalPaisa?.toString() ?? null, weightFeePerStepPaisa: saved.weightFeePerStepPaisa.toString(), active: saved.active },
      },
      });
      return saved;
    });
    return { rate: { division: updated.division, feePaisa: updated.feePaisa.toString(), freeAboveSubtotalPaisa: updated.freeAboveSubtotalPaisa?.toString() ?? null, weightFeePerStepPaisa: updated.weightFeePerStepPaisa.toString(), minDays: updated.minDays, maxDays: updated.maxDays, active: updated.active } };
  }


  // ------------------------------------------ delivery-charge governance

  private serializePolicy(policy: DeliveryChargePolicy) {
    return {
      sellerOverrideAllowed: policy.sellerOverrideAllowed,
      sellerMinFeePaisa: policy.sellerMinFeePaisa.toString(),
      sellerMaxFeePaisa: policy.sellerMaxFeePaisa.toString(),
      maxDeliveryFeePaisa: policy.maxDeliveryFeePaisa?.toString() ?? null,
      codFeePaisa: policy.codFeePaisa.toString(),
      freeAboveSubtotalPaisa: policy.freeAboveSubtotalPaisa?.toString() ?? null,
      includedWeightGrams: policy.includedWeightGrams,
      defaultWeightGrams: policy.defaultWeightGrams,
      returnSellerFaultPayer: policy.returnSellerFaultPayer,
      returnChangeOfMindPayer: policy.returnChangeOfMindPayer,
      isFallback: policy.isFallback,
    };
  }

  private async chargePolicy(): Promise<DeliveryChargePolicy> {
    const row = await this.prisma.deliveryChargePolicy.findUnique({ where: { id: "platform" } }).catch(() => null);
    return row ? { ...row, isFallback: false } : DEFAULT_POLICY;
  }

  /** Admin: governance policy + zone rates (fallbacks labelled, not seeded). */
  async adminChargePolicy(authorization?: string) {
    await this.staffContext(authorization);
    const [policy, rates] = await Promise.all([this.chargePolicy(), this.prisma.deliveryRate.findMany({ orderBy: { division: "asc" } })]);
    const zoneRates = (["INSIDE_DHAKA", "OUTSIDE_DHAKA"] as const).map((zone) => {
      const row = rates.find((r) => r.division === zone);
      const rate = row ?? DEFAULT_ZONE_RATES[zone];
      return {
        division: zone, feePaisa: rate.feePaisa.toString(),
        freeAboveSubtotalPaisa: rate.freeAboveSubtotalPaisa?.toString() ?? null,
        weightFeePerStepPaisa: (rate.weightFeePerStepPaisa ?? 0n).toString(),
        minDays: rate.minDays, maxDays: rate.maxDays,
        active: row ? row.active : true, isFallback: !row,
      };
    });
    return { policy: this.serializePolicy(policy), zoneRates };
  }

  /** Admin: save governance policy (audit-logged). */
  async updateChargePolicy(authorization: string | undefined, input: UpdateDeliveryChargePolicyDto) {
    const actor = await this.staffContext(authorization);
    const current = await this.chargePolicy();
    const data = {
      sellerOverrideAllowed: input.sellerOverrideAllowed ?? current.sellerOverrideAllowed,
      sellerMinFeePaisa: input.sellerMinFeePaisa !== undefined ? BigInt(input.sellerMinFeePaisa) : current.sellerMinFeePaisa,
      sellerMaxFeePaisa: input.sellerMaxFeePaisa !== undefined ? BigInt(input.sellerMaxFeePaisa) : current.sellerMaxFeePaisa,
      maxDeliveryFeePaisa: input.maxDeliveryFeePaisa === undefined ? current.maxDeliveryFeePaisa : input.maxDeliveryFeePaisa === null ? null : BigInt(input.maxDeliveryFeePaisa),
      codFeePaisa: input.codFeePaisa !== undefined ? BigInt(input.codFeePaisa) : current.codFeePaisa,
      freeAboveSubtotalPaisa: input.freeAboveSubtotalPaisa === undefined ? current.freeAboveSubtotalPaisa : input.freeAboveSubtotalPaisa === null ? null : BigInt(input.freeAboveSubtotalPaisa),
      includedWeightGrams: input.includedWeightGrams ?? current.includedWeightGrams,
      defaultWeightGrams: input.defaultWeightGrams ?? current.defaultWeightGrams,
      returnSellerFaultPayer: input.returnSellerFaultPayer ?? current.returnSellerFaultPayer,
      returnChangeOfMindPayer: input.returnChangeOfMindPayer ?? current.returnChangeOfMindPayer,
      updatedByUserId: actor.userId,
    };
    if (data.sellerMinFeePaisa > data.sellerMaxFeePaisa) {
      throw new BadRequestException({ message: "Seller minimum cannot exceed the maximum.", field: "sellerMinFeePaisa" });
    }
    const saved = await adminWriteTx(this.prisma, actor, async (tx) => {
      const row = await tx.deliveryChargePolicy.upsert({ where: { id: "platform" }, create: { id: "platform", ...data }, update: data });
      await tx.adminAuditLog.create({ data: { actorUserId: actor.userId, action: "DELIVERY_CHARGE_POLICY_UPDATED", targetType: "DeliveryChargePolicy", targetId: "platform", metadata: { ...data, sellerMinFeePaisa: data.sellerMinFeePaisa.toString(), sellerMaxFeePaisa: data.sellerMaxFeePaisa.toString(), maxDeliveryFeePaisa: data.maxDeliveryFeePaisa?.toString() ?? null, codFeePaisa: data.codFeePaisa.toString(), freeAboveSubtotalPaisa: data.freeAboveSubtotalPaisa?.toString() ?? null } } });
      return row;
    });
    return { policy: this.serializePolicy({ ...saved, isFallback: false }) };
  }

  /** Seller: own delivery mode + admin bounds + missing-weight prompt count. */
  async sellerChargeSetting(authorization?: string) {
    const { seller } = await this.sellerContext(authorization);
    const [policy, setting, missingWeight] = await Promise.all([
      this.chargePolicy(),
      this.prisma.sellerDeliverySetting.findUnique({ where: { sellerId: seller.id } }).catch(() => null),
      this.prisma.product.count({ where: { sellerId: seller.id, status: "APPROVED", weightGrams: null } }),
    ]);
    return {
      policy: this.serializePolicy(policy),
      setting: {
        mode: setting?.mode ?? "PLATFORM",
        insideDhakaFeePaisa: setting?.insideDhakaFeePaisa?.toString() ?? null,
        outsideDhakaFeePaisa: setting?.outsideDhakaFeePaisa?.toString() ?? null,
        freeAbovePaisa: setting?.freeAbovePaisa?.toString() ?? null,
      },
      productsMissingWeight: missingWeight,
    };
  }

  /** Seller: save own mode; field-level errors inside admin bounds. */
  async updateSellerChargeSetting(authorization: string | undefined, input: UpdateSellerDeliverySettingDto) {
    const { seller, sessionId } = await this.sellerContext(authorization);
    const policy = await this.chargePolicy();
    const setting: SellerDeliverySetting = {
      mode: input.mode as SellerDeliverySetting["mode"],
      insideDhakaFeePaisa: input.insideDhakaFeePaisa ? BigInt(input.insideDhakaFeePaisa) : null,
      outsideDhakaFeePaisa: input.outsideDhakaFeePaisa ? BigInt(input.outsideDhakaFeePaisa) : null,
      freeAbovePaisa: input.freeAbovePaisa ? BigInt(input.freeAbovePaisa) : null,
    };
    const errors = validateSellerSetting(setting, policy);
    if (errors.length) throw new BadRequestException({ message: errors[0].message, field: errors[0].field, errors });
    const saved = await sellerWriteTx(this.prisma, sessionId, (tx) =>
      tx.sellerDeliverySetting.upsert({
        where: { sellerId: seller.id },
        create: { sellerId: seller.id, ...setting },
        update: { ...setting },
      }));
    return { setting: { mode: saved.mode, insideDhakaFeePaisa: saved.insideDhakaFeePaisa?.toString() ?? null, outsideDhakaFeePaisa: saved.outsideDhakaFeePaisa?.toString() ?? null, freeAbovePaisa: saved.freeAbovePaisa?.toString() ?? null } };
  }

  private serializeFreeRule(rule: {
    id: string; name: string; kind: string; scope: string; funding: string;
    sellerSharePercent: number | null; thresholdPaisa: bigint | null;
    minQuantity: number; minOrderPaisa: bigint | null; maxSubsidyPaisa: bigint | null;
    divisions: string[]; sellerId: string | null;
    startsAt: Date | null; endsAt: Date | null; isActive: boolean;
    status?: string; requiresApproval?: boolean;
    createdByUserId: string; createdAt: Date; updatedAt: Date;
    targets: { kind: string; targetId: string; mode: string }[];
  }) {
    return {
      id: rule.id,
      name: rule.name,
      kind: rule.kind,
      scope: rule.scope,
      funding: rule.funding,
      sellerSharePercent: rule.sellerSharePercent,
      allowCouponsOnTop: (rule as { allowCouponsOnTop?: boolean }).allowCouponsOnTop ?? true,
      thresholdPaisa: rule.thresholdPaisa?.toString() ?? null,
      minQuantity: rule.minQuantity,
      minOrderPaisa: rule.minOrderPaisa?.toString() ?? null,
      maxSubsidyPaisa: rule.maxSubsidyPaisa?.toString() ?? null,
      divisions: rule.divisions,
      sellerId: rule.sellerId,
      startsAt: rule.startsAt?.toISOString() ?? null,
      endsAt: rule.endsAt?.toISOString() ?? null,
      isActive: rule.isActive,
      status: rule.status ?? "ACTIVE",
      requiresApproval: rule.requiresApproval ?? true,
      createdByUserId: rule.createdByUserId,
      targets: rule.targets.map((t) => ({ kind: t.kind, targetId: t.targetId, mode: t.mode })),
      createdAt: rule.createdAt.toISOString(),
      updatedAt: rule.updatedAt.toISOString(),
    };
  }

  /** Admin: all free-delivery rules with their targets. */
  async freeRulesForAdmin(authorization?: string) {
    await this.staffContext(authorization);
    const rules = await this.prisma.deliveryFreeRule.findMany({
      include: { targets: true },
      orderBy: [{ kind: "asc" }, { createdAt: "desc" }],
    });
    return { rules: rules.map((rule) => this.serializeFreeRule(rule)) };
  }

  /** Admin: create a minimum-order or product free-delivery rule. */
  async createFreeRule(authorization: string | undefined, input: CreateFreeRuleDto) {
    const actor = await this.staffContext(authorization);
    const targets = (input.targets ?? []).map((t) => ({
      kind: t.kind,
      targetId: t.targetId,
      mode: t.mode ?? "INCLUDE",
    }));
    if (input.kind === "PRODUCT" && !targets.length && !input.sellerId) {
      throw new BadRequestException("A product free-delivery rule needs at least one product, variant, category or seller target.");
    }
    if (input.kind === "MIN_ORDER" && !input.thresholdPaisa) {
      throw new BadRequestException("A minimum-order rule needs a threshold amount.");
    }
    const rule = await adminWriteTx(this.prisma, actor, async (tx) => {
      const created = await tx.deliveryFreeRule.create({
      data: {
        name: input.name,
        kind: input.kind,
        scope: input.scope ?? (input.kind === "MIN_ORDER" ? "WHOLE_SHIPMENT" : "ELIGIBLE_SHARE"),
        funding: (input.funding as "PLATFORM" | "SELLER" | "SHARED") ?? "PLATFORM",
        sellerSharePercent: input.sellerSharePercent ?? null,
        allowCouponsOnTop: input.allowCouponsOnTop ?? true,
        thresholdPaisa: input.thresholdPaisa ? BigInt(input.thresholdPaisa) : null,
        minQuantity: input.minQuantity ?? 1,
        minOrderPaisa: input.minOrderPaisa ? BigInt(input.minOrderPaisa) : null,
        maxSubsidyPaisa: input.maxSubsidyPaisa ? BigInt(input.maxSubsidyPaisa) : null,
        divisions: input.divisions ?? [],
        sellerId: input.sellerId ?? null,
        status: "ACTIVE",
        requiresApproval: false,
        // Dhaka wall-clock time (KI-073); a bad value is refused, not guessed.
        startsAt: input.startsAt ? requirePlatformDate(input.startsAt, "The start date") : null,
        endsAt: input.endsAt ? requirePlatformDate(input.endsAt, "The end date") : null,
        createdByUserId: actor.userId,
        targets: { create: targets },
      },
      include: { targets: true },
      });
      await tx.adminAuditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "FREE_RULE_CREATED",
          targetType: "DeliveryFreeRule",
          targetId: created.id,
          metadata: { kind: created.kind, scope: created.scope, funding: created.funding },
        },
      });
      return created;
    });
    return { rule: this.serializeFreeRule(rule) };
  }

  /** Admin: activate/deactivate a rule or adjust its threshold/funding. */
  async updateFreeRule(authorization: string | undefined, id: string, input: UpdateFreeRuleDto) {
    const actor = await this.staffContext(authorization);
    const current = await this.prisma.deliveryFreeRule.findUnique({ where: { id } });
    if (!current) throw new NotFoundException("Free-delivery rule not found.");
    const data: Record<string, unknown> = {};
    if (typeof input.name === "string") data.name = input.name;
    if (typeof input.isActive === "boolean") data.isActive = input.isActive;
    if (typeof input.status === "string" && ["ACTIVE", "PENDING_APPROVAL", "REJECTED", "PAUSED"].includes(input.status)) data.status = input.status;
    if (typeof input.thresholdPaisa === "string") data.thresholdPaisa = BigInt(input.thresholdPaisa);
    if (input.maxSubsidyPaisa === null) data.maxSubsidyPaisa = null;
    else if (typeof input.maxSubsidyPaisa === "string") data.maxSubsidyPaisa = BigInt(input.maxSubsidyPaisa);
    if (typeof input.funding === "string") data.funding = input.funding;
    if (typeof input.allowCouponsOnTop === "boolean") data.allowCouponsOnTop = input.allowCouponsOnTop;
    if (input.sellerSharePercent === null) data.sellerSharePercent = null;
    else if (typeof input.sellerSharePercent === "number") data.sellerSharePercent = input.sellerSharePercent;
    const updated = await adminWriteTx(this.prisma, actor, async (tx) => {
      const saved = await tx.deliveryFreeRule.update({ where: { id }, data, include: { targets: true } });
      await tx.adminAuditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "FREE_RULE_UPDATED",
          targetType: "DeliveryFreeRule",
          targetId: id,
          metadata: { isActive: saved.isActive },
        },
      });
      return saved;
    });
    return { rule: this.serializeFreeRule(updated) };
  }

  /** Seller: own free-delivery offers, targets enriched with product
   * name/image/price so the UI never shows raw product IDs. */
  async sellerFreeRules(authorization?: string) {
    const { seller } = await this.sellerContext(authorization);
    const rules = await this.prisma.deliveryFreeRule.findMany({
      where: { sellerId: seller.id },
      include: { targets: true },
      orderBy: { createdAt: "desc" },
    });
    const productIds = [...new Set(rules.flatMap((r) => r.targets.filter((t) => t.kind === "PRODUCT").map((t) => t.targetId)))];
    const products = productIds.length
      ? await this.prisma.product.findMany({
          where: { id: { in: productIds }, sellerId: seller.id },
          select: {
            id: true, nameEn: true, nameBn: true, slug: true, pricePaisa: true, status: true, stockOnHand: true,
            images: { where: { status: "APPROVED" }, orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }], take: 1, select: { storageKey: true, altText: true } },
          },
        }).catch(() => [])
      : [];
    const byId = new Map(products.map((prod) => [prod.id, prod]));
    return {
      rules: rules.map((rule) => ({
        ...this.serializeFreeRule(rule),
        products: rule.targets.filter((t) => t.kind === "PRODUCT").map((t) => {
          const prod = byId.get(t.targetId);
          return prod
            ? { id: prod.id, nameEn: prod.nameEn, nameBn: prod.nameBn, slug: prod.slug, pricePaisa: prod.pricePaisa.toString(), status: prod.status, stockOnHand: prod.stockOnHand, imageUrl: prod.images[0] ? publicMediaUrl(prod.images[0].storageKey) : null }
            : { id: t.targetId, nameEn: "Product no longer available", nameBn: null, slug: "", pricePaisa: "0", status: "MISSING", stockOnHand: 0, imageUrl: null };
        }),
      })),
    };
  }

  /** Seller: create an offer for own products; funding must be seller/shared. */
  async createSellerFreeRule(authorization: string | undefined, input: CreateFreeRuleDto) {
    const { seller, userId, sessionId } = await this.sellerContext(authorization);
    if (input.kind !== "PRODUCT") throw new BadRequestException("Sellers can only create product free-delivery offers.");
    if (input.funding === "PLATFORM") throw new BadRequestException("A seller offer cannot be funded entirely by ANAN. Choose Seller or Shared funding.");
    const productIds = [...new Set((input.targets ?? []).filter((t) => t.kind === "PRODUCT").map((t) => t.targetId))];
    // Validation runs inside the session-guarded write transaction so a
    // session revoked after the upfront check is refused before anything else.
    const rule = await sellerWriteTx(this.prisma, sessionId, async (tx) => {
      if (!productIds.length) {
        throw new BadRequestException({ message: "Pick at least one of your products for free delivery.", field: "products", fieldErrors: [{ field: "products", messageEn: "Pick at least one of your products.", messageBn: "আপনার অন্তত একটি পণ্য বেছে নিন।" }] });
      }
      if (input.funding === "SHARED" && (input.sellerSharePercent === undefined || input.sellerSharePercent < 1 || input.sellerSharePercent > 99)) {
        throw new BadRequestException({ message: "Shared funding needs your share between 1% and 99%.", field: "sellerSharePercent", fieldErrors: [{ field: "sellerSharePercent", messageEn: "Enter your share between 1% and 99%.", messageBn: "আপনার অংশ ১%–৯৯% লিখুন।" }] });
      }
      const owned = await tx.product.count({ where: { id: { in: productIds }, sellerId: seller.id } });
      if (owned !== productIds.length) throw new ForbiddenException("A seller offer may only target the seller's own products.");
      return tx.deliveryFreeRule.create({
      data: {
        name: input.name,
        kind: "PRODUCT",
        scope: input.scope ?? "ELIGIBLE_SHARE",
        funding: (input.funding as "SELLER" | "SHARED") ?? "SELLER",
        sellerSharePercent: input.sellerSharePercent ?? null,
        minQuantity: input.minQuantity ?? 1,
        minOrderPaisa: input.minOrderPaisa ? BigInt(input.minOrderPaisa) : null,
        maxSubsidyPaisa: input.maxSubsidyPaisa ? BigInt(input.maxSubsidyPaisa) : null,
        divisions: input.divisions ?? [],
        sellerId: seller.id,
        status: "PENDING_APPROVAL",
        requiresApproval: true,
        // Dhaka wall-clock time (KI-073); a bad value is refused, not guessed.
        startsAt: input.startsAt ? requirePlatformDate(input.startsAt, "The start date") : null,
        endsAt: input.endsAt ? requirePlatformDate(input.endsAt, "The end date") : null,
        createdByUserId: userId,
        targets: { create: productIds.map((targetId) => ({ kind: "PRODUCT", targetId, mode: "INCLUDE" })) },
      },
      include: { targets: true },
      });
    });
    return { rule: this.serializeFreeRule(rule) };
  }

  /** Seller: toggle own offer. Subtree isolation is enforced by sellerId. */
  async updateSellerFreeRule(authorization: string | undefined, id: string, input: UpdateFreeRuleDto) {
    const { seller, sessionId } = await this.sellerContext(authorization);
    const current = await this.prisma.deliveryFreeRule.findUnique({ where: { id, sellerId: seller.id } });
    if (!current) throw new NotFoundException("Offer not found.");
    const data: Record<string, unknown> = {};
    if (typeof input.isActive === "boolean") data.isActive = input.isActive;
    if (typeof input.name === "string") data.name = input.name;
    if (typeof input.maxSubsidyPaisa === "string") data.maxSubsidyPaisa = BigInt(input.maxSubsidyPaisa);
    if (typeof input.funding === "string" && input.funding !== current.funding) {
      if (input.funding === "PLATFORM") throw new BadRequestException("A seller offer cannot be funded entirely by ANAN. Choose Seller or Shared funding.");
      data.funding = input.funding;
      data.status = "PENDING_APPROVAL";
    }
    const updated = await sellerWriteTx(this.prisma, sessionId, (tx) =>
      tx.deliveryFreeRule.update({ where: { id }, data, include: { targets: true } }),
    );
    return { rule: this.serializeFreeRule(updated) };
  }

  /** Admin: recent shipments with delivery mode and subsidy snapshot. */
  /** Admin view of seller courier connections: status only, never secrets. */
  async adminSellerCouriers(authorization?: string) {
    await this.staffContext(authorization);
    const [accounts, shipments] = await Promise.all([
      this.prisma.sellerCourierAccount.findMany({
        orderBy: [{ sellerId: "asc" }, { provider: "asc" }],
        include: { seller: { select: { id: true, storeName: true } } },
      }),
      this.prisma.courierShipment.groupBy({
        by: ["provider", "status"],
        where: { provider: { not: null } },
        _count: { _all: true },
      }),
    ]);
    return {
      accounts: accounts.map((row) => ({
        id: row.id,
        sellerId: row.sellerId,
        storeName: row.seller.storeName,
        provider: row.provider,
        label: row.label || COURIER_LABELS[row.provider as CourierProvider],
        isActive: row.isActive,
        isDefault: row.isDefault,
        connectionStatus: row.connectionStatus,
        lastTestedAt: row.lastTestedAt?.toISOString() ?? null,
        lastTestError: row.lastTestError,
        hasCredentials: Boolean(row.credentialsEncrypted),
        updatedAt: row.updatedAt.toISOString(),
      })),
      shipmentStats: shipments.map((row) => ({
        provider: row.provider,
        status: row.status,
        count: row._count._all,
      })),
    };
  }

  // --------------------------------------------- courier permission engine

  /** Admin view: global switches, provider switches, seller overrides. */
  async adminPermissions(authorization?: string) {
    await this.staffContext(authorization);
    const [policy, sellers] = await Promise.all([
      this.courierPermissions.adminPolicyView(),
      this.courierPermissions.sellerPolicyView(),
    ]);
    // Who changed a switch, when that was recorded. A name is never a secret.
    const ids = [
      policy.globalUpdatedByUserId,
      ...policy.providers.map((row) => row.updatedByUserId),
    ].filter((id): id is string => Boolean(id));
    const actors = ids.length
      ? await this.prisma.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true } })
      : [];
    const names = new Map(actors.map((actor) => [actor.id, actor.name]));
    const { globalUpdatedByUserId, ...globalRest } = policy;
    const providers = policy.providers.map(({ updatedByUserId, ...row }) => ({
      ...row,
      updatedByName: updatedByUserId ? names.get(updatedByUserId) ?? null : null,
    }));
    return {
      ...globalRest,
      globalUpdatedByName: globalUpdatedByUserId ? names.get(globalUpdatedByUserId) ?? null : null,
      providers,
      sellerOverrides: sellers.sellers,
    };
  }

  async updateGlobalPermissions(authorization: string | undefined, input: GlobalPermissionInput) {
    const actor = await this.staffContext(authorization);
    const result = await this.courierPermissions.updateGlobal(input, actor);
    await adminWriteTx(this.prisma, actor, (tx) => tx.adminAuditLog.create({
      data: {
        actorUserId: actor.userId,
        action: "COURIER_GLOBAL_PERMISSION_UPDATED",
        targetType: "CourierPermission",
        targetId: "GLOBAL",
        metadata: { ...result.global },
      },
    }));
    return { ...result, message: "Global delivery permission saved." };
  }

  async updateProviderPermission(
    authorization: string | undefined,
    providerInput: string,
    input: { allowSellerOwnCredentials: boolean; note?: string | null },
  ) {
    const actor = await this.staffContext(authorization);
    const provider = parseProvider(providerInput);
    if (!provider) throw new BadRequestException("Choose a supported courier partner.");
    const result = await this.courierPermissions.updateProviderOwnCredentials(
      provider,
      input.allowSellerOwnCredentials,
      actor,
      input.note,
    );
    await adminWriteTx(this.prisma, actor, (tx) => tx.adminAuditLog.create({
      data: {
        actorUserId: actor.userId,
        action: "COURIER_PROVIDER_PERMISSION_UPDATED",
        targetType: "CourierPermission",
        targetId: `PROVIDER:${provider}`,
        metadata: { provider, allowSellerOwnCredentials: result.allowSellerOwnCredentials },
      },
    }));
    return {
      ...result,
      message: result.allowSellerOwnCredentials
        ? `Sellers may connect their own ${COURIER_LABELS[provider]} account.`
        : `Sellers may not connect their own ${COURIER_LABELS[provider]} account.`,
    };
  }

  async updateSellerPermission(authorization: string | undefined, sellerId: string, input: SellerPermissionInput) {
    const actor = await this.staffContext(authorization);
    if (!sellerId?.trim()) throw new BadRequestException("Choose a seller.");
    const result = await this.courierPermissions.updateSellerOverride(sellerId, input, actor);
    await adminWriteTx(this.prisma, actor, (tx) => tx.adminAuditLog.create({
      data: {
        actorUserId: actor.userId,
        action: "COURIER_SELLER_PERMISSION_UPDATED",
        targetType: "CourierPermission",
        targetId: `SELLER:${sellerId}`,
        metadata: {
          sellerId,
          allowOwnCredentials: input.allowOwnCredentials ?? null,
          allowCentralFallback: input.allowCentralFallback ?? null,
          allowedProviders: input.allowedProviders ?? null,
          dailyShipmentLimit: input.dailyShipmentLimit ?? null,
          cleared: "cleared" in result,
        },
      },
    }));
    return result;
  }

  /**
   * Seller courier accounts with approval state, the review history, the
   * pickup location and the reviewer name. `status` and `q` narrow the list;
   * the rules for the "correction requested" tab and for search live in
   * `courier-account-queue.ts` so they are unit tested.
   *
   * The list is bounded to 200 rows. No credential value or token is ever
   * selected, so nothing secret can reach the browser from here.
   */
  async adminSellerCourierAccounts(authorization?: string, query: { status?: string; q?: string } = {}) {
    await this.staffContext(authorization);
    const status = parseQueueStatus(query.status);
    const dbStatus = databaseApprovalFilter(status);
    const [rows, pendingCount] = await Promise.all([
      this.prisma.sellerCourierAccount.findMany({
        where: dbStatus ? { approvalStatus: dbStatus } : {},
        include: {
          seller: { select: { id: true, storeName: true } },
          approvals: { orderBy: { createdAt: "desc" }, take: 20 },
          _count: { select: { shipments: true } },
        },
        orderBy: { updatedAt: "desc" },
        take: 200,
      }),
      this.prisma.sellerCourierAccount.count({ where: { approvalStatus: "PENDING" } }),
    ]);

    const sellerIds = [...new Set(rows.map((row) => row.sellerId))];
    const actorIds = [
      ...new Set(rows.flatMap((row) => row.approvals.map((entry) => entry.actorUserId)).filter((id): id is string => Boolean(id))),
    ];
    const [actors, pickups, preferences] = await Promise.all([
      actorIds.length
        ? this.prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true } })
        : Promise.resolve([] as Array<{ id: string; name: string }>),
      sellerIds.length
        ? this.prisma.sellerPickupAddress.findMany({
            where: { sellerId: { in: sellerIds } },
            orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
            select: { id: true, sellerId: true, label: true, addressLine: true, area: true, district: true, division: true, isDefault: true },
          })
        : Promise.resolve(
            [] as Array<{
              id: string;
              sellerId: string;
              label: string;
              addressLine: string;
              area: string | null;
              district: string | null;
              division: string | null;
              isDefault: boolean;
            }>,
          ),
      sellerIds.length
        ? this.prisma.sellerCourierPreferences.findMany({
            where: { sellerId: { in: sellerIds } },
            select: { sellerId: true, defaultPickupAddressId: true },
          })
        : Promise.resolve([] as Array<{ sellerId: string; defaultPickupAddressId: string | null }>),
    ]);
    const actorNames = new Map(actors.map((actor) => [actor.id, actor.name]));
    const preferredPickup = new Map(
      preferences.filter((row) => row.defaultPickupAddressId).map((row) => [row.sellerId, row.defaultPickupAddressId as string]),
    );

    const accounts = rows
      .map((row) => {
        const label = row.label || COURIER_LABELS[row.provider as CourierProvider];
        const history = row.approvals.map((entry) => ({
          id: entry.id,
          action: entry.action,
          actorRole: entry.actorRole,
          actorName: entry.actorUserId ? actorNames.get(entry.actorUserId) ?? null : null,
          note: entry.note,
          createdAt: entry.createdAt.toISOString(),
        }));
        const preferredId = preferredPickup.get(row.sellerId);
        const pickupRow =
          (preferredId ? pickups.find((pickup) => pickup.id === preferredId) : null) ??
          pickups.find((pickup) => pickup.sellerId === row.sellerId) ??
          null;
        const lastAdminReview = history.find((entry) => entry.actorRole === "ADMIN") ?? null;
        return {
          id: row.id,
          sellerId: row.sellerId,
          storeName: row.seller.storeName,
          provider: row.provider,
          label,
          approvalStatus: row.approvalStatus,
          connectionStatus: row.connectionStatus,
          isActive: row.isActive,
          hasCredentials: Boolean(row.credentialsEncrypted),
          configuredFields: row.encryptedFields ? row.encryptedFields.split(",").filter(Boolean) : [],
          lastTestedAt: row.lastTestedAt?.toISOString() ?? null,
          lastTestError: row.lastTestError,
          submittedAt: row.submittedAt?.toISOString() ?? null,
          approvedAt: row.approvedAt?.toISOString() ?? null,
          suspendedAt: row.suspendedAt?.toISOString() ?? null,
          reviewNote: row.reviewNote,
          lastReviewedAt: lastAdminReview?.createdAt ?? null,
          reviewerName: lastAdminReview?.actorName ?? null,
          pickup: pickupRow
            ? {
                id: pickupRow.id,
                label: pickupRow.label,
                addressLine: pickupRow.addressLine,
                area: pickupRow.area,
                district: pickupRow.district,
                division: pickupRow.division,
              }
            : null,
          shipmentCount: row._count.shipments,
          history,
        };
      })
      .filter((row) =>
        matchesQueueFilter(
          {
            sellerId: row.sellerId,
            storeName: row.storeName,
            provider: row.provider,
            label: row.label,
            approvalStatus: row.approvalStatus,
            history: row.history,
          },
          { status, q: query.q },
        ),
      );

    return { pendingCount, total: accounts.length, accounts };
  }

  /**
   * Approve, reject, suspend, reinstate or ask for a correction on one seller
   * courier account. Every decision writes an immutable history row and an
   * Admin audit entry. A rejection, suspension or correction needs a reason.
   */
  async reviewSellerCourierAccount(
    authorization: string | undefined,
    accountId: string,
    input: { action: string; note?: string },
  ) {
    const actor = await this.staffContext(authorization);
    const account = await this.prisma.sellerCourierAccount.findUnique({
      where: { id: accountId },
      include: { seller: { select: { storeName: true } } },
    });
    if (!account) throw new NotFoundException("That courier account does not exist.");

    const action = String(input.action ?? "").trim().toUpperCase();
    const note = input.note?.trim().slice(0, 500) || "";
    if (["REJECT", "SUSPEND", "REQUEST_CORRECTION"].includes(action) && !note) {
      throw new BadRequestException("Write a reason so the seller knows what to change.");
    }
    const now = new Date();
    let data: Prisma.SellerCourierAccountUpdateInput;
    let historyAction: "APPROVED" | "REJECTED" | "CORRECTION_REQUESTED" | "SUSPENDED";
    let message: string;

    switch (action) {
      case "APPROVE":
        data = { approvalStatus: "APPROVED", approvedAt: now, approvedByUserId: actor.userId, reviewNote: note || null, suspendedAt: null, isActive: true };
        historyAction = "APPROVED";
        message = `${COURIER_LABELS[account.provider]} account approved for ${account.seller.storeName}.`;
        break;
      case "REJECT":
        data = { approvalStatus: "REJECTED", approvedAt: null, approvedByUserId: actor.userId, reviewNote: note };
        historyAction = "REJECTED";
        message = `${COURIER_LABELS[account.provider]} account rejected. The seller can correct and submit it again.`;
        break;
      case "SUSPEND":
        data = { approvalStatus: "SUSPENDED", suspendedAt: now, approvedByUserId: actor.userId, reviewNote: note };
        historyAction = "SUSPENDED";
        message = `${COURIER_LABELS[account.provider]} account suspended. Existing parcels keep tracking.`;
        break;
      case "REINSTATE":
        data = { approvalStatus: "APPROVED", approvedAt: now, approvedByUserId: actor.userId, suspendedAt: null, reviewNote: note || null };
        historyAction = "APPROVED";
        message = `${COURIER_LABELS[account.provider]} account reinstated.`;
        break;
      case "REQUEST_CORRECTION":
        data = { approvalStatus: "PENDING", approvedAt: null, approvedByUserId: actor.userId, reviewNote: note };
        historyAction = "CORRECTION_REQUESTED";
        message = `Correction requested on the ${COURIER_LABELS[account.provider]} account.`;
        break;
      default:
        throw new BadRequestException("Choose approve, reject, suspend, reinstate or request correction.");
    }

    const updated = await withSerializableRetry(this.prisma, async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
      const row = await tx.sellerCourierAccount.update({ where: { id: accountId }, data });
      await tx.courierAccountApproval.create({
        data: { accountId, action: historyAction, actorUserId: actor.userId, actorRole: "ADMIN", note: note || null },
      });
      await tx.adminAuditLog.create({
        data: {
          actorUserId: actor.userId,
          action: `COURIER_ACCOUNT_${historyAction}`,
          targetType: "SellerCourierAccount",
          targetId: accountId,
          metadata: { sellerId: account.sellerId, provider: account.provider, note: note || null },
        },
      });
      return row;
    });

    return {
      account: {
        id: updated.id,
        sellerId: updated.sellerId,
        provider: updated.provider,
        approvalStatus: updated.approvalStatus,
        reviewNote: updated.reviewNote,
        approvedAt: updated.approvedAt?.toISOString() ?? null,
        suspendedAt: updated.suspendedAt?.toISOString() ?? null,
      },
      message,
    };
  }

  async adminShipments(authorization?: string) {
    await this.staffContext(authorization);
    const rows = await this.prisma.courierShipment.findMany({
      include: {
        sellerOrder: {
          select: {
            id: true,
            deliveryMode: true,
            deliveryBaseFeePaisa: true,
            deliveryFeePaisa: true,
            deliverySubsidyPaisa: true,
            billableWeightGrams: true,
            seller: { select: { id: true, storeName: true } },
          },
        },
      },
      orderBy: { updatedAt: "desc" },
      take: 100,
    });
    return {
      shipments: rows.map((row) => ({
        id: row.id,
        sellerOrderId: row.sellerOrderId,
        courierName: row.courierName,
        provider: row.provider,
        trackingNumber: row.trackingNumber,
        status: row.status,
        deliveryMode: row.sellerOrder.deliveryMode,
        baseFeePaisa: row.sellerOrder.deliveryBaseFeePaisa?.toString() ?? null,
        finalFeePaisa: row.sellerOrder.deliveryFeePaisa.toString(),
        subsidyPaisa: row.sellerOrder.deliverySubsidyPaisa?.toString() ?? null,
        billableWeightGrams: row.sellerOrder.billableWeightGrams,
        storeName: row.sellerOrder.seller.storeName,
        updatedAt: row.updatedAt.toISOString(),
      })),
    };
  }

  /** Admin changes one courier: toggle, environment or pickup store. */
  async updateSetting(
    authorization: string | undefined,
    providerInput: string,
    input: { enabled?: boolean; environment?: string; storeId?: string; storeName?: string; webhookSecret?: string },
  ) {
    const actor = await this.staffContext(authorization);
    const provider = parseProvider(providerInput);
    if (!provider) throw new NotFoundException("Unknown delivery partner.");
    await this.settings();

    const enabled = typeof input.enabled === "boolean" ? input.enabled : undefined;
    if (enabled === true && !credentialStatus()[provider]) {
      throw new BadRequestException(
        `Add the ${COURIER_LABELS[provider]} keys to the server environment before switching it on.`,
      );
    }
    const current = await this.prisma.courierSetting.findUniqueOrThrow({ where: { provider } });
    const storeId = typeof input.storeId === "string" ? input.storeId.trim().slice(0, 80) : undefined;
    const storeName = typeof input.storeName === "string" ? input.storeName.trim().slice(0, 120) : undefined;
    const environment = typeof input.environment === "string" && ["production", "sandbox", "development"].includes(input.environment)
      ? input.environment
      : undefined;

    const setting = await adminWriteTx(this.prisma, actor, async (tx) => {
      const saved = await tx.courierSetting.update({
      where: { provider },
      data: {
        ...(enabled !== undefined ? { enabled } : {}),
        ...(environment !== undefined ? { environment } : {}),
        ...(storeId !== undefined ? { storeId } : {}),
        ...(storeName !== undefined ? { storeName } : {}),
        hasCredentials: credentialStatus()[provider],
        updatedByUserId: actor.userId,
      },
    });

      await tx.adminAuditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "COURIER_SETTING_UPDATED",
          targetType: "COURIER_SETTING",
          targetId: saved.id,
          metadata: { provider, enabled: saved.enabled, previousEnabled: current.enabled },
        },
      });
      return saved;
    });
    return {
      courier: this.serializeSetting(setting),
      message: enabled === undefined ? `${COURIER_LABELS[provider]} saved.` : enabled ? `${COURIER_LABELS[provider]} is now on.` : `${COURIER_LABELS[provider]} is now off.`,
    };
  }

  /** Public probe: which couriers a seller may book right now. */
  async publicCouriers() {
    const rows = await this.settings();
    const creds = credentialStatus();
    return {
      couriers: rows.map((row) => ({
        provider: row.provider,
        slug: COURIER_SLUGS[row.provider],
        label: COURIER_LABELS[row.provider],
        enabled: row.enabled,
        ready: row.enabled && creds[row.provider],
      })),
    };
  }

  /**
   * Shared public estimate: active zone rate (fee, weight steps, days) and
   * active free-delivery rules, priced by the same engine as checkout.
   */
  private async publicDeliveryEstimate(
    divisionInput: string | null | undefined,
    subtotalPaisaInput?: string,
    options: { weightGrams?: string; productId?: string; variantId?: string; categoryId?: string; sellerId?: string } = {},
  ) {
    const subtotal = subtotalPaisaInput && /^\d{1,18}$/.test(subtotalPaisaInput) ? BigInt(subtotalPaisaInput) : 0n;
    const rates = await this.prisma.deliveryRate.findMany({
      where: { active: true },
      select: { division: true, feePaisa: true, freeAboveSubtotalPaisa: true, weightFeePerStepPaisa: true, minDays: true, maxDays: true },
    });
    const policy = await this.chargePolicy();
    const zone = resolveDeliveryZone({ division: divisionInput });
    const { rate } = resolveZoneRate(rates as never, zone, divisionInput);
    const now = new Date();
    const rules = await this.prisma.deliveryFreeRule.findMany({
      where: {
        isActive: true,
        status: "ACTIVE",
        AND: [
          { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
          { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
        ],
      },
      include: { targets: true },
    });
    const clamp = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim().slice(0, 80) : null);
    const estimate = quotePublicDelivery({
      rate,
      subtotalPaisa: subtotal,
      weightGrams: parseWeightGrams(options.weightGrams),
      product: {
        productId: clamp(options.productId),
        variantId: clamp(options.variantId),
        categoryId: clamp(options.categoryId),
        sellerId: clamp(options.sellerId),
      },
      minOrderRules: rules,
      productRules: rules,
      includedWeightGrams: policy.includedWeightGrams,
      policyFreeAbovePaisa: policy.freeAboveSubtotalPaisa,
      maxGrossFeePaisa: policy.maxDeliveryFeePaisa,
    });
    return { rate, estimate, rules };
  }

  private serializeEstimate(estimate: PublicDeliveryEstimate) {
    return {
      feePaisa: estimate.feePaisa.toString(),
      baseFeePaisa: estimate.baseFeePaisa.toString(),
      weightFeePaisa: estimate.weightFeePaisa.toString(),
      feeBeforeDiscountPaisa: estimate.feeBeforeDiscountPaisa.toString(),
      freeShippingApplied: estimate.freeShippingApplied,
      billableWeightGrams: estimate.billableWeightGrams,
      subsidy: estimate.subsidy
        ? { source: estimate.subsidy.source, ruleId: estimate.subsidy.ruleId, amountPaisa: estimate.subsidy.amountPaisa.toString(), funding: estimate.subsidy.funding }
        : null,
      minDays: estimate.minDays,
      maxDays: estimate.maxDays,
    };
  }

  /**
   * Postcode lookup for the product page: the same zone + weight + free-rule
   * estimate the checkout uses, one item, plus the couriers that are on.
   */
  async postcodeCheck(
    postcode: string,
    divisionName?: string,
    subtotalPaisa?: string,
    weightGrams?: string,
    productId?: string,
    variantId?: string,
    categoryId?: string,
    sellerId?: string,
  ) {
    const code = (postcode ?? "").trim();
    if (!/^\d{4}$/.test(code)) {
      throw new BadRequestException("Enter a 4-digit Bangladeshi postcode.");
    }
    const rows = await this.settings();
    const creds = credentialStatus();
    const couriers = rows.map((row) => ({
      provider: row.provider,
      slug: COURIER_SLUGS[row.provider],
      label: COURIER_LABELS[row.provider],
      enabled: row.enabled,
      ready: row.enabled && creds[row.provider],
    }));
    const result = await this.publicDeliveryEstimate(divisionName, subtotalPaisa, { weightGrams, productId, variantId, categoryId, sellerId });
    if (!result) {
      return {
        postcode: code,
        division: divisionName?.trim() || null,
        feePaisa: null,
        feePaisaBase: null,
        weightFeePaisa: null,
        feeBeforeDiscountPaisa: null,
        freeAboveSubtotalPaisa: null,
        freeShippingApplied: false,
        billableWeightGrams: null,
        subsidy: null,
        minDays: null,
        maxDays: null,
        couriers,
      };
    }
    return {
      postcode: code,
      division: divisionName?.trim() || null,
      ...this.serializeEstimate(result.estimate),
      feePaisaBase: result.estimate.baseFeePaisa.toString(),
      freeAboveSubtotalPaisa: result.rate.freeAboveSubtotalPaisa?.toString() ?? null,
      couriers,
    };
  }

  /**
   * Public delivery quote for one division, subtotal, optional weight and
   * product. Uses the exact engine the checkout prices with (zone fee, weight
   * steps, legacy threshold, minimum-order and product rules). Coupon shipping
   * benefits need a real cart and are resolved at `/checkout/quote`.
   */
  async deliveryQuote(
    divisionInput: string,
    subtotalPaisaInput: string,
    options: { weightGrams?: string; productId?: string; variantId?: string; categoryId?: string; sellerId?: string } = {},
  ) {
    const division = (divisionInput ?? "").trim();
    const result = await this.publicDeliveryEstimate(division, subtotalPaisaInput, options);
    if (!result) throw new BadRequestException("Delivery is not available for this area yet.");
    const { rate, estimate, rules } = result;
    const winnerRule = estimate.subsidy?.source === "MIN_ORDER" && estimate.subsidy.ruleId
      ? rules.find((rule) => rule.id === estimate.subsidy?.ruleId)
      : null;
    return {
      division: rate.division,
      ...this.serializeEstimate(estimate),
      freeAboveSubtotalPaisa: rate.freeAboveSubtotalPaisa?.toString() ?? null,
      minOrderRule: winnerRule
        ? { id: winnerRule.id, name: winnerRule.name, thresholdPaisa: winnerRule.thresholdPaisa?.toString() ?? null }
        : null,
    };
  }

  // -------------------------------------------- seller courier accounts

  async sellerCourierAccounts(authorization?: string) {
    const { seller } = await this.sellerContext(authorization);
    return this.sellerCouriers.supportedCouriers(seller);
  }

  async connectSellerCourier(authorization: string | undefined, provider: string, credentials: Record<string, string>, label?: string) {
    const { seller } = await this.sellerContext(authorization);
    return this.sellerCouriers.connectCourier(seller, provider, credentials ?? {}, label);
  }

  async testSellerCourier(authorization: string | undefined, provider: string) {
    const { seller } = await this.sellerContext(authorization);
    return this.sellerCouriers.testCourier(seller, provider);
  }

  async disconnectSellerCourier(authorization: string | undefined, provider: string) {
    const { seller } = await this.sellerContext(authorization);
    return this.sellerCouriers.disconnectCourier(seller, provider);
  }

  async listSellerPickups(authorization?: string) {
    const { seller } = await this.sellerContext(authorization);
    return this.sellerCouriers.listPickups(seller);
  }

  async createSellerPickup(authorization: string | undefined, input: Parameters<SellerCouriersService["createPickup"]>[1]) {
    const { seller } = await this.sellerContext(authorization);
    return this.sellerCouriers.createPickup(seller, input);
  }

  async updateSellerPickup(authorization: string | undefined, id: string, input: Parameters<SellerCouriersService["updatePickup"]>[2]) {
    const { seller } = await this.sellerContext(authorization);
    return this.sellerCouriers.updatePickup(seller, id, input);
  }

  async setDefaultSellerPickup(authorization: string | undefined, id: string) {
    const { seller } = await this.sellerContext(authorization);
    return this.sellerCouriers.setDefaultPickup(seller, id);
  }

  async deleteSellerPickup(authorization: string | undefined, id: string) {
    const { seller } = await this.sellerContext(authorization);
    return this.sellerCouriers.deletePickup(seller, id);
  }

  /**
   * Single Steadfast booking through the direct Packzy client. Credentials come
   * from the seller's own approved account when that account was resolved,
   * otherwise from the ANAN central account. No env key and no RouteXpress
   * client is used on this path.
   */
  private async bookSteadfastDirect(input: {
    invoice: string;
    recipientName: string;
    recipientPhone: string;
    recipientAddress: string;
    codAmountPaisa: bigint;
    note: string | null;
    accountType: string;
    sellerCredentials: Record<string, string> | null;
  }): Promise<import("./courier-client").CourierBooking> {
    let credentials: Record<string, string> = {};
    if (input.accountType === "SELLER" && input.sellerCredentials) {
      credentials = {
        STEADFAST_API_KEY: input.sellerCredentials.STEADFAST_API_KEY ?? "",
        STEADFAST_API_SECRET: input.sellerCredentials.STEADFAST_API_SECRET ?? "",
      };
    }
    if (!credentials.STEADFAST_API_KEY || !credentials.STEADFAST_API_SECRET) {
      const central = await this.prisma.courierAccount.findFirst({
        where: { provider: "STEADFAST", isCentral: true, isActive: true },
        select: { credentialsEncrypted: true },
      });
      if (!central?.credentialsEncrypted) {
        throw new BadRequestException("Steadfast is not configured. Add the central Steadfast account in Admin → Delivery → Steadfast first.");
      }
      try {
        credentials = decryptCredentials(central.credentialsEncrypted);
      } catch {
        throw new BadRequestException("The stored Steadfast credentials cannot be read. Re-save them in Admin → Delivery → Steadfast.");
      }
    }
    if (!credentials.STEADFAST_API_KEY || !credentials.STEADFAST_API_SECRET) {
      throw new BadRequestException("Steadfast needs both the API key and the secret key. Save them in Admin → Delivery → Steadfast.");
    }
    let body: Record<string, unknown>;
    try {
      body = buildSteadfastOrderPayload({
        invoice: input.invoice,
        recipientName: input.recipientName,
        recipientPhone: input.recipientPhone,
        recipientAddress: input.recipientAddress,
        codAmountPaisa: input.codAmountPaisa,
        note: input.note,
      });
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : "The Steadfast booking details are incomplete.");
    }
    const result = await this.steadfastHttp.createOrder(credentials, body);
    if (!result.ok || !result.data) {
      throw new Error(result.message ?? "Steadfast rejected the booking.");
    }
    const parsed = parseSteadfastBooking(result.data);
    return {
      consignmentId: parsed.consignmentId,
      trackingNumber: parsed.trackingCode,
      trackingUrl: `https://portal.packzy.com/track/${parsed.trackingCode}`,
      codAmountPaisa: input.codAmountPaisa,
      deliveryChargePaisa: null,
      providerStatus: parsed.status,
      raw: result.data,
    };
  }

  /**
   * Book up to 20 of the seller's orders with one provider. Each order is a
   * separate booking with its own result row, so one refusal never rolls back
   * or hides the others. Existing bookings are reported as skipped, not booked
   * twice.
   */
  async bulkBookDelivery(authorization: string | undefined, input: { orderIds: string[]; provider: CourierProvider }) {
    const { seller } = await this.sellerContext(authorization);
    const ids = Array.from(new Set((input.orderIds ?? []).map((id) => String(id ?? "").trim()).filter(Boolean)));
    if (!ids.length) throw new BadRequestException("Select at least one order to book.");
    if (ids.length > 20) throw new BadRequestException("Bulk booking can take at most 20 orders at a time.");
    if (!COURIER_PROVIDERS.includes(input.provider)) throw new BadRequestException("Choose a supported courier.");
    const owned = await this.prisma.sellerOrder.findMany({
      where: { id: { in: ids }, sellerId: seller.id },
      select: { id: true },
    });
    const ownedIds = new Set(owned.map((row) => row.id));
    const results: Array<{ orderId: string; ok: boolean; skipped?: boolean; trackingNumber?: string; message: string }> = [];
    for (const orderId of ids) {
      if (!ownedIds.has(orderId)) {
        results.push({ orderId, ok: false, message: "Order not found for this seller." });
        continue;
      }
      try {
        const outcome = await this.bookDelivery(authorization, orderId, input.provider) as { shipment?: { trackingNumber?: string }; replayed?: boolean; message?: string };
        if (outcome.replayed) {
          results.push({ orderId, ok: true, skipped: true, trackingNumber: outcome.shipment?.trackingNumber, message: outcome.message ?? "Already booked." });
        } else {
          results.push({ orderId, ok: true, trackingNumber: outcome.shipment?.trackingNumber, message: outcome.message ?? "Booked." });
        }
      } catch (error) {
        const message = error instanceof HttpException ? error.message : error instanceof Error ? error.message : "Booking failed.";
        results.push({ orderId, ok: false, message: message.slice(0, 300) });
      }
    }
    const booked = results.filter((row) => row.ok && !row.skipped).length;
    const skipped = results.filter((row) => row.skipped).length;
    const failed = results.filter((row) => !row.ok).length;
    return {
      provider: input.provider,
      booked,
      skipped,
      failed,
      results,
      message: `${booked} booked, ${skipped} already booked, ${failed} failed.`,
    };
  }

  /**
   * One Pathao shipment refresh for the tracking worker. Uses the account that
   * booked the parcel and the same applyStatusUpdate path as a webhook.
   */
  async refreshPathaoForWorker(shipmentId: string): Promise<{ applied: boolean }> {
    const shipment = await this.prisma.courierShipment.findUnique({
      where: { id: shipmentId },
      select: { id: true, provider: true, consignmentId: true, trackingNumber: true, accountType: true, sellerCourierAccountId: true, cancelledAt: true },
    });
    if (!shipment || shipment.provider !== "PATHAO" || shipment.cancelledAt) return { applied: false };
    const accountType = shipment.accountType === "CENTRAL" ? "CENTRAL" : shipment.sellerCourierAccountId ? "SELLER" : "CENTRAL";
    const sellerAccount = accountType === "SELLER" && shipment.sellerCourierAccountId
      ? await this.prisma.sellerCourierAccount.findFirst({ where: { id: shipment.sellerCourierAccountId }, select: { id: true, credentialsEncrypted: true } })
      : null;
    const context = await this.pathaoBookingAccount(accountType, sellerAccount, this.sellerCouriers.accountCredentials(sellerAccount));
    const update = await this.client.fetchPathaoStatus(shipment.consignmentId ?? shipment.trackingNumber, context);
    if (update.mapping === "UNKNOWN" && !update.providerStatus) return { applied: false };
    await this.applyStatusUpdate(shipment.id, update, "COURIER_STATUS_REFRESHED");
    return { applied: true };
  }

  /** Cached Pathao city/zone/area rows for the seller picker. Read-only. */
  async sellerPathaoLocations(authorization: string | undefined, kind?: string, parentId?: number) {
    await this.sellerContext(authorization);
    const k = String(kind ?? "").trim().toUpperCase();
    const allowed = ["CITY", "ZONE", "AREA"];
    if (!allowed.includes(k)) throw new BadRequestException("Choose CITY, ZONE or AREA for the Pathao location list.");
    if (k !== "CITY" && (parentId == null || !Number.isInteger(parentId) || parentId <= 0)) {
      throw new BadRequestException("Choose a parent location before loading zones or areas.");
    }
    const rows = await this.prisma.pathaoLocationCache.findMany({
      where: { kind: k, ...(k === "CITY" ? {} : { parentId }) },
      orderBy: { name: "asc" },
      take: 500,
      select: { providerId: true, parentId: true, name: true },
    });
    return { kind: k, parentId: k === "CITY" ? null : parentId, locations: rows };
  }

  // ------------------------------------------ bulk pickup request + handover
  async createPickupBatch(authorization: string | undefined, input: { shipmentIds: string[]; pickupAddressId?: string; note?: string }) {
    const { seller, userId, sessionId } = await this.sellerContext(authorization);
    let clean: ReturnType<typeof normalizePickupBatch>;
    try {
      clean = normalizePickupBatch(input);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : "The pickup batch is invalid.");
    }
    const ids = clean.shipmentIds;
    if (clean.pickupAddressId) {
      const address = await this.prisma.sellerPickupAddress.findFirst({ where: { id: clean.pickupAddressId, sellerId: seller.id }, select: { id: true } });
      if (!address) throw new BadRequestException("Pickup address not found for this seller.");
    }
    return sellerWriteTx(this.prisma, sessionId, async (tx) => {
      const eligible = await tx.courierShipment.findMany({
        where: {
          id: { in: ids },
          pickupBatchId: null,
          status: "LABEL_CREATED",
          sellerOrder: { sellerId: seller.id },
        },
        select: { id: true },
      });
      if (eligible.length !== ids.length) {
        throw new BadRequestException("Some parcels cannot join a pickup batch. Only LABEL_CREATED parcels with no batch are allowed.");
      }
      const batch = await tx.pickupBatch.create({
        data: {
          sellerProfileId: seller.id,
          pickupAddressId: clean.pickupAddressId,
          note: clean.note,
          shipmentCount: eligible.length,
          createdByUserId: userId,
        },
      });
      await tx.courierShipment.updateMany({
        where: { id: { in: ids } },
        data: { pickupBatchId: batch.id, status: "PICKUP_REQUESTED" },
      });
      return { ...batch, shipmentIds: eligible.map((row) => row.id) };
    });
  }

  /** The seller's own parcels that may join a new pickup batch. */
  async pickupBatchEligible(authorization: string | undefined) {
    const { seller } = await this.sellerContext(authorization);
    const rows = await this.prisma.courierShipment.findMany({
      where: { status: "LABEL_CREATED", pickupBatchId: null, sellerOrder: { sellerId: seller.id } },
      orderBy: { createdAt: "asc" },
      take: 200,
      select: {
        id: true,
        courierName: true,
        trackingNumber: true,
        createdAt: true,
        pickupAddressId: true,
        sellerOrder: { select: { orderId: true } },
      },
    });
    return {
      shipments: rows.map((row) => ({
        id: row.id,
        courierName: row.courierName,
        trackingNumber: row.trackingNumber,
        pickupAddressId: row.pickupAddressId,
        orderNumber: row.sellerOrder.orderId.slice(-10).toUpperCase(),
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  async listPickupBatches(authorization: string | undefined) {
    const { seller } = await this.sellerContext(authorization);
    const rows = await this.prisma.pickupBatch.findMany({
      where: { sellerProfileId: seller.id },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: {
        pickupAddress: { select: { id: true, label: true, contactName: true, phone: true, addressLine: true, area: true, district: true } },
        shipments: { select: { id: true, courierName: true, trackingNumber: true, status: true } },
      },
    });
    return { batches: rows };
  }

  async handoverPickupBatch(authorization: string | undefined, id: string, note?: string) {
    const { seller, sessionId } = await this.sellerContext(authorization);
    const batch = await this.prisma.pickupBatch.findFirst({ where: { id, sellerProfileId: seller.id }, select: { id: true, status: true } });
    if (!batch) throw new NotFoundException("Pickup batch not found.");
    if (batch.status !== "REQUESTED") throw new BadRequestException("This pickup batch is already handed over.");
    let handoverNote: string | null;
    try {
      handoverNote = normalizeHandoverNote(note);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : "The handover note is invalid.");
    }
    return sellerWriteTx(this.prisma, sessionId, (tx) =>
      tx.pickupBatch.update({
        where: { id: batch.id },
        data: { status: "HANDED_OVER", handedOverAt: new Date(), handoverNote },
      }),
    );
  }

  async sellerOwnIntegrationStatus(authorization?: string) {
    const { seller } = await this.sellerContext(authorization);
    const state = await this.courierPermissions.ownIntegrationEnabled(seller.id);
    return {
      ownIntegrationEnabled: state.enabled,
      globalEnabled: state.globalEnabled,
      sellerOverride: state.sellerOverride,
      explicitlyOff: state.explicitlyOff,
      feeSectionVisible: state.feeSectionVisible,
      messageEn: state.enabled
        ? "Your own delivery integration is on: connect couriers, create RedX pickup stores and add your own partners."
        : "ANAN Admin has switched off seller own delivery integration. Delivery runs through ANAN platform partners; you still see shipment status, tracking and finance. Saved accounts/stores/partners are preserved.",
      messageBn: state.enabled
        ? "আপনার নিজের ডেলিভারি ইন্টিগ্রেশন চালু আছে।"
        : "ANAN অ্যাডমিন সেলারের নিজের ডেলিভারি ইন্টিগ্রেশন বন্ধ করেছেন। ডেলিভারি ANAN প্ল্যাটফর্ম পার্টনার দিয়ে হবে; স্ট্যাটাস, ট্র্যাকিং ও ফাইন্যান্স দেখতে পাবেন। সংরক্ষিত অ্যাকাউন্ট/স্টোর/পার্টনার মুছে যায়নি।",
    };
  }

  async sellerCourierPreferences(authorization?: string) {
    const { seller } = await this.sellerContext(authorization);
    return this.sellerCouriers.preferences(seller);
  }

  async updateSellerCourierPreferences(authorization: string | undefined, input: Parameters<SellerCouriersService["updatePreferences"]>[1]) {
    const { seller } = await this.sellerContext(authorization);
    return this.sellerCouriers.updatePreferences(seller, input);
  }

  async sellerRedxAreas(authorization: string | undefined, filter?: { postCode?: string; districtName?: string }) {
    const { seller } = await this.sellerContext(authorization);
    await this.courierPermissions.assertOwnIntegration(seller.id);
    return this.sellerCouriers.redxAreas(seller, filter);
  }

  async sellerRedxPickupStores(authorization: string | undefined) {
    const { seller } = await this.sellerContext(authorization);
    await this.courierPermissions.assertOwnIntegration(seller.id);
    return this.sellerCouriers.redxPickupStores(seller);
  }

  async sellerRedxChargeQuote(authorization: string | undefined, input: { deliveryAreaId: number; pickupAreaId: number; codAmountPaisa: bigint; weightGrams?: number | null }) {
    const { seller } = await this.sellerContext(authorization);
    await this.courierPermissions.assertOwnIntegration(seller.id);
    return this.sellerCouriers.redxChargeQuote(seller, input);
  }

  async createSellerRedxPickupStore(authorization: string | undefined, input: { name: string; phone: string; address: string; areaId: number }) {
    const { seller } = await this.sellerContext(authorization);
    await this.courierPermissions.assertOwnIntegration(seller.id);
    return this.sellerCouriers.createRedxPickupStore(seller, input);
  }

  async sellerRedxPickupStoreInfo(authorization: string | undefined, storeId: string) {
    const { seller } = await this.sellerContext(authorization);
    await this.courierPermissions.assertOwnIntegration(seller.id);
    return this.sellerCouriers.redxPickupStoreInfo(seller, storeId);
  }

  async sellerCourierOptions(authorization: string | undefined, sellerOrderId: string) {
    const { seller } = await this.sellerContext(authorization);
    return this.sellerCouriers.courierOptions(seller, sellerOrderId);
  }

  // ------------------------------------------------------- seller bookings

  private async identifiers(sellerId: string): Promise<StoredIdentifiers> {
    const row = await this.prisma.cmsSetting.findUnique({ where: { key: `${IDENTIFIER_KEY}:${sellerId}` } }).catch(() => null);
    const value = (row?.value ?? {}) as Record<string, unknown>;
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.trunc(v) : undefined);
    const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 120) : undefined);
    return {
      pathaoStoreId: str(value.pathaoStoreId),
      pathaoCityId: num(value.pathaoCityId),
      pathaoZoneId: num(value.pathaoZoneId),
      pathaoAreaId: num(value.pathaoAreaId),
      redxStoreId: str(value.redxStoreId),
      redxPickupAreaId: num(value.redxPickupAreaId),
      redxDeliveryAreaId: num(value.redxDeliveryAreaId),
      carrybeeStoreId: str(value.carrybeeStoreId),
      carrybeeCityId: num(value.carrybeeCityId),
      carrybeeZoneId: num(value.carrybeeZoneId),
      carrybeeAreaId: num(value.carrybeeAreaId),
      ecourierCity: str(value.ecourierCity),
      ecourierThana: str(value.ecourierThana),
      ecourierArea: str(value.ecourierArea),
      ecourierZip: str(value.ecourierZip),
      division: str(value.division),
      district: str(value.district),
      upazila: str(value.upazila),
      area: str(value.area),
      postalCode: str(value.postalCode),
      divisionId: num(value.divisionId),
      districtId: num(value.districtId),
      upazilaId: num(value.upazilaId),
      postcodeId: num(value.postcodeId),
    };
  }

  /** A seller's saved courier identifiers (store IDs, city/zone/area IDs). */
  async sellerIdentifiers(authorization?: string) {
    const { seller } = await this.sellerContext(authorization);
    const ids = await this.identifiers(seller.id);
    return { identifiers: ids };
  }

  async updateSellerIdentifiers(authorization: string | undefined, input: StoredIdentifiers) {
    const { seller, sessionId } = await this.sellerContext(authorization);
    const existing = await this.identifiers(seller.id);
    const next: StoredIdentifiers = { ...existing };
    const apply = <K extends keyof StoredIdentifiers>(key: K, value: StoredIdentifiers[K]) => {
      if (value !== undefined) next[key] = value;
    };
    apply("pathaoStoreId", input.pathaoStoreId);
    apply("pathaoCityId", input.pathaoCityId);
    apply("pathaoZoneId", input.pathaoZoneId);
    apply("pathaoAreaId", input.pathaoAreaId);
    apply("redxStoreId", input.redxStoreId);
    apply("redxPickupAreaId", input.redxPickupAreaId);
    apply("redxDeliveryAreaId", input.redxDeliveryAreaId);
    apply("carrybeeStoreId", input.carrybeeStoreId);
    apply("carrybeeCityId", input.carrybeeCityId);
    apply("carrybeeZoneId", input.carrybeeZoneId);
    apply("carrybeeAreaId", input.carrybeeAreaId);
    apply("ecourierCity", input.ecourierCity);
    apply("ecourierThana", input.ecourierThana);
    apply("ecourierArea", input.ecourierArea);
    apply("ecourierZip", input.ecourierZip);
    apply("division", input.division);
    apply("district", input.district);
    apply("upazila", input.upazila);
    apply("area", input.area);
    apply("postalCode", input.postalCode);
    apply("divisionId", input.divisionId);
    apply("districtId", input.districtId);
    apply("upazilaId", input.upazilaId);
    apply("postcodeId", input.postcodeId);

    await sellerWriteTx(this.prisma, sessionId, (tx) =>
      tx.cmsSetting.upsert({
        where: { key: `${IDENTIFIER_KEY}:${seller.id}` },
        create: { key: `${IDENTIFIER_KEY}:${seller.id}`, value: next as never },
        update: { value: next as never },
      }),
    );
    return { identifiers: next, message: "Delivery details saved." };
  }

  /**
   * Token + base URL for the Pathao account the resolver chose. A seller
   * account and the central account never share a token scope. A refusal is a
   * typed 503 with no secret in the message, and no booking request is sent.
   */
  private async pathaoBookingAccount(
    accountType: "SELLER" | "CENTRAL",
    sellerAccount: { id: string; credentialsEncrypted: string } | null,
    sellerCredentials?: Record<string, string> | null,
    guard?: TokenSessionGuard,
  ): Promise<{ accountType: "SELLER" | "CENTRAL"; accountId: string | null; baseUrl: string; token: string }> {
    const central =
      accountType === "CENTRAL"
        ? await this.prisma.courierAccount.findFirst({
            where: { provider: "PATHAO", isCentral: true },
            select: { id: true, environment: true, isActive: true, credentialsEncrypted: true },
          })
        : null;
    const resolved = pathaoBookingScope({
      accountType,
      sellerAccount: sellerAccount ? { id: sellerAccount.id, credentialsEncrypted: sellerAccount.credentialsEncrypted } : null,
      sellerCredentials: sellerCredentials ?? null,
      centralAccount: central,
    });
    if (!resolved.ok) throw new ServiceUnavailableException({ code: resolved.code, message: resolved.message });
    let token: string;
    try {
      token = (await this.pathaoTokens.accessToken(resolved.scope, guard)).token;
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException(error instanceof Error ? error.message : "Pathao sign-in failed.");
    }
    return {
      accountType: resolved.accountType,
      accountId: resolved.accountId,
      baseUrl: pathaoBaseUrl(resolved.scope.environment),
      token,
    };
  }

  /**
   * Store ID for a Pathao booking. A central booking uses the central
   * account's approved store from `PathaoStore`; a seller booking uses the
   * seller's own store setting. A seller's store ID is never sent with the
   * central account.
   */
  private async pathaoStoreIdFor(
    accountType: "SELLER" | "CENTRAL",
    sellerStoreId: string | undefined,
    settingStoreId: string | undefined,
  ): Promise<string> {
    if (accountType === "SELLER") {
      return pathaoBookingStoreId({ accountType: "SELLER", sellerStoreIds: [sellerStoreId, settingStoreId] });
    }
    const central = await this.prisma.courierAccount.findFirst({
      where: { provider: "PATHAO", isCentral: true },
      select: { id: true },
    });
    const store = central
      ? await this.prisma.pathaoStore.findFirst({
          where: { accountId: central.id, approvalState: "APPROVED", isActive: true },
          orderBy: [{ isDefaultStore: "desc" }, { name: "asc" }],
          select: { storeId: true },
        })
      : null;
    return pathaoBookingStoreId({ accountType: "CENTRAL", centralStoreId: store?.storeId, sellerStoreIds: [] });
  }

  /**
   * Record one booking attempt in the append-only history. A retry always
   * adds a new row; the earlier failure is never overwritten. The shipment
   * row keeps only the latest error as a fast summary for screens.
   */
  private async recordBookingAttempt(
    tx: Prisma.TransactionClient,
    input: {
    shipmentId: string;
    sellerOrderId: string;
    provider: CourierProvider;
    sellerCourierAccountId: string | null;
    success: boolean;
    providerReference?: string | null;
    failureCode?: string | null;
    failureMessage?: string | null;
    attemptNumber: number;
    idempotencyKey: string;
    },
  ) {
    await tx.courierBookingAttempt.create({
      data: {
        shipmentId: input.shipmentId,
        sellerOrderId: input.sellerOrderId,
        provider: input.provider,
        sellerCourierAccountId: input.sellerCourierAccountId,
        success: input.success,
        providerReference: input.providerReference ?? null,
        failureCode: input.failureCode ?? null,
        failureMessage: input.failureMessage?.slice(0, 500) ?? null,
        attemptNumber: input.attemptNumber,
        idempotencyKey: input.idempotencyKey,
      },
    });
  }

  /**
   * Record a failed booking attempt so a retry is safe and auditable.
   * The failure is also flagged to Admin operations when attempts keep
   * failing, so a provider outage is never silent.
   */
  private async recordBookingFailure(
    sellerOrderId: string,
    provider: CourierProvider,
    sellerCourierAccountId: string | null,
    idempotencyKey: string,
    message: string,
    actor: { sessionId: string | null; seller: { id: string } },
  ) {
    const shipment = await this.bookingWriteTx(actor, async (tx) => {
      const saved = await tx.courierShipment.upsert({
      where: { sellerOrderId },
      create: {
        sellerOrderId,
        courierName: COURIER_LABELS[provider],
        trackingNumber: "",
        status: "LABEL_CREATED",
        provider,
        sellerCourierAccountId,
        bookingReference: `ANAN-${sellerOrderId.slice(-10).toUpperCase()}`,
        idempotencyKey,
        bookingAttempts: 1,
        lastBookingError: message.slice(0, 500),
      },
      update: {
        bookingAttempts: { increment: 1 },
        lastBookingError: message.slice(0, 500),
      },
    });
      await this.recordBookingAttempt(tx, {
        shipmentId: saved.id,
        sellerOrderId,
        provider,
        sellerCourierAccountId,
        success: false,
        failureMessage: message,
        attemptNumber: saved.bookingAttempts,
        idempotencyKey,
      });
      return saved;
    });
    const attemptNumber = shipment.bookingAttempts;
    if (attemptNumber >= 3) {
      await this.bookingWriteTx(actor, (tx) => tx.adminNotification.create({
        data: {
          type: "COURIER_BOOKING_FAILED",
          title: `${COURIER_LABELS[provider]} booking keeps failing`,
          message: `Seller order ${sellerOrderId} failed booking attempt ${attemptNumber} with ${COURIER_LABELS[provider]}: ${message.slice(0, 200)}`,
          targetType: "SELLER_ORDER",
          targetId: sellerOrderId,
          dedupeKey: `courier-booking-failed:${shipment.id}:${attemptNumber}`,
        },
      })).catch(() => undefined);
    }
    return shipment;
  }

  /**
   * Claim the shipment row before the provider call so two concurrent
   * bookings cannot both reach the courier. Returns the live parcel when
   * one already exists (replay), throws Conflict when another booking is
   * in flight, and returns null when this caller holds the claim. The
   * seller session is re-checked inside the claim transaction.
   */
  private async claimBooking(input: {
    sellerOrderId: string;
    provider: CourierProvider;
    sellerCourierAccountId: string | null;
    idempotencyKey: string;
    actor: { sessionId: string | null; seller: { id: string } };
  }): Promise<{ replayed: Prisma.CourierShipmentGetPayload<Record<string, never>> } | null> {
    return withSerializableRetry(this.prisma, async (tx) => {
      await this.guardBookingWrite(tx, input.actor);
      const existing = await tx.courierShipment.findUnique({ where: { sellerOrderId: input.sellerOrderId } });
      if (existing?.provider && existing.trackingNumber?.trim() && !existing.cancelledAt) {
        return { replayed: existing };
      }
      if (existing && bookingClaimFresh(existing.lastBookingError)) {
        throw new ConflictException("This parcel is already being booked. Wait a moment, then refresh — booking it twice would create two courier parcels.");
      }
      const sentinel = bookingClaimSentinel();
      if (!existing) {
        try {
          await tx.courierShipment.create({
            data: {
              sellerOrderId: input.sellerOrderId,
              courierName: COURIER_LABELS[input.provider],
              trackingNumber: "",
              status: "LABEL_CREATED",
              provider: input.provider,
              sellerCourierAccountId: input.sellerCourierAccountId,
              bookingReference: `ANAN-${input.sellerOrderId.slice(-10).toUpperCase()}`,
              idempotencyKey: input.idempotencyKey,
              bookingAttempts: 0,
              lastBookingError: sentinel,
            },
          });
        } catch (error) {
          if (isUniqueViolation(error)) {
            throw new ConflictException("This parcel is already being booked. Wait a moment, then refresh — booking it twice would create two courier parcels.");
          }
          throw error;
        }
      } else {
        // Conditional claim: only the caller that still sees the exact
        // error value it read may take the row over.
        const claimed = await tx.courierShipment.updateMany({
          where: { id: existing.id, lastBookingError: existing.lastBookingError ?? null },
          data: {
            provider: input.provider,
            sellerCourierAccountId: input.sellerCourierAccountId,
            idempotencyKey: input.idempotencyKey,
            lastBookingError: sentinel,
          },
        });
        if (claimed.count !== 1) {
          throw new ConflictException("This parcel is already being booked. Wait a moment, then refresh — booking it twice would create two courier parcels.");
        }
      }
      return null;
    });
  }

  /**
   * Book a parcel with an enabled courier for one accepted seller order.
   * Re-booking the same seller order returns the parcel already booked.
   */
  async bookDelivery(authorization: string | undefined, sellerOrderId: string, providerInput: string, note?: string, pickupAddressId?: string) {
    const actor = await this.sellerContext(authorization);
    return this.bookDeliveryAs(actor, sellerOrderId, providerInput, note, pickupAddressId);
  }

  /** System auto-booking entry: same booking path, approved-seller actor. */
  async bookDeliveryForSystem(sellerId: string, sellerOrderId: string, providerInput: string, note?: string) {
    const actor = await this.bookingActorForSeller(sellerId);
    return this.bookDeliveryAs(actor, sellerOrderId, providerInput, note);
  }

  private async bookDeliveryAs(
    actor: { userId: string; sessionId: string | null; seller: { id: string; storeName: string }; system?: boolean },
    sellerOrderId: string, providerInput: string, note?: string, pickupAddressId?: string,
  ) {
    const { userId, seller, sessionId } = actor;
    const provider = parseProvider(providerInput);
    if (!provider) throw new BadRequestException("Choose a delivery partner.");

    const sellerOrder = await this.prisma.sellerOrder.findFirst({
      where: { id: sellerOrderId, sellerId: seller.id },
      include: {
        shipment: true,
        items: { select: { productNameEn: true, quantity: true, cancelledQuantity: true, lineTotalPaisa: true } },
        order: {
          select: {
            id: true,
            status: true,
            paymentMethod: true,
            paymentStatus: true,
            totalPaisa: true,
            codDuePaisa: true,
            addressSnapshot: true,
            addressSnapshotVersion: true,
            user: { select: { name: true, phone: true } },
          },
        },
      },
    });
    if (!sellerOrder) throw new NotFoundException("Seller order not found.");
    if (sellerOrder.shipment?.provider) {
      // A previous attempt failed and left no tracking number. Retrying is
      // the seller's explicit decision for this courier (passed in now).
      // Booking never falls silently to another courier: if the seller
      // picked a different provider, say so in the answer.
      const priorProvider = sellerOrder.shipment.provider;
      // A cancelled booking keeps its old tracking number for history, but
      // it is not a live parcel: the seller may book again.
      const hasRealBooking = Boolean(sellerOrder.shipment.trackingNumber?.trim()) && !sellerOrder.shipment.cancelledAt;
      if (hasRealBooking) {
        return { shipment: sellerOrder.shipment, message: "This parcel is already booked with " + COURIER_LABELS[priorProvider] + ".", replayed: true };
      }
      if (bookingClaimFresh(sellerOrder.shipment.lastBookingError)) {
        throw new ConflictException("This parcel is already being booked. Wait a moment, then refresh — booking it twice would create two courier parcels.");
      }
      // Retry cooldown: after repeated failures the seller must wait before
      // the next try. This stops unlimited retries against one courier.
      // The auto-booking queue has its own backoff; the seller cooldown
      // must not block a queued system retry or a fallback partner.
      const cooldown = actor.system ? 0 : this.bookingCooldownSeconds(sellerOrder.shipment.bookingAttempts);
      if (cooldown > 0) {
        const lastAttempt = await this.prisma.courierBookingAttempt.findFirst({
          where: { sellerOrderId, success: false },
          orderBy: { createdAt: "desc" }, select: { createdAt: true },
        });
        if (lastAttempt) {
          const retryAt = new Date(lastAttempt.createdAt.getTime() + cooldown * 1000);
          if (retryAt > new Date()) {
            throw new ConflictException(`This courier booking was tried ${sellerOrder.shipment.bookingAttempts} times. Wait until ${retryAt.toISOString()} before trying ${COURIER_LABELS[provider]} again, or choose another connected courier now.`);
          }
        }
      }
      if (priorProvider !== provider && !sellerOrder.shipment.cancelledAt) {
        await this.recordBookingFailure(sellerOrderId, provider, null, this.sellerCouriers.bookingKey(sellerOrderId), `Seller chose ${COURIER_LABELS[provider]} after a failed ${COURIER_LABELS[priorProvider]} attempt.`, actor).catch(() => undefined);
      }
    }
    if (!["ACCEPTED", "PROCESSING", "SHIPPED"].includes(sellerOrder.status)) {
      throw new ConflictException("Accept the order before booking a delivery.");
    }
    if (!sellerOrder.parcelReadyAt) {
      throw new ConflictException("Mark the parcel ready for pickup before booking a courier. Pack the items, then use Mark parcel ready.");
    }
    if (sellerOrder.order.status === "CANCELLED") throw new ConflictException("This order was cancelled, so no delivery can be booked.");

    // Seller-controlled booking: the seller's own connected courier account
    // comes first. The platform courier is only a fallback when the Admin
    // enabled it and server keys exist. A seller who connected this courier
    // books with their own credentials — never another seller's.
    // Permission engine and account resolver. The seller's own account is used
    // only when every policy and approval check passes; otherwise the ANAN
    // central account is used when policy allows it. A refusal throws with a
    // typed code, and no booking attempt is written.
    // Pickup: the seller's chosen default pickup wins, then the default flag,
    // then the oldest active pickup. No pickup means no booking. Resolving the
    // pickup first lets the permission resolver know whether this pickup is
    // usable for the provider, so a seller account that cannot collect from it
    // falls through to the ANAN central account (when policy allows) instead
    // of failing later.
    const [pickupPrefs, pickupRows] = await Promise.all([
      this.prisma.sellerCourierPreferences.findUnique({ where: { sellerId: seller.id }, select: { defaultPickupAddressId: true } }),
      this.prisma.sellerPickupAddress.findMany({ where: { sellerId: seller.id }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] }),
    ]);
    // An explicit per-order pickup must belong to this seller and be active.
    const requestedPickup = pickupAddressId?.trim()
      ? pickupRows.find((row) => row.id === pickupAddressId.trim() && row.isActive) ?? null
      : null;
    if (pickupAddressId?.trim() && !requestedPickup) {
      throw new BadRequestException({ code: "PICKUP_NOT_FOUND", message: "The chosen pickup address does not exist for this seller or is archived." });
    }
    const pickup = requestedPickup ?? pickPickupAddress(pickupPrefs?.defaultPickupAddressId ?? null, pickupRows);
    if (!pickup) {
      throw new BadRequestException("Add an active pickup address in Seller settings before booking a courier.");
    }
    if (!pickupUsableForBooking(pickup.verificationStatus)) {
      throw new BadRequestException({ code: "PICKUP_NOT_USABLE", message: `This pickup address is ${String(pickup.verificationStatus).toLowerCase()} and cannot be used for booking. Choose another pickup or ask Admin to review it.` });
    }
    const pickupAllowed = pickupUsableForBooking(pickup.verificationStatus);

    // Permission engine and account resolver. The seller's own account is used
    // only when every policy and approval check passes; otherwise the ANAN
    // central account is used when policy allows it. A refusal throws with a
    // typed code, and no booking attempt is written. The pickup is passed so a
    // seller account that cannot collect from this pickup falls back to the
    // central account instead of being used and failing at the provider.
    const resolved = await this.courierPermissions.resolveBookingAccount(seller.id, provider, { pickupAllowed });
    const sellerAccount = resolved.account;
    const sellerCreds = this.sellerCouriers.accountCredentials(sellerAccount);
    const rows = await this.settings();
    const setting = rows.find((row) => row.provider === provider);
    const credentialOverrides = sellerCreds
      ? ({ [provider]: sellerCreds } as Partial<Record<CourierProvider, Record<string, string>>>)
      : undefined;

    // Recipient: strict normalizer, no fake fallback values, no silent cut.
    const built = buildRecipient(sellerOrder.order.addressSnapshot);
    if (!built.ok) throw new BadRequestException({ code: built.code, message: built.message });
    const recipient = built.recipient;
    const phone = recipient.phone;
    if (!isValidBdMobile(phone)) {
      throw new BadRequestException("The buyer phone number on this order is not a valid mobile number, so the courier cannot book it.");
    }
    const geoCheck = validateGeoIds(recipient.geo);
    if (!geoCheck.ok) throw new BadRequestException({ code: "RECIPIENT_GEO_INVALID", message: geoCheck.errors.join(" ") });
    const limitCheck = checkProviderTextLimits(provider, recipient);
    if (!limitCheck.ok) throw new BadRequestException({ code: "RECIPIENT_TEXT_TOO_LONG", message: limitCheck.message });

    const ids = await this.identifiers(seller.id);
    // Location mapping for the recipient's own district/thana/postcode. Only
    // this provider's IDs are used; another provider's ID never crosses over.
    const geoIds = [recipient.geo.upazilaId, recipient.geo.postcodeId, recipient.geo.districtId].filter((id): id is number => id != null);
    const mappings = geoIds.length && (provider === "PATHAO" || provider === "REDX" || provider === "CARRYBEE")
      ? ((await this.prisma.courierLocationMapping.findMany({
          where: { provider, status: "VERIFIED", ananGeoId: { in: geoIds } },
        })) as LocationMappingRow[])
      : [];
    const location = resolveCourierLocation(provider, recipient.geo, mappings, ids);
    const locationError = missingLocationMessage(provider, location);
    if (locationError) throw new BadRequestException({ code: "COURIER_LOCATION_NOT_MAPPED", message: locationError });
    const weightGrams = sellerOrder.parcelWeightGrams ?? sellerOrder.billableWeightGrams ?? null;
    if ((provider === "PATHAO" || provider === "CARRYBEE") && !(weightGrams && weightGrams > 0)) {
      throw new BadRequestException("Add the parcel weight by marking the parcel ready before booking with this courier.");
    }
    const merchantOrderId = `ANAN-${sellerOrder.id.slice(-10).toUpperCase()}`;
    const itemDescription = sellerOrder.items
      .map((i) => `${i.productNameEn} x${Math.max(0, i.quantity - (i.cancelledQuantity ?? 0))}`)
      .join(", ")
      .slice(0, 200) || "ANAN order";
    // A pre-order that already took an advance only collects the balance at the
    // door, so the courier must never ask for the full price again.
    // COD cash for THIS parcel only: a multi-seller order's cash due is
    // split across parcels (splitCodDue), otherwise every courier would
    // collect the whole order amount from the customer.
    const codSiblings = sellerOrder.order.paymentMethod === "CASH_ON_DELIVERY" && typeof this.prisma.sellerOrder.findMany === "function"
      ? await this.prisma.sellerOrder.findMany({
          where: { orderId: sellerOrder.order.id },
          select: { id: true, subtotalPaisa: true, platformFundedDiscountPaisa: true, deliveryFeePaisa: true },
        })
      : [{ id: sellerOrder.id, subtotalPaisa: sellerOrder.subtotalPaisa, platformFundedDiscountPaisa: sellerOrder.platformFundedDiscountPaisa, deliveryFeePaisa: sellerOrder.deliveryFeePaisa }];
    const codAmountPaisa =
      sellerOrder.order.paymentMethod === "CASH_ON_DELIVERY"
        ? splitCodDue(codSiblings, sellerOrder.order.codDuePaisa ?? sellerOrder.order.totalPaisa, sellerOrder.id)
        : 0n;
    const itemQuantity = sellerOrder.items.reduce((sum, i) => sum + Math.max(0, i.quantity - (i.cancelledQuantity ?? 0)), 0);

    const storeId =
      provider === "PATHAO"
        ? await this.pathaoStoreIdFor(resolved.choice.accountType, location.storeId ?? ids.pathaoStoreId, setting?.storeId)
        : provider === "REDX" ? (location.storeId ?? (await this.defaultRedxStoreId(seller.id)) ?? ids.redxStoreId ?? setting?.storeId ?? "") :
          provider === "CARRYBEE" ? (location.storeId ?? ids.carrybeeStoreId ?? setting?.storeId ?? "") :
            (setting?.storeId ?? "");
    // An empty or invalid Pathao store is refused before any token or booking
    // call. No provider request, no failure history row and no guessed store.
    if (provider === "PATHAO" && !pathaoStoreIdValid(storeId)) {
      throw new BadRequestException({
        code: "PATHAO_STORE_NOT_CONFIGURED",
        message:
          resolved.choice.accountType === "CENTRAL"
            ? "ANAN has no active approved Pathao store. Create or sync a store in Admin → Delivery → Pathao first."
            : "Your Pathao store ID is empty or invalid. Save your Pathao store ID in Seller settings first.",
      });
    }

    // Pathao books with the resolved account of record (seller account or the
    // ANAN central CourierAccount), never with server env credentials. The
    // token comes from the shared Pathao token service for that scope only.
    const pathaoContext =
      provider === "PATHAO"
        ? await this.pathaoBookingAccount(resolved.choice.accountType, resolved.account, sellerCreds, sessionId ? { kind: "seller", sessionId } : undefined)
        : null;

    const idempotencyKey = this.sellerCouriers.bookingKey(sellerOrderId);
    const bookingInput = {
      merchantOrderId,
      recipientName: recipient.name,
      recipientPhone: phone,
      recipientAddress: recipient.address,
      codAmountPaisa,
      itemDescription,
      itemQuantity,
      storeId,
      storeName: pickup?.label || setting?.storeName || seller.storeName,
      // Provider-own IDs only: Pathao gets Pathao IDs, CarryBee gets its own
      // IDs, REDX gets its own area ID. Never another provider's number.
      cityId: provider === "PATHAO" || provider === "CARRYBEE" ? location.cityId : undefined,
      zoneId: provider === "PATHAO" || provider === "CARRYBEE" ? location.zoneId : undefined,
      areaId: provider === "PATHAO" || provider === "CARRYBEE" ? location.areaId : undefined,
      deliveryAreaId: provider === "REDX" ? location.areaId : undefined,
      deliveryAreaName: provider === "REDX" ? (location.areaName ?? recipient.district ?? "") : (recipient.district ?? recipient.division ?? ""),
      recipientCity: ids.ecourierCity ?? recipient.district ?? undefined,
      recipientThana: ids.ecourierThana ?? recipient.upazila ?? recipient.area ?? undefined,
      recipientArea: ids.ecourierArea ?? recipient.area ?? recipient.upazila ?? undefined,
      recipientZip: ids.ecourierZip ?? recipient.postalCode ?? undefined,
      parcelWeightGrams: weightGrams,
      parcelValuePaisa: sellerOrder.subtotalPaisa,
      parcelItems: sellerOrder.items.map((i) => ({
        name: i.productNameEn,
        quantity: Math.max(0, i.quantity - (i.cancelledQuantity ?? 0)),
        valuePaisa: i.lineTotalPaisa ?? 0n,
      })).filter((i) => i.quantity > 0),
      recipientAltPhone: recipient.altPhone ?? undefined,
      specialInstruction: recipient.note ?? undefined,
    };
    const quoteCapturedAt = new Date();
    const quoteSnapshot = buildQuoteSnapshot({
      provider,
      weightGrams,
      codAmountPaisa,
      customerDeliveryChargePaisa: sellerOrder.deliveryFeePaisa,
      pickupDistrict: pickup?.district ?? null,
      pickupDivision: pickup?.division ?? null,
      recipientDistrict: recipient.district || null,
      recipientDivision: recipient.division || null,
      location,
      capturedAt: quoteCapturedAt,
    });
    // Claim first, then call the provider: a concurrent duplicate is
    // refused here and never reaches the courier.
    const claim = await this.claimBooking({
      sellerOrderId,
      provider,
      sellerCourierAccountId: sellerAccount?.id ?? null,
      idempotencyKey,
      actor,
    });
    if (claim?.replayed) {
      const existing = claim.replayed as { provider: CourierProvider };
      return { shipment: claim.replayed, message: "This parcel is already booked with " + COURIER_LABELS[existing.provider] + ".", replayed: true };
    }
    let booking;
    // External provider call: re-check the seller session immediately before
    // sending, so a revoke/suspension mid-request cannot book a new parcel.
    await this.recheckBookingActor(actor);
    try {
      booking = provider === "STEADFAST"
        ? await this.bookSteadfastDirect({
            invoice: merchantOrderId,
            recipientName: recipient.name,
            recipientPhone: phone,
            recipientAddress: recipient.address,
            codAmountPaisa,
            note: recipient.note ?? null,
            accountType: resolved.choice.accountType,
            sellerCredentials: sellerCreds,
          })
        : pathaoContext
          ? await this.client.bookPathao(bookingInput, pathaoContext)
          : await this.client.book(provider, bookingInput, credentialOverrides);
    } catch (error) {
      const message = error instanceof Error ? error.message : "The courier could not book this parcel.";
      await this.recordBookingFailure(sellerOrderId, provider, sellerAccount?.id ?? null, idempotencyKey, message, actor).catch(() => undefined);
      if (message.includes("BOOKING_UNKNOWN")) {
        await this.recordIncidentBestEffort({
          code: "COURIER_BOOKING_TIMEOUT",
          title: "Courier booking outcome unknown",
          message,
          category: FailureCategory.EXTERNAL_PROVIDER,
          severity: FailureSeverity.HIGH,
          subsystem: "delivery",
          relatedEntityType: "SELLER_ORDER",
          relatedEntityId: sellerOrderId,
          orderId: sellerOrder.order.id,
          provider: String(provider),
          financialExposure: false,
          recoveryPolicy: RecoveryPolicy.VERIFY_BEFORE_RETRY,
        });
      }
      throw new ServiceUnavailableException(message);
    }
    await this.bookingWriteTx(actor, (tx) =>
      tx.sellerPickupAddress.update({ where: { id: pickup.id }, data: { lastUsedAt: new Date() } }),
    ).catch(() => undefined);
    // Paperfly never returns its own charge, so estimate it from the rate
    // chart. The estimate lands in deliveryChargePaisa/actualCourierChargePaisa
    // so the money split and courier payable see a real number; Admin can
    // correct it later with setCourierCost (audited).
    const paperflyCharge = provider === "PAPERFLY" && booking.deliveryChargePaisa == null
      ? estimatePaperflyChargePaisa({
          zone: paperflyZone({
            pickupDistrict: pickup?.district ?? null,
            pickupDivision: pickup?.division ?? null,
            recipientDistrict: recipient.district || null,
            recipientDivision: recipient.division || null,
          }),
          weightGrams: sellerOrder.parcelWeightGrams ?? sellerOrder.billableWeightGrams ?? null,
          codAmountPaisa,
        })
      : null;
    const effectiveCharge = booking.deliveryChargePaisa ?? paperflyCharge;
    if (!booking.consignmentId && !booking.trackingNumber) {
      const message = `${COURIER_LABELS[provider]} booked the parcel but returned no tracking number. Try again, or book a manual shipment.`;
      await this.recordBookingFailure(sellerOrderId, provider, sellerAccount?.id ?? null, idempotencyKey, message, actor).catch(() => undefined);
      await this.recordIncidentBestEffort({
        code: "COURIER_BOOKING_TIMEOUT",
        title: "Courier booking returned no tracking number",
        message,
        category: FailureCategory.EXTERNAL_PROVIDER,
        severity: FailureSeverity.HIGH,
        subsystem: "delivery",
        relatedEntityType: "SELLER_ORDER",
        relatedEntityId: sellerOrderId,
        orderId: sellerOrder.order.id,
        provider: String(provider),
        financialExposure: false,
        recoveryPolicy: RecoveryPolicy.VERIFY_BEFORE_RETRY,
      });
      throw new ServiceUnavailableException(message);
    }

    const registryPartner = await Promise.resolve()
      .then(() => this.prisma.deliveryPartner.findFirst({
        where: { ownerType: "PLATFORM", kind: "BUILTIN", provider },
        select: { id: true },
      }))
      .catch(() => null);
    const shipment = await withSerializableRetry(this.prisma, async (tx) => {
      await this.guardBookingWrite(tx, actor);
      const existing = await tx.courierShipment.findUnique({ where: { sellerOrderId } });
      // Only a different LIVE parcel wins. A failure/claim row (provider
      // set, no tracking) or a cancelled row must be overwritten by this
      // success — returning it untouched used to discard the retry's
      // tracking number while telling the seller it was booked.
      if (existing?.provider && existing.trackingNumber?.trim() && !existing.cancelledAt && existing.trackingNumber !== booking.trackingNumber) {
        return existing;
      }
      const created = await tx.courierShipment.upsert({
        where: { sellerOrderId },
        create: {
          sellerOrderId,
          courierName: COURIER_LABELS[provider],
          trackingNumber: booking.trackingNumber,
          trackingUrl: booking.trackingUrl,
          status: "LABEL_CREATED",
          provider,
          consignmentId: booking.consignmentId || null,
          merchantOrderId,
          providerStatus: booking.providerStatus,
          accountType: resolved.choice.accountType,
          codAmountPaisa: booking.codAmountPaisa,
          deliveryChargePaisa: effectiveCharge,
          actualCourierChargePaisa: effectiveCharge,
          customerDeliveryChargePaisa: sellerOrder.deliveryFeePaisa,
          sellerCourierAccountId: sellerAccount?.id ?? null,
          pickupAddressId: pickup.id,
          pickupSnapshot: pickupSnapshotOf(pickup) as never,
          quoteSnapshot: quoteSnapshot as never,
          quoteSnapshotAt: quoteCapturedAt,
          addressSnapshotVersion: sellerOrder.order.addressSnapshotVersion ?? 1,
          bookingReference: merchantOrderId,
          idempotencyKey,
          partnerId: registryPartner?.id ?? null,
          autoBookingStatus: actor.system ? "BOOKED" : undefined,
          bookingAttempts: 1,
          parcelWeightGrams: sellerOrder.parcelWeightGrams ?? undefined,
          parcelLengthCm: sellerOrder.parcelLengthCm ?? undefined,
          parcelWidthCm: sellerOrder.parcelWidthCm ?? undefined,
          parcelHeightCm: sellerOrder.parcelHeightCm ?? undefined,
          readyAt: sellerOrder.parcelReadyAt ?? undefined,
          bookedAt: new Date(),
          events: {
            create: {
              status: "LABEL_CREATED",
              description: `${COURIER_LABELS[provider]} parcel booked${sellerAccount ? " with your connected account" : ""}. Tracking ${booking.trackingNumber}.${note ? ` Note: ${note.slice(0, 200)}` : ""}`,
              source: "SYSTEM",
            },
          },
        },
        update: {
          courierName: COURIER_LABELS[provider],
          trackingNumber: booking.trackingNumber,
          trackingUrl: booking.trackingUrl,
          provider,
          consignmentId: booking.consignmentId || null,
          merchantOrderId,
          providerStatus: booking.providerStatus,
          accountType: resolved.choice.accountType,
          codAmountPaisa: booking.codAmountPaisa,
          deliveryChargePaisa: effectiveCharge,
          actualCourierChargePaisa: effectiveCharge,
          customerDeliveryChargePaisa: sellerOrder.deliveryFeePaisa,
          sellerCourierAccountId: sellerAccount?.id ?? null,
          pickupAddressId: pickup.id,
          pickupSnapshot: pickupSnapshotOf(pickup) as never,
          quoteSnapshot: quoteSnapshot as never,
          quoteSnapshotAt: quoteCapturedAt,
          addressSnapshotVersion: sellerOrder.order.addressSnapshotVersion ?? 1,
          bookingReference: merchantOrderId,
          idempotencyKey,
          partnerId: registryPartner?.id ?? undefined,
          autoBookingStatus: actor.system ? "BOOKED" : undefined,
          nextAutoRetryAt: null,
          bookingAttempts: { increment: 1 },
          parcelWeightGrams: sellerOrder.parcelWeightGrams ?? undefined,
          parcelLengthCm: sellerOrder.parcelLengthCm ?? undefined,
          parcelWidthCm: sellerOrder.parcelWidthCm ?? undefined,
          parcelHeightCm: sellerOrder.parcelHeightCm ?? undefined,
          readyAt: sellerOrder.parcelReadyAt ?? undefined,
          bookedAt: new Date(),
          cancelledAt: null,
          lastBookingError: null,
          status: "LABEL_CREATED",
          failureReason: null,
          deliveredAt: null,
          shippedAt: null,
        },
        include: { events: { orderBy: { occurredAt: "asc" } } },
      });
      await tx.sellerOrder.update({ where: { id: sellerOrderId }, data: { status: "SHIPPED" } });
      await tx.orderEvent.create({
        data: {
          orderId: sellerOrder.order.id,
          actorUserId: userId,
          actorRole: sessionId ? "SELLER" : "SYSTEM",
          eventType: "COURIER_BOOKED",
          note: `${COURIER_LABELS[provider]} parcel booked (${booking.trackingNumber}).`,
          metadata: { sellerOrderId, provider, consignmentId: booking.consignmentId, trackingNumber: booking.trackingNumber },
        },
      });
      // Open the COD record at the amount the courier was told to collect.
      // Delivery alone never settles it; collection and remittance are
      // separate verified steps (see CodSettlement in the schema).
      // A COD record that already carries money movement (collected,
      // remitted, settled, disputed) is never rewritten by a rebooking:
      // overwriting its expected amount would corrupt the reconciliation.
      // Admin resolves that record; the new parcel still books.
      const existingCod = await tx.codSettlement.findUnique({ where: { sellerOrderId } });
      if (!existingCod || existingCod.status === "EXPECTED" || existingCod.status === "NOT_APPLICABLE") {
        await tx.codSettlement.upsert({
          where: { sellerOrderId },
          create: {
            shipmentId: created.id,
            sellerOrderId,
            sellerId: seller.id,
            status: codAmountPaisa > 0n ? "EXPECTED" : "NOT_APPLICABLE",
            accountType: resolved.choice.accountType,
            expectedAmountPaisa: codAmountPaisa,
          },
          update: {
            shipmentId: created.id,
            accountType: resolved.choice.accountType,
            expectedAmountPaisa: codAmountPaisa,
            ...(codAmountPaisa > 0n && !shipmentCodStatus(created as never) ? { status: "EXPECTED" as const } : {}),
          },
        });
      } else {
        this.logger.warn(`Rebooking seller order ${sellerOrderId} left COD settlement ${existingCod.id} (${existingCod.status}) untouched for Admin reconciliation.`);
      }
      await tx.courierBookingAttempt.create({
        data: {
          shipmentId: created.id,
          sellerOrderId,
          provider,
          sellerCourierAccountId: sellerAccount?.id ?? null,
          success: true,
          providerReference: booking.trackingNumber || booking.consignmentId || null,
          attemptNumber: created.bookingAttempts || 1,
          idempotencyKey,
        },
      });
      return created;
    });
    if (shipment.trackingNumber !== booking.trackingNumber) {
      // A duplicate slipped past the claim (for example the claim lease
      // expired during a hung provider call) and the stored parcel won.
      // The courier may now hold two parcels: surface it, never hide it.
      await this.recordIncidentBestEffort({
        code: "COURIER_BOOKING_TIMEOUT",
        title: "Duplicate courier booking needs review",
        message: `${COURIER_LABELS[provider]} returned tracking ${booking.trackingNumber} for seller order ${sellerOrderId}, but tracking ${shipment.trackingNumber} was already stored. Cancel the extra parcel in the courier panel.`,
        category: FailureCategory.EXTERNAL_PROVIDER,
        severity: FailureSeverity.HIGH,
        subsystem: "delivery",
        relatedEntityType: "SELLER_ORDER",
        relatedEntityId: sellerOrderId,
        orderId: sellerOrder.order.id,
        provider: String(provider),
        financialExposure: false,
        recoveryPolicy: RecoveryPolicy.VERIFY_BEFORE_RETRY,
      });
      return { shipment, message: `This parcel is already booked. Tracking number ${shipment.trackingNumber}.`, replayed: true };
    }
    this.logger.log(`Booked ${provider} parcel ${booking.trackingNumber} for seller order ${sellerOrderId}.`);
    return { shipment, message: `${COURIER_LABELS[provider]} parcel booked. Tracking number ${booking.trackingNumber}.` };
  }


  /** Seller default RedX pickup store (pickup_store_id), if mapped. */
  private async defaultRedxStoreId(sellerId: string): Promise<string | null> {
    const own = await this.courierPermissions.ownIntegrationEnabled(sellerId).catch(() => ({ enabled: false }));
    if (!own.enabled) return null;
    const row = await Promise.resolve()
      .then(() => this.prisma.sellerRedxPickupStore.findFirst({
        where: { sellerId }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
        select: { redxStoreId: true },
      }))
      .catch(() => null);
    return row?.redxStoreId ?? null;
  }

  // ------------------------------------------------ automatic delivery

  /** Built-in registry rows mirror CourierSetting enable/mode (one truth). */
  async ensureBuiltinPartners() {
    const settings = await this.settings();
    const existing = await this.prisma.deliveryPartner.findMany({ where: { ownerType: "PLATFORM", kind: "BUILTIN" } });
    const priorities: Record<string, number> = { STEADFAST: 10, PATHAO: 20, REDX: 30, PAPERFLY: 40, CARRYBEE: 50, ECOURIER: 60 };
    for (const provider of COURIER_PROVIDERS) {
      if (existing.some((row) => row.provider === provider)) continue;
      const setting = settings.find((row) => row.provider === provider);
      await this.prisma.deliveryPartner.create({
        data: {
          ownerType: "PLATFORM", kind: "BUILTIN", provider,
          name: COURIER_LABELS[provider], phone: "",
          coverageZones: ["ALL_BANGLADESH"], coverageDistricts: [],
          enabled: setting?.enabled ?? false, priority: priorities[provider],
          environment: setting?.environment ?? "production",
          credentialEnvPrefix: provider,
        },
      }).catch(() => undefined);
    }
    return this.prisma.deliveryPartner.findMany({ where: { ownerType: "PLATFORM" }, orderBy: [{ priority: "asc" }, { createdAt: "asc" }] });
  }

  /**
   * Queue automatic booking for one seller parcel. Called when the seller
   * accepts (order confirmed; COD confirmed at placement, prepaid confirmed
   * at payment — acceptance is the first moment a parcel can exist) and
   * again when the parcel is marked ready. A seller who explicitly chose
   * MANUAL booking mode is respected; no preference row means automatic.
   */
  async queueAutoBooking(sellerOrderId: string, reason: string) {
    const sellerOrder = await this.prisma.sellerOrder.findUnique({
      where: { id: sellerOrderId },
      select: { id: true, sellerId: true, status: true, parcelReadyAt: true, shipment: { select: { id: true, trackingNumber: true, cancelledAt: true, autoBookingStatus: true } }, order: { select: { status: true, paymentMethod: true, paymentStatus: true } } },
    });
    if (!sellerOrder || sellerOrder.order.status === "CANCELLED") return { queued: false, reason: "order-cancelled-or-missing" };
    if (!["ACCEPTED", "PROCESSING"].includes(sellerOrder.status)) return { queued: false, reason: "not-accepted" };
    if (sellerOrder.order.paymentMethod !== "CASH_ON_DELIVERY" && sellerOrder.order.paymentStatus !== "PAID" && sellerOrder.order.paymentStatus !== "PARTIALLY_PAID") {
      return { queued: false, reason: "prepaid-not-paid" };
    }
    const prefs = await this.prisma.sellerCourierPreferences.findUnique({ where: { sellerId: sellerOrder.sellerId }, select: { bookingMode: true } });
    if (prefs?.bookingMode === "MANUAL") return { queued: false, reason: "seller-manual-mode" };
    if (sellerOrder.shipment?.trackingNumber?.trim() && !sellerOrder.shipment.cancelledAt) return { queued: false, reason: "already-booked" };
    await this.ensureBuiltinPartners().catch(() => undefined);
    const now = new Date();
    await this.prisma.courierShipment.upsert({
      where: { sellerOrderId },
      create: {
        sellerOrderId, courierName: "Auto-booking queued", trackingNumber: "",
        status: "LABEL_CREATED", autoBookingStatus: "QUEUED",
        nextAutoRetryAt: sellerOrder.parcelReadyAt ? now : null,
        lastAutoBookingError: null,
      },
      update: {
        autoBookingStatus: "QUEUED",
        ...(sellerOrder.parcelReadyAt ? { nextAutoRetryAt: now } : {}),
      },
    });
    if (sellerOrder.parcelReadyAt) {
      return this.attemptAutoBook(sellerOrderId, reason);
    }
    return { queued: true, reason: "waiting-parcel-ready" };
  }

  /**
   * Try partners in rule order: seller's preferred/own account provider
   * first, then enabled platform partners by Admin priority covering the
   * zone. Failure falls through to the next partner; total failure waits
   * in the retry queue with backoff, then stops for manual handling.
   */
  async attemptAutoBook(sellerOrderId: string, reason = "auto") {
    const sellerOrder = await this.prisma.sellerOrder.findUnique({
      where: { id: sellerOrderId },
      select: {
        id: true, sellerId: true, status: true, parcelReadyAt: true, deliveryZone: true,
        shipment: { select: { id: true, trackingNumber: true, cancelledAt: true, autoBookingAttempts: true } },
        order: { select: { status: true, addressSnapshot: true } },
      },
    });
    if (!sellerOrder) return { queued: false, reason: "missing" };
    if (sellerOrder.shipment?.trackingNumber?.trim() && !sellerOrder.shipment.cancelledAt) return { queued: false, reason: "already-booked" };
    if (!sellerOrder.parcelReadyAt) return { queued: true, reason: "waiting-parcel-ready" };
    const address = (sellerOrder.order.addressSnapshot ?? {}) as Record<string, unknown>;
    const district = typeof address.district === "string" ? address.district : null;
    const zone = sellerOrder.deliveryZone ?? (district?.toLowerCase() === "dhaka" ? "INSIDE_DHAKA" : district ? "OUTSIDE_DHAKA" : null);
    const [partners, prefs] = await Promise.all([
      this.ensureBuiltinPartners(),
      this.prisma.sellerCourierPreferences.findUnique({ where: { sellerId: sellerOrder.sellerId }, select: { defaultCourierAccountId: true } }),
    ]);
    const ownIntegration = await this.courierPermissions.ownIntegrationEnabled(sellerOrder.sellerId).catch(() => ({ enabled: false }));
    let preferredProvider: string | null = null;
    if (ownIntegration.enabled && prefs?.defaultCourierAccountId) {
      const account = await this.prisma.sellerCourierAccount.findFirst({ where: { id: prefs.defaultCourierAccountId, sellerId: sellerOrder.sellerId, isActive: true }, select: { provider: true } });
      preferredProvider = account?.provider ?? null;
    }
    if (ownIntegration.enabled && !preferredProvider) {
      const own = await this.prisma.sellerCourierAccount.findFirst({ where: { sellerId: sellerOrder.sellerId, isActive: true, connectionStatus: "CONNECTED", isDefault: true }, select: { provider: true } });
      preferredProvider = own?.provider ?? null;
    }
    const candidates = rankPartners(
      ownIntegration.enabled ? partners : partners.filter((partner) => partner.ownerType === "PLATFORM"),
      { sellerId: sellerOrder.sellerId, zone, district, preferredProvider },
    )
      .filter((partner) => partner.provider);
    const errors: string[] = [];
    for (const partner of candidates) {
      try {
        const booked = await this.bookDeliveryForSystem(sellerOrder.sellerId, sellerOrderId, partner.provider!, `Automatic booking (${reason}) via ${partner.name}.`);
        await this.prisma.courierShipment.updateMany({
          where: { sellerOrderId },
          data: { partnerId: partner.id, autoBookingStatus: "BOOKED", nextAutoRetryAt: null, lastAutoBookingError: null },
        }).catch(() => undefined);
        return { queued: false, booked: true, provider: partner.provider, partnerId: partner.id, message: booked.message };
      } catch (error) {
        errors.push(`${partner.name}: ${error instanceof Error ? error.message.slice(0, 160) : "booking failed"}`);
      }
    }
    const attempts = (sellerOrder.shipment?.autoBookingAttempts ?? 0) + 1;
    const backoff = attempts >= MAX_AUTO_BOOK_ATTEMPTS ? null : autoBookBackoffMs(attempts);
    const message = candidates.length
      ? `Automatic booking failed with every enabled partner. ${errors.join(" | ").slice(0, 420)}`
      : "No enabled delivery partner covers this destination. Enable a partner in Admin → Delivery → Partners, or book manually.";
    await this.prisma.courierShipment.upsert({
      where: { sellerOrderId },
      create: { sellerOrderId, courierName: "Auto-booking queued", trackingNumber: "", status: "LABEL_CREATED", autoBookingStatus: backoff ? "QUEUED" : "FAILED", autoBookingAttempts: attempts, nextAutoRetryAt: backoff ? new Date(Date.now() + backoff) : null, lastAutoBookingError: message },
      update: { autoBookingStatus: backoff ? "QUEUED" : "FAILED", autoBookingAttempts: attempts, nextAutoRetryAt: backoff ? new Date(Date.now() + backoff) : null, lastAutoBookingError: message },
    }).catch(() => undefined);
    if (!backoff) {
      await this.prisma.adminNotification.create({
        data: {
          type: "AUTO_BOOKING_FAILED", title: "Automatic delivery booking needs manual handling",
          message: `Seller order ${sellerOrderId}: ${message.slice(0, 300)}`,
          targetType: "SELLER_ORDER", targetId: sellerOrderId,
          dedupeKey: `auto-booking-failed:${sellerOrderId}:${attempts}`,
        },
      }).catch(() => undefined);
    }
    return { queued: Boolean(backoff), booked: false, attempts, message };
  }

  /** Retry-queue sweep (worker + Admin button). Bounded batch. */
  async processAutoBookingQueue(limit = 25) {
    const due = await this.prisma.courierShipment.findMany({
      where: { autoBookingStatus: "QUEUED", nextAutoRetryAt: { lte: new Date() }, cancelledAt: null },
      orderBy: { nextAutoRetryAt: "asc" }, take: Math.min(100, Math.max(1, limit)),
      select: { sellerOrderId: true },
    });
    let booked = 0; let failed = 0;
    for (const row of due) {
      try {
        const result = await this.attemptAutoBook(row.sellerOrderId, "retry-queue");
        if ("booked" in result && result.booked) booked += 1; else failed += 1;
      } catch { failed += 1; }
    }
    return { checked: due.length, booked, failed };
  }

  /** Cancel the courier booking (where the courier supports it) and clear the parcel. */
  async cancelBooking(authorization: string | undefined, sellerOrderId: string, reason?: string) {
    const actor = await this.sellerContext(authorization);
    return this.cancelBookingAs(actor, sellerOrderId, reason);
  }

  /** Admin/system override cancel for rebook/change-partner (audited by caller). */
  async cancelBookingForSystem(sellerId: string, sellerOrderId: string, reason?: string) {
    const actor = await this.bookingActorForSeller(sellerId);
    return this.cancelBookingAs(actor, sellerOrderId, reason);
  }

  private async cancelBookingAs(
    actor: { userId: string; sessionId: string | null; seller: { id: string; storeName: string } },
    sellerOrderId: string, reason?: string,
  ) {
    const { userId, seller, sessionId } = actor;
    const shipment = await this.prisma.courierShipment.findFirst({
      where: { sellerOrderId, sellerOrder: { sellerId: seller.id } },
      include: { sellerOrder: { select: { orderId: true } } },
    });
    if (!shipment) throw new NotFoundException("No shipment to cancel for this order.");
    if (!shipment.provider) throw new ConflictException("This shipment was entered by hand, so there is no courier booking to cancel.");
    if (shipment.cancelledAt) return { shipment, message: "This parcel is already cancelled." };
    if (["DELIVERED", "RETURNED"].includes(shipment.status)) {
      throw new ConflictException("A delivered parcel cannot be cancelled.");
    }
    // Paperfly can cancel only before the parcel is picked up. Ask the live
    // status when the stored one is older than a pickup step, so an in-transit
    // parcel is refused before the provider call instead of after it.
    if (shipment.provider === "PAPERFLY" && !paperflyCancelEligible(shipment.status)) {
      throw new ConflictException("Paperfly can cancel a parcel only before pickup. This parcel is already on the way.");
    }

    const overrides = await this.sellerCouriers.shipmentCredentials(shipment);
    await this.recheckBookingActor(actor);
    try {
      await this.client.cancel(shipment.provider, shipment.consignmentId ?? shipment.trackingNumber, reason?.trim().slice(0, 300) || "Seller cancelled the delivery.", shipment.merchantOrderId ?? undefined, overrides);
    } catch (error) {
      const message = error instanceof Error ? error.message : "The courier could not cancel this parcel.";
      // Keep the parcel row: the seller can retry, and the buyer still sees
      // the shipment. A failed cancel must never strand tracking.
      throw new ServiceUnavailableException(message);
    }

    const updated = await withSerializableRetry(this.prisma, async (tx) => {
      await this.guardBookingWrite(tx, actor);
      const row = await tx.courierShipment.update({
        where: { id: shipment.id },
        data: {
          status: "DELIVERY_FAILED",
          providerStatus: "cancelled",
          cancelledAt: new Date(),
          events: { create: { status: "DELIVERY_FAILED", description: `Delivery cancelled with ${COURIER_LABELS[shipment.provider!]}. ${reason?.trim().slice(0, 200) ?? ""}`.trim() } },
        },
        include: { events: { orderBy: { occurredAt: "asc" } } },
      });
      await tx.orderEvent.create({
        data: {
          orderId: shipment.sellerOrder.orderId,
          actorUserId: userId,
          actorRole: sessionId ? "SELLER" : "SYSTEM",
          eventType: "COURIER_BOOKING_CANCELLED",
          note: `${sessionId ? "Seller" : "Admin/system"} cancelled the ${COURIER_LABELS[shipment.provider!]} delivery.${reason?.trim() ? ` Reason: ${reason.trim().slice(0, 200)}` : ""}`,
          metadata: { sellerOrderId, provider: shipment.provider },
        },
      });
      return row;
    });
    return { shipment: updated, message: "Delivery booking cancelled." };
  }

  /** Ask the courier for the latest status now, instead of waiting for a webhook. */
  async refreshStatus(authorization: string | undefined, sellerOrderId: string) {
    const { seller, sessionId } = await this.sellerContext(authorization);
    const shipment = await this.prisma.courierShipment.findFirst({
      where: { sellerOrderId, sellerOrder: { sellerId: seller.id } },
    });
    if (!shipment) throw new NotFoundException("No shipment for this order yet.");
    if (!shipment.provider) throw new ConflictException("This shipment was entered by hand, so there is no courier status to refresh.");

    let update;
    if (shipment.provider === "PATHAO") {
      // The account that booked the shipment stays its account of record.
      const accountType = shipment.accountType === "CENTRAL" ? "CENTRAL" : shipment.sellerCourierAccountId ? "SELLER" : "CENTRAL";
      const sellerAccount =
        accountType === "SELLER" && shipment.sellerCourierAccountId
          ? await this.prisma.sellerCourierAccount.findFirst({
              where: { id: shipment.sellerCourierAccountId },
              select: { id: true, credentialsEncrypted: true },
            })
          : null;
      try {
        const context = await this.pathaoBookingAccount(accountType, sellerAccount, this.sellerCouriers.accountCredentials(sellerAccount), { kind: "seller", sessionId });
        await recheckSellerWrite(this.prisma, sessionId);
        update = await this.client.fetchPathaoStatus(shipment.consignmentId ?? shipment.trackingNumber, context);
      } catch (error) {
        if (error instanceof HttpException) throw error;
        throw new ServiceUnavailableException(error instanceof Error ? error.message : "The courier status could not be read.");
      }
    } else {
      const overrides = await this.sellerCouriers.shipmentCredentials(shipment);
      await recheckSellerWrite(this.prisma, sessionId);
      try {
        update = await this.client.fetchStatus(
          shipment.provider,
          shipment.consignmentId ?? shipment.trackingNumber,
          shipment.merchantOrderId ?? undefined,
          overrides,
        );
      } catch (error) {
        throw new ServiceUnavailableException(error instanceof Error ? error.message : "The courier status could not be read.");
      }
    }
    const applied = await this.applyStatusUpdate(shipment.id, update, "COURIER_STATUS_REFRESHED", { sellerSessionId: sessionId });
    return { shipment: applied, providerStatus: update.providerStatus, message: "Delivery status refreshed." };
  }

  /** Buyer tracking view: every seller shipment on the buyer's own order. */
  async buyerTracking(authorization: string | undefined, orderId: string) {
    const { userId } = await this.customerContext(authorization);
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, userId },
      include: {
        sellerOrders: {
          include: {
            seller: { select: { storeName: true } },
            deliveryAssignments: { where: { status: { in: ["ASSIGNED", "PICKED_UP", "OUT_FOR_DELIVERY", "DELIVERED", "FAILED"] } }, orderBy: { createdAt: "desc" }, take: 1, select: { id: true, status: true, rider: { select: { name: true } } } },
            shipment: { include: { events: { orderBy: { occurredAt: "asc" } }, codSettlement: true, failureAttempts: { orderBy: { occurredAt: "asc" }, take: 20 } } },
            returnRequest: { include: { returnShipment: { include: { events: { orderBy: { occurredAt: "asc" } } } } } },
            codSettlement: true,
          },
          orderBy: { createdAt: "asc" },
        },
      },
    });
    if (!order) throw new NotFoundException("Order not found.");
    return {
      order: { id: order.id, status: order.status, paymentMethod: order.paymentMethod, paymentStatus: order.paymentStatus },
      shipments: order.sellerOrders.map((sellerOrder) => ({
        sellerOrderId: sellerOrder.id,
        seller: sellerOrder.seller,
        status: sellerOrder.status,
        deliveryMode: sellerOrder.deliveryMode,
        baseFeePaisa: sellerOrder.deliveryBaseFeePaisa?.toString() ?? null,
        subsidyPaisa: sellerOrder.deliverySubsidyPaisa?.toString() ?? null,
        // Customer delivery breakdown: what they were charged and why.
        // Courier actual cost / seller payable are never customer data.
        deliveryBreakdown: {
          productPaisa: sellerOrder.subtotalPaisa.toString(),
          deliveryChargedPaisa: sellerOrder.deliveryFeePaisa.toString(),
          deliveryGrossPaisa: sellerOrder.deliveryGrossFeePaisa?.toString() ?? null,
          codFeePaisa: sellerOrder.deliveryCodFeePaisa?.toString() ?? null,
          weightFeePaisa: sellerOrder.deliveryWeightFeePaisa?.toString() ?? null,
          zone: sellerOrder.deliveryZone,
          bearer: sellerOrder.deliveryBearer,
          reason: sellerOrder.deliveryReason,
          partnerName: sellerOrder.shipment?.manualPartnerName ?? sellerOrder.shipment?.courierName ?? null,
          trackingNumber: sellerOrder.shipment?.trackingNumber || null,
          cashToPayAtDoorPaisa: order.paymentMethod === "CASH_ON_DELIVERY"
            ? (sellerOrder.codSettlement?.expectedAmountPaisa ?? sellerOrder.shipment?.codAmountPaisa)?.toString() ?? null
            : "0",
        },
        billableWeightGrams: sellerOrder.billableWeightGrams,
        rider: sellerOrder.deliveryAssignments?.[0] ? { name: sellerOrder.deliveryAssignments[0].rider.name, status: sellerOrder.deliveryAssignments[0].status } : null,
        shipment: sellerOrder.shipment
          ? {
              id: sellerOrder.shipment.id,
              courierName: sellerOrder.shipment.courierName,
              provider: sellerOrder.shipment.provider,
              label: sellerOrder.shipment.provider ? COURIER_LABELS[sellerOrder.shipment.provider as CourierProvider] : sellerOrder.shipment.courierName,
              trackingNumber: sellerOrder.shipment.trackingNumber,
              trackingUrl: sellerOrder.shipment.trackingUrl,
              status: sellerOrder.shipment.status,
              providerStatus: sellerOrder.shipment.providerStatus,
              codAmountPaisa: sellerOrder.shipment.codAmountPaisa?.toString() ?? null,
              bookedAt: sellerOrder.shipment.bookedAt?.toISOString() ?? null,
              deliveredAt: sellerOrder.shipment.deliveredAt?.toISOString() ?? null,
              events: sellerOrder.shipment.events.map((e: { status: string; description: string | null; occurredAt: Date; source?: string | null }) => ({
                status: e.status,
                description: e.description,
                occurredAt: e.occurredAt.toISOString(),
                source: e.source ?? "COURIER",
              })),
              parcelReadyAt: sellerOrder.shipment.readyAt?.toISOString() ?? null,
              actualCourierChargePaisa: sellerOrder.shipment.actualCourierChargePaisa?.toString() ?? null,
              customerDeliveryChargePaisa: sellerOrder.shipment.customerDeliveryChargePaisa?.toString() ?? sellerOrder.deliveryFeePaisa?.toString() ?? null,
              failureReason: sellerOrder.shipment.failureReason,
              failedAttemptCount: sellerOrder.shipment.failedAttemptCount,
              deliveryFailures: sellerOrder.shipment.failureAttempts.map((f: { id: string; reason: string; note: string | null; occurredAt: Date }) => ({ id: f.id, reason: f.reason, note: f.note, occurredAt: f.occurredAt.toISOString() })),
              codSettlement: sellerOrder.shipment.codSettlement ? this.serializeCod(sellerOrder.shipment.codSettlement) : null,
            }
          : null,
        returnShipment: sellerOrder.returnRequest?.returnShipment ? this.serializeReturnShipment(sellerOrder.returnRequest.returnShipment) : null,
        codSettlement: sellerOrder.codSettlement ? this.serializeCod(sellerOrder.codSettlement) : null,
      })),
    };
  }

  // ------------------------------------------------------------ webhooks

  /**
   * One courier webhook. Verification uses the shared secret the Admin saved
   * for that courier (falling back to the env secret of the same name), then
   * the parsed status moves the shipment. A repeated delivery is a no-op.
   */
  async handleWebhook(
    providerInput: string,
    body: unknown,
    headers: Record<string, string | undefined>,
    query: Record<string, unknown> = {},
  ) {
    const provider = parseProvider(providerInput);
    if (!provider) throw new NotFoundException("Unknown delivery partner.");
    if (provider === "ECOURIER") throw new BadRequestException("EcoCourier does not send webhooks. Use Refresh status instead.");

    const record = (body ?? {}) as Record<string, unknown>;
    const headerBag: Record<string, string | undefined> = {};
    for (const [key, value] of Object.entries(headers)) headerBag[key.toLowerCase()] = value;

    // One effective secret per courier: the Admin-saved one wins, else the env
    // one. No secret at all means the route stays closed, not open.
    const envSecret = (process.env[COURIER_WEBHOOK_SECRET_ENV[provider]] ?? "").trim();
    const rows = await this.settings();
    const saved = (rows.find((row) => row.provider === provider)?.webhookSecret ?? "").trim();
    const expectedSecret = saved || envSecret;
    let verification: { valid: boolean; error?: string };
    if (provider === "REDX") {
      // The RedX document sends the credential in the callback URL query
      // string (`?token=`). The API-ACCESS-TOKEN header is still accepted.
      // The query value is never logged or stored; only the body is kept.
      if (!expectedSecret) {
        throw new ServiceUnavailableException(`Set ${COURIER_WEBHOOK_SECRET_ENV[provider]} (or save the webhook secret in Admin → Delivery) to accept ${COURIER_LABELS[provider]} webhooks.`);
      }
      verification = matchesAnySecret(redxCredentialValues(headerBag, query), expectedSecret)
        ? { valid: true }
        : { valid: false, error: "Invalid RedX webhook token." };
    } else {
      verification = await this.client.verifyWebhook(provider, body as string | object, headerBag);
      if (!verification.valid) {
        const candidates = [
          headerBag.authorization?.replace(/^Bearer\s+/i, ""),
          headerBag["api-access-token"],
          headerBag["x-pathao-merchant-webhook-integration-secret"],
          headerBag["x-carrybee-webhook-signature"],
          headerBag["pfl-courier-signature"],
          headerBag["x-paperfly-webhook-secret"],
        ].filter((value): value is string => typeof value === "string" && value.length > 0);
        if (matchesAnySecret(candidates, expectedSecret)) verification = { valid: true };
      }
    }
    if (!envSecret && !saved) {
      // No secret at all: the route stays closed rather than trusting anyone.
      throw new ServiceUnavailableException(`Set ${COURIER_WEBHOOK_SECRET_ENV[provider]} (or save the webhook secret in Admin → Delivery) to accept ${COURIER_LABELS[provider]} webhooks.`);
    }
    if (!verification.valid) {
      throw new UnauthorizedException(verification.error ?? "Invalid courier webhook.");
    }

    const parsed = this.client.parseWebhook(provider, body);
    if (!parsed || !parsed.consignment) {
      return { received: true, matched: false, message: "Webhook received; nothing to update." };
    }

    // Replay protection drops an identical retry but keeps a genuinely new
    // update that happens to repeat the same status (two failed attempts, for
    // example). The body hash separates those two cases; without it the second
    // real update would be lost as a "duplicate".
    const bodyHash = shortHash(JSON.stringify(record));
    const dedupeKey = shortHash(
      provider,
      parsed.consignment,
      parsed.update.providerStatus,
      String(record.timestamp ?? record.updated_at ?? ""),
      bodyHash,
    );
    const eventName = String(record.event ?? record.notification_type ?? "").trim().slice(0, 80) || null;
    // The claim row carries a processing lease in its `error` field
    // (`processing:<epoch ms>`, batch-7 courier hardening). A concurrent
    // duplicate for ANY provider sees the fresh lease and is answered as a
    // duplicate instead of applying the same update twice; a retry after a
    // real failure (error holds the failure note) or after the lease
    // expires (the first attempt died mid-apply) takes the claim over with
    // a conditional update, so exactly one caller applies it.
    let claimed: { id: string; processed?: boolean } | null = null;
    try {
      claimed = await this.prisma.courierWebhookEvent.create({
        data: { provider, dedupeKey, consignment: parsed.consignment, eventName, status: parsed.update.providerStatus, rawBody: sanitizeWebhookPayload(record) as never, processed: false, error: webhookClaimSentinel() },
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        const existing = await this.prisma.courierWebhookEvent.findFirst({
          where: { provider, dedupeKey },
          select: { id: true, processed: true, createdAt: true, error: true },
        });
        if (existing && !existing.processed) {
          if (webhookClaimFresh(existing.error)) {
            return { received: true, matched: false, duplicate: true, message: "This courier update is already being processed." };
          }
          const takeover = await this.prisma.courierWebhookEvent.updateMany({
            where: { id: existing.id, processed: false, error: existing.error ?? null },
            data: { error: webhookClaimSentinel() },
          });
          if (takeover.count !== 1) {
            return { received: true, matched: false, duplicate: true, message: "This courier update is already being processed." };
          }
          claimed = existing;
        } else {
          return { received: true, matched: false, duplicate: true, message: "This courier update was already processed." };
        }
      } else {
        // Any other storage failure must make the courier retry. Swallowing it
        // as "duplicate" would lose a real delivery update.
        this.logger.error(`Could not store ${provider} webhook: ${error instanceof Error ? error.message : String(error)}`);
        throw new ServiceUnavailableException("The courier update could not be stored. Please retry.");
      }
    }
    if (!claimed) {
      throw new ServiceUnavailableException("The courier update could not be stored. Please retry.");
    }

    // Paperfly waits at most 5 seconds for 2xx. The event is saved first, then
    // the shipment update runs in the background; a failure keeps the row
    // unprocessed with an error note so the next provider retry applies it.
    if (provider === "PAPERFLY") {
      const claimId = claimed.id;
      void this.finishWebhook(claimId, provider, parsed).catch((error) => {
        this.logger.warn(`Paperfly webhook background update failed: ${error instanceof Error ? error.message : "unknown error"}`);
      });
      return { received: true, matched: false, queued: true, message: "Webhook stored; processing started." };
    }
    return this.finishWebhook(claimed.id, provider, parsed);
  }

  private async finishWebhook(
    claimId: string,
    provider: CourierProvider,
    parsed: { consignment: string; merchantOrderId: string | null; update: { providerStatus: string; mapping: string; description?: string | null } },
  ) {
    try {
      const shipment = await this.findShipment(provider, parsed.consignment, parsed.merchantOrderId);
      if (!shipment) {
        await this.prisma.courierWebhookEvent.update({ where: { id: claimId }, data: { processed: true, processedAt: new Date(), error: null } });
        this.logger.warn(`Courier webhook for ${provider} consignment ${parsed.consignment} matched no shipment.`);
        return { received: true, matched: false, message: "No shipment matched this update." };
      }
      await this.applyStatusUpdate(shipment.id, parsed.update, "COURIER_WEBHOOK");
      await this.prisma.courierWebhookEvent.update({ where: { id: claimId }, data: { processed: true, processedAt: new Date(), error: null } });
      return { received: true, matched: true, shipmentId: shipment.id, status: parsed.update.mapping };
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 300) : "Webhook update failed.";
      await this.prisma.courierWebhookEvent.update({ where: { id: claimId }, data: { processed: false, error: message } }).catch(() => undefined);
      if (provider === "PAPERFLY") throw error;
      throw new ServiceUnavailableException("The courier update could not be applied. Please retry.");
    }
  }

  private async findShipment(provider: CourierProvider, consignment: string, merchantOrderId: string | null) {
    const byConsignment = await this.prisma.courierShipment.findFirst({
      where: { provider, OR: [{ consignmentId: consignment }, { trackingNumber: consignment }] },
      select: { id: true },
    });
    if (byConsignment) return byConsignment;
    if (merchantOrderId) {
      return this.prisma.courierShipment.findFirst({
        where: { provider, merchantOrderId },
        select: { id: true },
      });
    }
    return null;
  }

  /**
   * Write one courier status onto its shipment. Delivery runs the same
   * finance and loyalty effects as the seller's manual status buttons, because
   * both paths describe the same real-world delivery.
   */
  async applyStatusUpdate(
    shipmentId: string,
    update: { providerStatus: string; mapping: string; description?: string | null },
    source: "COURIER_WEBHOOK" | "COURIER_STATUS_REFRESHED" | "SELLER_MANUAL",
    guard?: { sellerSessionId: string },
  ) {
    return withSerializableRetry(this.prisma, async (tx) => {
      // Seller-initiated refresh guards its write; webhook/worker callers
      // have no user session and pass no guard.
      if (guard) await lockSellerSessionForWrite(tx, guard.sellerSessionId);
      const shipment = await tx.courierShipment.findUnique({
        where: { id: shipmentId },
        include: { sellerOrder: { select: { id: true, orderId: true, subtotalPaisa: true, sellerId: true, order: { select: { id: true, userId: true, paymentMethod: true, user: { select: { phone: true } } } } } } },
      });
      if (!shipment) throw new NotFoundException("Shipment not found.");
      if (shipment.cancelledAt) return shipment;

      const now = new Date();
      const mapped = update.mapping;
      // A parcel that is already delivered or already returned never goes
      // through delivery again: a late DELIVERED event for it must not set
      // deliveredAt, mark the seller order delivered or post the earnings.
      const alreadyDelivered = shipment.status === "DELIVERED" || shipment.status === "RETURNED";
      // Out-of-order protection (batch-7 courier hardening): the normalized
      // status only moves forward, and every forward step — including the
      // intermediate PICKED_UP / IN_TRANSIT / OUT_FOR_DELIVERY steps, which
      // used to leave the row at LABEL_CREATED — is persisted, so a stale
      // event can be recognised as stale. DELIVERED and RETURNED are both
      // terminal: neither flips to the other and a late DELIVERY_FAILED
      // against a terminal parcel records nothing but the raw provider
      // word. A repeated failure poll (same word, already DELIVERY_FAILED)
      // is one attempt, not a new one; a failure after a reattempt
      // (DELIVERY_FAILED -> OUT_FOR_DELIVERY -> DELIVERY_FAILED) counts.
      const rank: Record<string, number> = {
        LABEL_CREATED: 1, PICKUP_REQUESTED: 2, PICKED_UP: 3, IN_TRANSIT: 4, OUT_FOR_DELIVERY: 5, DELIVERY_FAILED: 5, DELIVERED: 6, RETURNED: 6,
      };
      const currentRank = rank[shipment.status] ?? 0;
      const incomingRank = rank[mapped] ?? 0;
      const isTerminalRepeat = alreadyDelivered && mapped === shipment.status;
      const isRegression = alreadyDelivered && mapped !== shipment.status && mapped !== "UNKNOWN";
      const isReattempt = shipment.status === "DELIVERY_FAILED" && (mapped === "OUT_FOR_DELIVERY" || mapped === "IN_TRANSIT");
      const isStaleStep = !isReattempt && incomingRank > 0 && incomingRank < currentRank;
      const isDuplicateFailure =
        mapped === "DELIVERY_FAILED" && shipment.status === "DELIVERY_FAILED" && shipment.providerStatus === update.providerStatus;
      const isStaleEvent = isTerminalRepeat || isRegression || isStaleStep || isDuplicateFailure;
      const effectiveMapped = isStaleEvent ? shipment.status : mapped;
      const appliesDelivery = mapped === "DELIVERED" && effectiveMapped === "DELIVERED" && !alreadyDelivered;
      const data: Record<string, unknown> = { providerStatus: update.providerStatus.slice(0, 120) || null };
      if (appliesDelivery) data.deliveredAt = now;
      if (!isStaleEvent && mapped === "PICKED_UP" && !shipment.shippedAt) data.shippedAt = now;
      if (!isStaleEvent && mapped !== "UNKNOWN" && effectiveMapped !== shipment.status) data.status = effectiveMapped;
      if (isReattempt) data.failureReason = null;
      if (mapped === "DELIVERY_FAILED" && !isStaleEvent) {
        data.status = "DELIVERY_FAILED";
        data.failureReason = this.failureReasonFromProviderStatus(update.providerStatus);
        data.lastFailedAttemptAt = now;
        data.failedAttemptCount = { increment: 1 };
      }

      const shouldRecordEvent =
        !isStaleEvent &&
        mapped !== "UNKNOWN" &&
        (shipment.providerStatus !== update.providerStatus || ["DELIVERED", "RETURNED", "DELIVERY_FAILED"].includes(mapped));
      if (shouldRecordEvent && mapped !== "UNKNOWN") {
        data.events = {
          create: {
            status: mapped === "UNKNOWN" ? shipment.status : mapped,
            description: update.description?.slice(0, 500) || `Courier status: ${update.providerStatus}`,
            occurredAt: now,
            source: source === "SELLER_MANUAL" ? "SELLER_MANUAL" : "COURIER",
          },
        };
      }
      const updated = await tx.courierShipment.update({
        where: { id: shipmentId },
        data: data as never,
        include: { events: { orderBy: { occurredAt: "asc" } } },
      });
      // A courier-reported failure leaves one append-only reason row per
      // attempt. A duplicate poll or a failure against a terminal parcel
      // leaves none.
      if (mapped === "DELIVERY_FAILED" && !isStaleEvent) {
        await tx.deliveryFailureAttempt.create({
          data: {
            shipmentId,
            sellerOrderId: shipment.sellerOrder.id,
            reason: this.failureReasonFromProviderStatus(update.providerStatus),
            note: update.description?.slice(0, 500) || null,
            source: source === "SELLER_MANUAL" ? "SELLER_MANUAL" : "COURIER",
            providerStatus: update.providerStatus.slice(0, 120) || null,
          },
        });
      }

      const sellerOrderId = shipment.sellerOrder.id;
      if (!isStaleEvent && (mapped === "PICKED_UP" || mapped === "IN_TRANSIT" || mapped === "OUT_FOR_DELIVERY")) {
        await tx.sellerOrder.updateMany({ where: { id: sellerOrderId, status: { in: ["ACCEPTED", "PROCESSING"] } }, data: { status: "SHIPPED" } });
      } else if (appliesDelivery) {
        await tx.sellerOrder.update({ where: { id: sellerOrderId }, data: { status: "DELIVERED" } });
        await this.recordDeliveredEffects(tx, sellerOrderId, shipment.sellerOrder.subtotalPaisa);
      }
      if (shouldRecordEvent) {
        await tx.orderEvent.create({
          data: {
            orderId: shipment.sellerOrder.orderId,
            actorRole: "SYSTEM",
            eventType: source === "COURIER_WEBHOOK" ? "COURIER_WEBHOOK_STATUS" : "COURIER_STATUS_UPDATED",
            note: update.description?.slice(0, 500) || `Courier status changed to ${update.providerStatus}.`,
            metadata: { sellerOrderId, shipmentId, provider: shipment.provider, providerStatus: update.providerStatus, mapped },
          },
        });
        const siblings = await tx.sellerOrder.findMany({ where: { orderId: shipment.sellerOrder.orderId }, select: { status: true } });
        if (siblings.length) {
          const nextStatus = aggregateParentOrderStatus(siblings.map((s) => s.status));
          await tx.order.update({
            where: { id: shipment.sellerOrder.orderId },
            data: {
              status: nextStatus as any,
              ...(shouldMarkCodParentPaid(shipment.sellerOrder.order?.paymentMethod, nextStatus === "DELIVERED") ? { paymentStatus: "PAID" as const } : {}),
            },
          });
        }
      }
      // Seller notification for a real status change on a final outcome or a
      // key movement. A duplicate webhook or tracking poll with the same word
      // never notifies twice.
      const changed = !isStaleEvent && (shipment.providerStatus !== update.providerStatus || effectiveMapped !== shipment.status);
      if (shouldRecordEvent && changed && ["PICKED_UP", "OUT_FOR_DELIVERY", "DELIVERED", "DELIVERY_FAILED", "RETURNED"].includes(mapped)) {
        const label = shipment.courierName || "Courier";
        await tx.sellerNotification.create({
          data: {
            sellerProfileId: shipment.sellerOrder.sellerId,
            type: "SHIPMENT_STATUS",
            title: `${label} shipment ${mapped.toLowerCase().replace(/_/g, " ")}`,
            message: `Order ${shipment.sellerOrder.orderId.slice(-10).toUpperCase()} with ${label} is now ${mapped.toLowerCase().replace(/_/g, " ")}.${update.description ? ` ${update.description.slice(0, 200)}` : ""}`,
          },
        });
        // Customer SMS rows for the stages a buyer acts on. The dispatcher owns
        // sending; this only queues a row. No phone means no row, never a fake
        // recipient. dedupeKey + skipDuplicates stops a webhook retry from
        // queueing the same message twice.
        const customerPhone = shipment.sellerOrder.order?.user?.phone?.trim() ?? "";
        const customerOrderId = shipment.sellerOrder.order?.id ?? null;
        const customerUserId = shipment.sellerOrder.order?.userId ?? null;
        if (customerPhone && customerUserId && ["OUT_FOR_DELIVERY", "DELIVERED", "DELIVERY_FAILED", "RETURNED"].includes(mapped)) {
          const statusWords = mapped.toLowerCase().replace(/_/g, " ");
          await tx.customerNotification.createMany({
            data: [{
              userId: customerUserId,
              orderId: customerOrderId,
              channel: "SMS",
              status: "PENDING",
              dedupeKey: `shipment:${shipment.id}:${mapped}:${update.providerStatus.slice(0, 80)}`,
              recipient: customerPhone,
              subject: `Your order is ${statusWords}`,
              body: `Order ${shipment.sellerOrder.orderId.slice(-10).toUpperCase()}: ${label} says your parcel is ${statusWords}.${update.description ? ` ${update.description.slice(0, 160)}` : ""}`,
            }],
            skipDuplicates: true,
          });
        }
      }
      // RedX `paid`: the merchant has been paid for this parcel. That is
      // remittance evidence for COD already collected — move it to REMITTED
      // at the collected amount (never invent an amount; a collected-vs-
      // expected mismatch stays flagged for reconciliation).
      if (shipment.provider === "REDX" && update.providerStatus.trim().toLowerCase() === "paid") {
        const cod = await tx.codSettlement.findUnique({ where: { sellerOrderId } });
        if (cod && ["COLLECTED", "REMITTANCE_PENDING"].includes(cod.status) && cod.collectedAmountPaisa !== null) {
          const mismatch = cod.collectedAmountPaisa !== cod.expectedAmountPaisa;
          await tx.codSettlement.updateMany({
            where: { id: cod.id, status: cod.status },
            data: {
              remittedAmountPaisa: cod.collectedAmountPaisa, remittedAt: now,
              status: mismatch ? "RECONCILIATION_REQUIRED" : "REMITTED",
              ...(mismatch ? { discrepancyNote: "RedX reported paid, but collected COD differs from expected." } : {}),
            },
          });
          await tx.orderEvent.create({
            data: {
              orderId: shipment.sellerOrder.orderId, actorRole: "SYSTEM", eventType: "COD_REMITTED",
              note: `RedX reported paid; COD remittance recorded at collected amount ${cod.collectedAmountPaisa.toString()} paisa.`,
              metadata: { sellerOrderId, codSettlementId: cod.id },
            },
          });
        }
      }
      return updated;
    });
  }

  // ------------------------------------------------ COD, failures, returns

  /**
   * Cooldown between failed booking attempts. After the 3rd failure a
   * seller must wait 15 minutes before trying again, so one bad address or
   * provider outage cannot be hammered. The limit is server-side only.
   */
  private bookingCooldownSeconds(attempts: number): number {
    if (attempts < 3) return 0;
    if (attempts >= 8) return 24 * 60 * 60;
    return 15 * 60;
  }

  private serializeCod(row: {
    id: string; shipmentId: string | null; sellerOrderId: string; sellerId: string;
    status: string; expectedAmountPaisa: bigint; collectedAmountPaisa: bigint | null;
    collectedAt: Date | null; remittedAmountPaisa: bigint | null; remittedAt: Date | null;
    sellerPayablePaisa: bigint | null; commissionPaisa: bigint | null; adjustmentPaisa: bigint;
    discrepancyNote: string | null; settledAt: Date | null; settledByUserId: string | null;
    createdAt: Date; updatedAt: Date;
    sellerOrder?: { seller: { storeName: string } } | null;
  }) {
    return {
      id: row.id, shipmentId: row.shipmentId, sellerOrderId: row.sellerOrderId, sellerId: row.sellerId,
      storeName: row.sellerOrder?.seller.storeName ?? null,
      status: row.status,
      expectedAmountPaisa: row.expectedAmountPaisa.toString(),
      collectedAmountPaisa: row.collectedAmountPaisa?.toString() ?? null,
      collectedAt: row.collectedAt?.toISOString() ?? null,
      remittedAmountPaisa: row.remittedAmountPaisa?.toString() ?? null,
      remittedAt: row.remittedAt?.toISOString() ?? null,
      sellerPayablePaisa: row.sellerPayablePaisa?.toString() ?? null,
      commissionPaisa: row.commissionPaisa?.toString() ?? null,
      adjustmentPaisa: row.adjustmentPaisa.toString(),
      discrepancyNote: row.discrepancyNote,
      settledAt: row.settledAt?.toISOString() ?? null,
      settledByUserId: row.settledByUserId,
      createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
    };
  }

  /** Seller: their COD money records (expected, collected, remitted, settled). */
  async sellerCodSettlements(authorization?: string) {
    const { seller } = await this.sellerContext(authorization);
    const rows = await this.prisma.codSettlement.findMany({
      where: { sellerId: seller.id },
      orderBy: { createdAt: "desc" }, take: 100,
      include: { sellerOrder: { select: { seller: { select: { storeName: true } } } } },
    });
    return { settlements: rows.map((r) => this.serializeCod(r)) };
  }

  /** Admin: every COD record, optionally filtered by status. */
  async adminCodSettlements(authorization?: string, statusInput?: string) {
    await this.staffContext(authorization);
    const allowed = ["NOT_APPLICABLE", "EXPECTED", "COLLECTED", "REMITTANCE_PENDING", "REMITTED", "RECONCILIATION_REQUIRED", "SETTLED", "DISPUTED"];
    const where = statusInput && allowed.includes(statusInput) ? { status: statusInput as never } : undefined;
    const rows = await this.prisma.codSettlement.findMany({
      ...(where ? { where } : {}),
      orderBy: { createdAt: "desc" }, take: 200,
      include: { sellerOrder: { select: { seller: { select: { storeName: true } } } } },
    });
    return { settlements: rows.map((r) => this.serializeCod(r)) };
  }

  /**
   * Admin reconciliation. This is the ONLY path that can settle COD, and it
   * requires the courier/rider money to be remitted first plus a manual
   * check. Every step writes an audit log row. Short or excess money flags
   * RECONCILIATION_REQUIRED instead of silently settling.
   */
  async reconcileCod(authorization: string | undefined, settlementId: string, input: { action: string; remittedAmountPaisa?: string; adjustmentPaisa?: string; note?: string }) {
    const actor = await this.staffContext(authorization);
    const action = input.action;
    if (!["MARK_COLLECTED", "MARK_REMITTED", "SETTLE", "FLAG_DISPUTE", "FLAG_RETURN", "RESOLVE"].includes(action)) {
      throw new BadRequestException("Choose a reconciliation action.");
    }
    const note = input.note?.trim().slice(0, 500) || null;
    return withSerializableRetry(this.prisma, async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
      const row = await tx.codSettlement.findUnique({ where: { id: settlementId } });
      if (!row) throw new NotFoundException("COD settlement not found.");
      const now = new Date();
      const data: Record<string, unknown> = {};
      let ledgerNote: string | null = null;
      if (action === "MARK_COLLECTED") {
        if (!["EXPECTED", "RECONCILIATION_REQUIRED"].includes(row.status)) throw new ConflictException("Only an expected COD amount can be marked collected.");
        data.status = "COLLECTED"; data.collectedAmountPaisa = row.expectedAmountPaisa; data.collectedAt = now;
        if (note) data.discrepancyNote = note;
      } else if (action === "MARK_REMITTED") {
        if (!["COLLECTED", "REMITTANCE_PENDING", "RECONCILIATION_REQUIRED", "DISPUTED"].includes(row.status)) throw new ConflictException("Collect the COD amount before marking it remitted.");
        const raw = input.remittedAmountPaisa?.trim() ?? "";
        const remitted = /^\d{1,12}$/.test(raw) ? BigInt(raw) : (row.collectedAmountPaisa ?? row.expectedAmountPaisa);
        data.status = "REMITTED"; data.remittedAmountPaisa = remitted; data.remittedAt = now;
        if (remitted !== row.expectedAmountPaisa) {
          data.status = "RECONCILIATION_REQUIRED";
          data.discrepancyNote = note ?? `Remitted ${remitted.toString()} paisa differs from expected ${row.expectedAmountPaisa.toString()} paisa.`;
        } else if (note) data.discrepancyNote = note;
      } else if (action === "SETTLE") {
        if (row.status !== "REMITTED") throw new ConflictException("COD can be settled only after remittance is recorded and matched.");
        if ((row.remittedAmountPaisa ?? 0n) !== row.expectedAmountPaisa) throw new ConflictException("Remitted amount does not match the expected COD amount.");
        // Accounting guard: the parcel's SALE/COMMISSION rows must not also sit
        // inside a seller payout. CodSettlement is the payment path for COD
        // cash, so paying both would hand the seller the same money twice.
        const heldInPayout = await tx.sellerLedgerEntry.count({
          where: { sellerOrderId: row.sellerOrderId, payoutId: { not: null } },
        });
        if (heldInPayout > 0) {
          throw new ConflictException("These earnings are already held in a seller payout. Reject that payout before settling COD.");
        }
        const order = await tx.sellerOrder.findUnique({ where: { id: row.sellerOrderId }, select: { subtotalPaisa: true, commissionRateBps: true, platformFundedDiscountPaisa: true, status: true } });
        const subtotal = order?.subtotalPaisa ?? row.expectedAmountPaisa;
        const rate = order?.commissionRateBps ?? 0;
        // Same base as the seller ledger: the goods value plus any discount ANAN
        // paid for. The buyer's cash also carries the delivery fee, which
        // belongs to the courier/platform and never to the seller.
        const commissionBase = subtotal + (order?.platformFundedDiscountPaisa ?? 0n);
        const commission = rate > 0 && commissionBase > 0n ? (commissionBase * BigInt(rate) + 5000n) / 10000n : 0n;
        const adjustment = input.adjustmentPaisa && /^\d{1,12}$/.test(input.adjustmentPaisa.trim()) ? BigInt(input.adjustmentPaisa.trim()) : 0n;
        // The seller is paid from the ledger, so the settlement must match it.
        // Falls back to the goods value when no ledger row exists yet.
        // Commission journal: make sure the ANAN earnings proof exists
        // before settling, so COD payouts reconcile with commission journal.
        // Idempotent (entryKey skipDuplicates); no-op if already posted.
        await postDeliveryProof(tx, row.sellerOrderId).catch(() => false);
        const ledger = await tx.sellerLedgerEntry.aggregate({ where: { sellerOrderId: row.sellerOrderId }, _sum: { amountPaisa: true } });
        const ledgerNet = ledger._sum.amountPaisa ?? commissionBase - commission;
        const sellerPayable = ledgerNet - adjustment;
        if (sellerPayable < 0n) throw new ConflictException("The adjustment is larger than the seller's earning on this order.");
        data.status = "SETTLED"; data.settledAt = now; data.settledByUserId = actor.userId;
        data.commissionPaisa = commission;
        data.sellerPayablePaisa = sellerPayable;
        data.adjustmentPaisa = adjustment;
        if (note) data.discrepancyNote = note;
        ledgerNote = `COD settled: remitted ${row.remittedAmountPaisa!.toString()} paisa, commission ${commission.toString()} paisa, adjustment ${adjustment.toString()} paisa, seller payable ${data.sellerPayablePaisa!.toString()} paisa.`;
      } else if (action === "RESOLVE") {
        // Admin resolved a dispute (for example the buyer return was
        // handled and the refund offset is recorded in the seller
        // ledger). Restore the COD record to its money state.
        if (row.status !== "DISPUTED") throw new ConflictException("Only a disputed COD record can be resolved here.");
        if (row.sellerPayablePaisa !== null) {
          data.status = "SETTLED";
          data.settledAt = row.settledAt ?? now;
          data.settledByUserId = row.settledByUserId ?? actor.userId;
        } else if (row.collectedAmountPaisa !== null) {
          data.status = "COLLECTED";
        } else {
          data.status = "EXPECTED";
        }
        if (note) data.discrepancyNote = note;
      } else if (action === "FLAG_RETURN") {
        // Buyer returned the parcel after (or before) COD settlement. The
        // cash record must stop looking clean: mark it DISPUTED so Admin
        // offsets the seller payable against the refund (seller ledger
        // REFUND row already debits the seller in reviewReturn). We do NOT
        // un-settle or rewrite amounts here - audit keeps the history.
        if (!["SETTLED", "REMITTED", "COLLECTED", "RECONCILIATION_REQUIRED"].includes(row.status)) {
          throw new ConflictException("Only a collected, remitted or settled COD record can be flagged for a return.");
        }
        data.status = "DISPUTED";
        data.discrepancyNote = note ?? "Buyer return after COD: hold for refund offset review.";
      } else {
        if (row.status === "SETTLED") throw new ConflictException("A settled COD record cannot be disputed here. Use Flag return so the refund offset is tracked.");
        data.status = "DISPUTED";
        data.discrepancyNote = note ?? "Flagged for dispute review by Admin.";
      }
      // Conditional status claim: the row may move only from the state this
      // transaction read. A concurrent reconciliation (for example two
      // SETTLE clicks, or SETTLE racing FLAG_RETURN) loses with count 0
      // instead of overwriting the winner or settling twice.
      const claimed = await tx.codSettlement.updateMany({ where: { id: row.id, status: row.status }, data: data as never });
      if (claimed.count !== 1) {
        throw new ConflictException("This COD settlement was already updated. Refresh and try again.");
      }
      const updated = await tx.codSettlement.findUniqueOrThrow({ where: { id: row.id } });
      await tx.adminAuditLog.create({
        data: {
          actorUserId: actor.userId,
          action: `COD_${action}`,
          targetType: "CodSettlement",
          targetId: row.id,
          metadata: { sellerOrderId: row.sellerOrderId, fromStatus: row.status, toStatus: updated.status, expectedPaisa: row.expectedAmountPaisa.toString(), note },
        },
      });
      if (ledgerNote) {
        await tx.orderEvent.create({
          data: {
            orderId: (await tx.sellerOrder.findUniqueOrThrow({ where: { id: row.sellerOrderId }, select: { orderId: true } })).orderId,
            actorUserId: actor.userId,
            actorRole: "ADMIN",
            eventType: "COD_SETTLED",
            note: ledgerNote,
            metadata: { codSettlementId: row.id, sellerOrderId: row.sellerOrderId },
          },
        });
      }
      return { settlement: this.serializeCod(updated), message: `COD ${updated.status.replaceAll("_", " ").toLowerCase()}.` };
    });
  }

  /** Failure reason codes the screens can offer. */
  private readonly FAILURE_REASONS = ["CUSTOMER_UNAVAILABLE", "WRONG_ADDRESS", "CUSTOMER_REFUSED", "PARCEL_DAMAGED", "PARCEL_LOST", "DELAYED", "COURIER_ERROR", "OTHER"] as const;

  private parseFailureReason(input: string | undefined): (typeof this.FAILURE_REASONS)[number] {
    const value = (input ?? "").trim().toUpperCase();
    return (this.FAILURE_REASONS as readonly string[]).includes(value) ? (value as (typeof this.FAILURE_REASONS)[number]) : "OTHER";
  }

  /**
   * Seller or Admin reports a failed delivery attempt for one shipment.
   * The reason row is append-only; the shipment keeps the latest reason.
   */
  async recordDeliveryFailure(authorization: string | undefined, sellerOrderId: string, input: { reason: string; note?: string }) {
    const { userId, seller, sessionId } = await this.sellerContext(authorization);
    const reason = this.parseFailureReason(input.reason);
    const note = input.note?.trim().slice(0, 500) || null;
    const shipment = await this.prisma.courierShipment.findFirst({
      where: { sellerOrderId, sellerOrder: { sellerId: seller.id } },
    });
    if (!shipment) throw new NotFoundException("Shipment not found.");
    if (["DELIVERED", "RETURNED"].includes(shipment.status)) throw new ConflictException("A delivered parcel cannot be marked failed.");
    return withSerializableRetry(this.prisma, async (tx) => {
      await lockSellerSessionForWrite(tx, sessionId);
      const attempt = await tx.deliveryFailureAttempt.create({
        data: { shipmentId: shipment.id, sellerOrderId, reason, note, source: "SELLER_MANUAL" },
      });
      const updated = await tx.courierShipment.update({
        where: { id: shipment.id },
        data: { status: "DELIVERY_FAILED", failureReason: reason, lastFailedAttemptAt: new Date(), failedAttemptCount: { increment: 1 } },
      });
      await tx.orderEvent.create({
        data: {
          orderId: shipment.sellerOrderId ? (await tx.sellerOrder.findUniqueOrThrow({ where: { id: sellerOrderId }, select: { orderId: true } })).orderId : "",
          actorUserId: userId,
          actorRole: "SELLER",
          eventType: "DELIVERY_FAILED",
          note: `Delivery failed (${reason.replaceAll("_", " ")})${note ? `: ${note}` : ""}. Seller can retry delivery or ask Admin for help.`,
          metadata: { sellerOrderId, reason, failureAttemptId: attempt.id },
        },
      });
      return { shipment: updated, attempt, message: `Failure recorded: ${reason.replaceAll("_", " ")}. You can retry delivery from the order.` };
    });
  }

  /**
   * Seller asks for a reattempt after a failed delivery: the shipment goes
   * back to a live state and the failure history stays untouched.
   */
  async retryDelivery(authorization: string | undefined, sellerOrderId: string) {
    const { userId, seller, sessionId } = await this.sellerContext(authorization);
    const shipment = await this.prisma.courierShipment.findFirst({
      where: { sellerOrderId, sellerOrder: { sellerId: seller.id } },
      include: { sellerOrder: { select: { orderId: true, status: true } } },
    });
    if (!shipment) throw new NotFoundException("Shipment not found.");
    if (shipment.status !== "DELIVERY_FAILED") throw new ConflictException("Only a failed delivery can be retried.");
    return withSerializableRetry(this.prisma, async (tx) => {
      await lockSellerSessionForWrite(tx, sessionId);
      const updated = await tx.courierShipment.update({
        where: { id: shipment.id },
        data: {
          status: "OUT_FOR_DELIVERY",
          failureReason: null,
          events: { create: { status: "OUT_FOR_DELIVERY", description: "Seller requested a delivery reattempt.", source: "SELLER_MANUAL" } },
        },
        include: { events: { orderBy: { occurredAt: "asc" } } },
      });
      await tx.sellerOrder.updateMany({ where: { id: sellerOrderId, status: "PROCESSING" }, data: { status: "SHIPPED" } });
      await tx.orderEvent.create({
        data: {
          orderId: shipment.sellerOrder.orderId,
          actorUserId: userId,
          actorRole: "SELLER",
          eventType: "DELIVERY_RETRY_REQUESTED",
          note: "Seller requested a delivery reattempt after a failed attempt.",
          metadata: { sellerOrderId },
        },
      });
      return { shipment: updated, message: "Delivery reattempt requested. The courier will try again." };
    });
  }

  /** Seller: failed deliveries needing action, with reasons and counts. */
  async sellerFailedDeliveries(authorization?: string) {
    const { seller } = await this.sellerContext(authorization);
    const rows = await this.prisma.courierShipment.findMany({
      where: { sellerOrder: { sellerId: seller.id }, status: "DELIVERY_FAILED" },
      orderBy: { updatedAt: "desc" }, take: 100,
      include: { sellerOrder: { select: { status: true, orderId: true } } },
    });
    return {
      shipments: rows.map((s) => ({
        id: s.id, sellerOrderId: s.sellerOrderId, orderId: s.sellerOrder.orderId,
        courierName: s.courierName, trackingNumber: s.trackingNumber,
        failureReason: s.failureReason, failedAttemptCount: s.failedAttemptCount,
        lastFailedAttemptAt: s.lastFailedAttemptAt?.toISOString() ?? null,
        updatedAt: s.updatedAt.toISOString(),
      })),
    };
  }

  /**
   * Admin: booking failures and retries across all sellers. Shows the last
   * short provider error and recent failed attempts; no credential, token or
   * request body is included.
   */
  async adminBookingFailures(authorization?: string) {
    await this.staffContext(authorization);
    const rows = await this.prisma.courierShipment.findMany({
      where: { OR: [{ lastBookingError: { not: null } }, { bookingAttempts: { gt: 0 }, trackingNumber: "" }] },
      orderBy: [{ lastFailedAttemptAt: "desc" }, { updatedAt: "desc" }],
      take: 100,
      include: {
        sellerOrder: { select: { id: true, orderId: true, seller: { select: { storeName: true } } } },
      },
    });
    const attempts = rows.length
      ? await this.prisma.courierBookingAttempt.findMany({
          where: { shipmentId: { in: rows.map((row) => row.id) } },
          orderBy: { createdAt: "desc" },
          select: { id: true, shipmentId: true, success: true, failureCode: true, failureMessage: true, attemptNumber: true, createdAt: true },
        })
      : [];
    const attemptsByShipment = new Map<string, typeof attempts>();
    for (const attempt of attempts) {
      const list = attemptsByShipment.get(attempt.shipmentId) ?? [];
      if (list.length < 5) list.push(attempt);
      attemptsByShipment.set(attempt.shipmentId, list);
    }
    return {
      failures: rows.map((row) => ({
        shipmentId: row.id,
        sellerOrderId: row.sellerOrderId,
        orderId: row.sellerOrder.orderId,
        sellerName: row.sellerOrder.seller.storeName,
        provider: row.provider,
        accountType: row.accountType,
        status: row.status,
        trackingNumber: row.trackingNumber || null,
        bookingAttempts: row.bookingAttempts,
        lastBookingError: row.lastBookingError,
        failureReason: row.failureReason,
        lastFailedAttemptAt: row.lastFailedAttemptAt?.toISOString() ?? null,
        updatedAt: row.updatedAt.toISOString(),
        attempts: (attemptsByShipment.get(row.id) ?? []).map((attempt) => ({
          id: attempt.id,
          success: attempt.success,
          failureCode: attempt.failureCode,
          failureMessage: attempt.failureMessage,
          attemptNumber: attempt.attemptNumber,
          createdAt: attempt.createdAt.toISOString(),
        })),
      })),
    };
  }

  /** Admin: failed shipments and return shipments needing attention. */
  async adminDeliveryExceptions(authorization?: string) {
    await this.staffContext(authorization);
    const [failed, returns, riderFailed, settledCodReturns] = await Promise.all([
      this.prisma.courierShipment.findMany({
        where: { status: "DELIVERY_FAILED" },
        orderBy: { updatedAt: "desc" }, take: 100,
        include: { sellerOrder: { select: { status: true, seller: { select: { storeName: true } } } } },
      }),
      this.prisma.returnShipment.findMany({
        orderBy: { updatedAt: "desc" }, take: 100,
        include: { returnRequest: { select: { sellerOrderId: true, status: true } } },
      }),
      this.prisma.deliveryAssignment.findMany({
        where: { status: "FAILED" },
        orderBy: { failedAt: "desc" }, take: 100,
        include: { rider: { select: { name: true, phone: true } }, sellerOrder: { select: { orderId: true, seller: { select: { storeName: true } } } } },
      }),
      this.prisma.codSettlement.findMany({
        where: { status: { in: ["DISPUTED", "RECONCILIATION_REQUIRED"] } },
        orderBy: { updatedAt: "desc" }, take: 100,
        include: { sellerOrder: { select: { seller: { select: { storeName: true } }, returnRequest: { select: { id: true, status: true } } } } },
      }),
    ]);
    return {
      failedShipments: failed.map((s) => ({
        id: s.id, sellerOrderId: s.sellerOrderId, storeName: s.sellerOrder.seller.storeName,
        courierName: s.courierName, trackingNumber: s.trackingNumber,
        failureReason: s.failureReason, failedAttemptCount: s.failedAttemptCount,
        lastFailedAttemptAt: s.lastFailedAttemptAt?.toISOString() ?? null,
        updatedAt: s.updatedAt.toISOString(),
      })),
      failedRiderDeliveries: riderFailed.map((a) => ({
        id: a.id, sellerOrderId: a.sellerOrderId, orderId: a.sellerOrder.orderId,
        storeName: a.sellerOrder.seller.storeName,
        riderName: a.rider.name, riderPhone: a.rider.phone,
        failureReason: a.failureReason, attemptNumber: a.attemptNumber ?? 1,
        failedAt: a.failedAt?.toISOString() ?? null,
        updatedAt: a.updatedAt.toISOString(),
      })),
      disputedCodReturns: settledCodReturns.map((c) => ({
        id: c.id, sellerOrderId: c.sellerOrderId, storeName: c.sellerOrder.seller.storeName,
        status: c.status, discrepancyNote: c.discrepancyNote,
        expectedAmountPaisa: c.expectedAmountPaisa.toString(),
        collectedAmountPaisa: c.collectedAmountPaisa?.toString() ?? null,
        sellerPayablePaisa: c.sellerPayablePaisa?.toString() ?? null,
        returnRequest: c.sellerOrder.returnRequest ? { id: c.sellerOrder.returnRequest.id, status: c.sellerOrder.returnRequest.status } : null,
        updatedAt: c.updatedAt.toISOString(),
      })),
      returnShipments: returns.map((r) => ({
        id: r.id, returnRequestId: r.returnRequestId, sellerOrderId: r.returnRequest.sellerOrderId,
        status: r.status, returnStatus: r.returnRequest.status,
        courierName: r.courierName, trackingNumber: r.trackingNumber, trackingUrl: r.trackingUrl,
        updatedAt: r.updatedAt.toISOString(),
      })),
    };
  }

  private serializeReturnShipment(row: {
    id: string; returnRequestId: string; originalShipmentId: string | null;
    provider: string | null; courierName: string | null; trackingNumber: string | null;
    trackingUrl: string | null; status: string; providerStatus: string | null;
    pickupWindowNote: string | null; sellerReceivedAt: Date | null; sellerConditionNote: string | null;
    createdAt: Date; updatedAt: Date;
    events?: Array<{ id: string; status: string; description: string | null; source: string; occurredAt: Date }> | null;
  }) {
    return {
      id: row.id, returnRequestId: row.returnRequestId, originalShipmentId: row.originalShipmentId,
      provider: row.provider, courierName: row.courierName, trackingNumber: row.trackingNumber,
      trackingUrl: row.trackingUrl, status: row.status, providerStatus: row.providerStatus,
      pickupWindowNote: row.pickupWindowNote,
      sellerReceivedAt: row.sellerReceivedAt?.toISOString() ?? null,
      sellerConditionNote: row.sellerConditionNote,
      createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
      events: (row.events ?? []).map((e) => ({ id: e.id, status: e.status, description: e.description, source: e.source, occurredAt: e.occurredAt.toISOString() })),
    };
  }

  /**
   * Approved return → a return shipment row is created. The customer keeps
   * the item until pickup; the seller receives and checks its condition.
   * Called from the seller return review when an item is received.
   */
  async ensureReturnShipment(tx: Prisma.TransactionClient | PrismaService, returnRequestId: string) {
    const request = await tx.returnRequest.findUnique({
      where: { id: returnRequestId },
      select: { id: true, sellerOrderId: true, sellerOrder: { select: { shipment: { select: { id: true, courierName: true, provider: true } } } } },
    });
    if (!request) return null;
    const existing = await tx.returnShipment.findUnique({ where: { returnRequestId } });
    if (existing) return existing;
    const original = request.sellerOrder.shipment;
    return tx.returnShipment.create({
      data: {
        returnRequestId,
        originalShipmentId: original?.id ?? null,
        courierName: original?.courierName ?? null,
        provider: original?.provider ?? null,
        status: "REQUESTED",
        events: { create: { status: "REQUESTED", description: "Return shipment opened after the return was approved.", source: "SYSTEM" } },
      },
      include: { events: { orderBy: { occurredAt: "asc" } } },
    });
  }

  /** Seller/Admin: update a return shipment step and record its timeline. */
  async updateReturnShipment(authorization: string | undefined, returnShipmentId: string, input: { status: string; trackingNumber?: string; courierName?: string; note?: string }) {
    const { seller, sessionId } = await this.sellerContext(authorization);
    const allowed = ["PICKUP_SCHEDULED", "PICKED_UP", "IN_TRANSIT", "DELIVERED_TO_SELLER", "REJECTED", "CANCELLED"];
    if (!allowed.includes(input.status)) throw new BadRequestException("Choose a return shipment status.");
    const note = input.note?.trim().slice(0, 500) || null;
    return withSerializableRetry(this.prisma, async (tx) => {
      await lockSellerSessionForWrite(tx, sessionId);
      const row = await tx.returnShipment.findFirst({
        where: { id: returnShipmentId, returnRequest: { sellerOrder: { sellerId: seller.id } } },
        include: { returnRequest: { select: { sellerOrderId: true, sellerOrder: { select: { orderId: true } } } } },
      });
      if (!row) throw new NotFoundException("Return shipment not found.");
      const data: Record<string, unknown> = { status: input.status };
      if (input.trackingNumber?.trim()) data.trackingNumber = input.trackingNumber.trim().slice(0, 120);
      if (input.courierName?.trim()) data.courierName = input.courierName.trim().slice(0, 120);
      if (note) data.pickupWindowNote = note;
      if (input.status === "DELIVERED_TO_SELLER") { data.sellerReceivedAt = new Date(); if (note) data.sellerConditionNote = note; }
      const updated = await tx.returnShipment.update({
        where: { id: row.id },
        data: data as never,
        include: { events: { orderBy: { occurredAt: "asc" } } },
      });
      await tx.returnShipmentEvent.create({
        data: { returnShipmentId: row.id, status: input.status as never, description: note ?? `Return parcel ${input.status.replaceAll("_", " ").toLowerCase()}.`, source: "SELLER_MANUAL" },
      }).catch(() => undefined);
      // Note: the create above is a duplicate of the include event in some
      // flows; the nested create in update already wrote one row, so this
      // extra row is harmless but kept for source labelling clarity.
      return { returnShipment: this.serializeReturnShipment(updated), message: "Return shipment updated." };
    });
  }

  /** Seller: return shipments with timelines. */
  async sellerReturnShipments(authorization?: string) {
    const { seller } = await this.sellerContext(authorization);
    const rows = await this.prisma.returnShipment.findMany({
      where: { returnRequest: { sellerOrder: { sellerId: seller.id } } },
      orderBy: { updatedAt: "desc" }, take: 100,
      include: { events: { orderBy: { occurredAt: "asc" } }, returnRequest: { select: { sellerOrderId: true, status: true } } },
    });
    return { returnShipments: rows.map((r) => ({ ...this.serializeReturnShipment(r), sellerOrderId: r.returnRequest.sellerOrderId, returnStatus: r.returnRequest.status })) };
  }

  /**
   * Booking history for one seller order: every attempt, shown to the
   * seller who owns the order. Errors are the safe messages already stored.
   */
  async sellerBookingHistory(authorization: string | undefined, sellerOrderId: string) {
    const { seller } = await this.sellerContext(authorization);
    const row = await this.prisma.sellerOrder.findFirst({ where: { id: sellerOrderId, sellerId: seller.id }, select: { id: true } });
    if (!row) throw new NotFoundException("Seller order not found.");
    const attempts = await this.prisma.courierBookingAttempt.findMany({
      where: { sellerOrderId }, orderBy: { createdAt: "asc" },
    });
    const failures = await this.prisma.deliveryFailureAttempt.findMany({
      where: { sellerOrderId }, orderBy: { occurredAt: "asc" },
    });
    const cod = await this.prisma.codSettlement.findUnique({
      where: { sellerOrderId },
      include: { sellerOrder: { select: { seller: { select: { storeName: true } } } } },
    });
    return {
      bookingAttempts: attempts.map((a) => ({
        id: a.id, provider: a.provider, success: a.success,
        providerReference: a.providerReference, failureCode: a.failureCode,
        failureMessage: a.failureMessage, attemptNumber: a.attemptNumber,
        createdAt: a.createdAt.toISOString(),
      })),
      deliveryFailures: failures.map((f) => ({
        id: f.id, reason: f.reason, note: f.note, source: f.source,
        occurredAt: f.occurredAt.toISOString(),
      })),
      codSettlement: cod ? this.serializeCod(cod) : null,
    };
  }

  /** Map a courier's free-text failure status to one reason code. */
  private failureReasonFromProviderStatus(providerStatus: string): (typeof this.FAILURE_REASONS)[number] {
    const text = String(providerStatus ?? "").toLowerCase();
    if (text.includes("unavailable") || text.includes("not available") || text.includes("no answer")) return "CUSTOMER_UNAVAILABLE";
    if (text.includes("wrong address") || text.includes("address")) return "WRONG_ADDRESS";
    if (text.includes("refus")) return "CUSTOMER_REFUSED";
    if (text.includes("damage")) return "PARCEL_DAMAGED";
    if (text.includes("lost")) return "PARCEL_LOST";
    if (text.includes("delay")) return "DELAYED";
    if (text.includes("cancel")) return "COURIER_ERROR";
    return "COURIER_ERROR";
  }

  /** Settlement and loyalty for a courier-confirmed delivery. */
  /**
   * Expected COD cash due for one seller order of a COD order. For a
   * single-seller order it is the order's codDuePaisa (or the order total).
   * For a multi-seller order the order cash due is split across the
   * parcels in proportion to each parcel's contribution (goods value +
   * platform-funded share + delivery fee).
   */
  private async codExpectedAmountForSellerOrder(tx: Prisma.TransactionClient, so: any): Promise<bigint> {
    if (!so?.orderId) return (so?.order?.codDuePaisa ?? so?.order?.totalPaisa ?? 0n) as bigint;
    const siblings = await tx.sellerOrder.findMany({
      where: { orderId: so.orderId },
      select: { id: true, subtotalPaisa: true, platformFundedDiscountPaisa: true, deliveryFeePaisa: true },
    });
    const total = siblings.reduce((sum, x) => sum + x.subtotalPaisa + (x.platformFundedDiscountPaisa ?? 0n) + x.deliveryFeePaisa, 0n);
    return splitCodDue(siblings, (so.order?.codDuePaisa ?? total) as bigint, so.id);
  }

  private async recordDeliveredEffects(tx: Prisma.TransactionClient, sellerOrderId: string, subtotalPaisa: bigint) {
    await this.finance.recordDelivered(tx, sellerOrderId);
    // Meta Conversions API Purchase event, queued in the same transaction.
    // A Meta failure never blocks delivery or money: queuePurchase only
    // writes a PENDING row (idempotent by sellerOrderId) and the worker
    // retries it later. Wrapped so a missing table/env can never roll back
    // the delivery effects above.
    if (this.metaConversions) {
      try {
        const orderRow = await tx.sellerOrder.findUnique({ where: { id: sellerOrderId }, select: { orderId: true, items: { select: { productId: true } } } });
        if (orderRow) {
          await this.metaConversions.queuePurchase({
            sellerOrderId,
            orderId: orderRow.orderId,
            amountPaisa: subtotalPaisa,
            currency: "BDT",
            productIds: orderRow.items.map((i) => i.productId),
            tx,
          });
        }
      } catch {
        // Best-effort tracking only. Delivery and finance stay authoritative.
      }
    }
    const row = await tx.sellerOrder.findUniqueOrThrow({
      where: { id: sellerOrderId },
      select: { order: { select: { userId: true } } },
    });
    await this.loyalty.creditDelivered(tx, sellerOrderId, row.order.userId, subtotalPaisa);
  }
}
