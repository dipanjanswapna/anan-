import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../../database/prisma.service";
import { DeliveryService } from "../delivery.service";
import { CourierPermissionsService } from "../courier-permissions.service";
import { decryptCredentials } from "../seller-courier-crypto";
import { adminWriteTx, recheckAdminWrite, recheckSellerWrite, sellerWriteTx } from "../session-guard";
import { RedxHttp } from "./redx-http";
import { normalizeRedxEnvironment, parseRedxStoreRows, parseRedxTrack, validateRedxStoreInput } from "./redx-rules";
import { mapProviderStatus, redxParcelChargePaisa, redxParcelStatus } from "../courier-client";

type ResolvedRedx = { token: string; environment: string; accountType: "SELLER" | "PLATFORM" };

/**
 * RedX pickup-store management for sellers and Admin.
 *
 * Credential rule: the seller's own connected RedX token first; if the
 * seller has none, the ANAN platform (central/env) account — and the
 * response always labels which account was used. When Admin switches
 * seller own-integration OFF, seller store create/manage is refused
 * (backend, not just hidden UI); Admin platform stores keep working and
 * in-flight parcels keep tracking. Tokens are never returned or logged.
 */
@Injectable()
export class RedxStoresService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly delivery: DeliveryService,
    private readonly permissions: CourierPermissionsService,
    private readonly http: RedxHttp,
  ) {}

  private fieldError(errors: Array<{ field: string; messageEn: string; messageBn: string }>) {
    return new BadRequestException({ code: "VALIDATION", message: errors[0]?.messageEn ?? "Check the highlighted fields.", fieldErrors: errors });
  }

  private async platformCredentials(): Promise<ResolvedRedx | null> {
    const central = await this.prisma.courierAccount.findFirst({
      where: { provider: "REDX", isCentral: true, isActive: true },
      select: { credentialsEncrypted: true, environment: true },
    }).catch(() => null);
    if (central?.credentialsEncrypted) {
      const creds = decryptCredentials(central.credentialsEncrypted);
      if (creds.REDX_API_KEY) {
        return { token: creds.REDX_API_KEY, environment: normalizeRedxEnvironment(creds.REDX_ENVIRONMENT ?? central.environment) ?? "production", accountType: "PLATFORM" };
      }
    }
    const envToken = (process.env.REDX_API_KEY ?? "").trim();
    if (envToken) {
      return { token: envToken, environment: normalizeRedxEnvironment(process.env.REDX_ENVIRONMENT) ?? "production", accountType: "PLATFORM" };
    }
    return null;
  }

  private async sellerCredentials(sellerId: string): Promise<ResolvedRedx | null> {
    const account = await this.prisma.sellerCourierAccount.findUnique({
      where: { sellerId_provider: { sellerId, provider: "REDX" } },
      select: { credentialsEncrypted: true, isActive: true },
    }).catch(() => null);
    if (!account?.isActive || !account.credentialsEncrypted) return null;
    const creds = decryptCredentials(account.credentialsEncrypted);
    if (!creds.REDX_API_KEY) return null;
    return { token: creds.REDX_API_KEY, environment: normalizeRedxEnvironment(creds.REDX_ENVIRONMENT) ?? "production", accountType: "SELLER" };
  }

  private async resolveForSeller(sellerId: string): Promise<ResolvedRedx> {
    const own = await this.sellerCredentials(sellerId);
    if (own) return own;
    const platform = await this.platformCredentials();
    if (platform) return platform;
    throw new BadRequestException({
      code: "REDX_NOT_CONNECTED",
      message: "No RedX account is available: connect your own RedX token, or ask ANAN Admin to configure the platform RedX account.",
    });
  }

  private serializeStore(row: any) {
    return {
      id: row.id, sellerId: row.sellerId, redxStoreId: row.redxStoreId,
      name: row.name, phone: row.phone, address: row.address,
      areaId: row.areaId, areaName: row.areaName,
      accountType: row.accountType, environment: row.environment,
      isDefault: row.isDefault,
      accountLabelEn: row.accountType === "SELLER" ? "Your RedX account" : "ANAN platform RedX account",
      accountLabelBn: row.accountType === "SELLER" ? "আপনার RedX অ্যাকাউন্ট" : "ANAN প্ল্যাটফর্ম RedX অ্যাকাউন্ট",
      createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
    };
  }

  // ------------------------------------------------------------ seller

  async sellerAreas(authorization: string | undefined, filter?: { postCode?: string; districtName?: string }) {
    const { seller, sessionId } = await this.delivery.sellerContext(authorization);
    await this.permissions.assertOwnIntegration(seller.id);
    const resolved = await this.resolveForSeller(seller.id);
    await recheckSellerWrite(this.prisma, sessionId);
    const result = await this.http.areas(resolved.environment, resolved.token, filter);
    if (!result.ok) throw new BadRequestException(result.message ?? "RedX area search failed.");
    const rows = Array.isArray(result.data?.areas) ? result.data.areas : [];
    const areas = rows.map((row: any) => ({
      id: Number(row.id ?? 0), name: String(row.name ?? ""),
      postCode: typeof row.post_code === "number" ? row.post_code : null,
      divisionName: typeof row.division_name === "string" ? row.division_name : null,
      districtName: typeof row.district_name === "string" ? row.district_name : null,
    })).filter((row: any) => row.id > 0 && row.name);
    return { areas, count: areas.length, accountType: resolved.accountType, environment: resolved.environment };
  }

  async sellerStores(authorization?: string) {
    const { seller } = await this.delivery.sellerContext(authorization);
    const own = await this.permissions.ownIntegrationEnabled(seller.id);
    if (!own.enabled) return { stores: [], ownIntegrationEnabled: false, message: "Seller own delivery integration is switched off by ANAN Admin. Saved RedX stores are preserved." };
    const rows = await this.prisma.sellerRedxPickupStore.findMany({
      where: { sellerId: seller.id }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    });
    const resolved = await this.resolveForSeller(seller.id).catch(() => null);
    return {
      stores: rows.map((row) => this.serializeStore(row)),
      ownIntegrationEnabled: true,
      accountType: resolved?.accountType ?? null,
      environment: resolved?.environment ?? null,
    };
  }

  /** Live list from RedX (GET /pickup/stores) + saved mapping merged. */
  async sellerLiveStores(authorization?: string) {
    const { seller, sessionId } = await this.delivery.sellerContext(authorization);
    await this.permissions.assertOwnIntegration(seller.id);
    const resolved = await this.resolveForSeller(seller.id);
    await recheckSellerWrite(this.prisma, sessionId);
    const result = await this.http.listPickupStores(resolved.environment, resolved.token);
    if (!result.ok) throw new BadRequestException(result.message ?? "RedX pickup store list failed.");
    const live = parseRedxStoreRows(result.data?.pickup_stores ?? result.data);
    return { liveStores: live, accountType: resolved.accountType, environment: resolved.environment };
  }

  async sellerCreateStore(
    authorization: string | undefined,
    input: { name?: string; phone?: string; address?: string; areaId?: number; areaName?: string; setDefault?: boolean },
  ) {
    const { seller, sessionId } = await this.delivery.sellerContext(authorization);
    await this.permissions.assertOwnIntegration(seller.id);
    const errors = validateRedxStoreInput(input);
    if (errors.length) throw this.fieldError(errors);
    const resolved = await this.resolveForSeller(seller.id);
    await recheckSellerWrite(this.prisma, sessionId);
    const result = await this.http.createPickupStore(resolved.environment, resolved.token, {
      name: input.name!.trim(), phone: input.phone!.trim(), address: input.address!.trim(), areaId: input.areaId!,
    });
    if (!result.ok) throw new BadRequestException(result.message ?? "RedX could not create the pickup store.");
    const createdId = Number(result.data?.id ?? result.data?.pickup_store?.id ?? 0);
    if (!createdId) throw new BadRequestException("RedX did not return the new pickup store ID. Check RedX panel before retrying — the store may already exist.");
    const store = await sellerWriteTx(this.prisma, sessionId, async (tx) => {
      const existingCount = await tx.sellerRedxPickupStore.count({ where: { sellerId: seller.id } });
      const makeDefault = input.setDefault ?? existingCount === 0;
      if (makeDefault) await tx.sellerRedxPickupStore.updateMany({ where: { sellerId: seller.id }, data: { isDefault: false } });
      return tx.sellerRedxPickupStore.upsert({
        where: { sellerId_redxStoreId_accountType: { sellerId: seller.id, redxStoreId: String(createdId), accountType: resolved.accountType } },
        create: {
          sellerId: seller.id, redxStoreId: String(createdId),
          name: input.name!.trim().slice(0, 120), phone: input.phone!.trim().slice(0, 30),
          address: input.address!.trim().slice(0, 300), areaId: input.areaId!, areaName: input.areaName?.trim().slice(0, 120) || null,
          accountType: resolved.accountType, environment: resolved.environment, isDefault: makeDefault,
        },
        update: { name: input.name!.trim().slice(0, 120), isDefault: makeDefault },
      });
    });
    return {
      store: this.serializeStore(store),
      message: resolved.accountType === "SELLER"
        ? `Pickup store created on your RedX account (ID ${createdId}).`
        : `Pickup store created on the ANAN platform RedX account (ID ${createdId}) because your own RedX account is not connected.`,
    };
  }

  async sellerStoreInfo(authorization: string | undefined, id: string) {
    const { seller, sessionId } = await this.delivery.sellerContext(authorization);
    await this.permissions.assertOwnIntegration(seller.id);
    const row = await this.prisma.sellerRedxPickupStore.findFirst({ where: { id, sellerId: seller.id } });
    if (!row) throw new NotFoundException("RedX pickup store not found.");
    const resolved = row.accountType === "SELLER"
      ? await this.sellerCredentials(seller.id)
      : await this.platformCredentials();
    if (!resolved) return { store: this.serializeStore(row), live: null, message: "Saved mapping shown; the RedX account for this store is not currently connected." };
    await recheckSellerWrite(this.prisma, sessionId);
    const result = await this.http.pickupStoreInfo(resolved.environment, resolved.token, row.redxStoreId);
    return { store: this.serializeStore(row), live: result.ok ? result.data : null, message: result.ok ? null : result.message };
  }

  async sellerSetDefaultStore(authorization: string | undefined, id: string) {
    const { seller, sessionId } = await this.delivery.sellerContext(authorization);
    await this.permissions.assertOwnIntegration(seller.id);
    const row = await this.prisma.sellerRedxPickupStore.findFirst({ where: { id, sellerId: seller.id } });
    if (!row) throw new NotFoundException("RedX pickup store not found.");
    await sellerWriteTx(this.prisma, sessionId, async (tx) => {
      await tx.sellerRedxPickupStore.updateMany({ where: { sellerId: seller.id }, data: { isDefault: false } });
      await tx.sellerRedxPickupStore.update({ where: { id }, data: { isDefault: true } });
    });
    return { message: `"${row.name}" is now your default RedX pickup store. New RedX bookings send pickup_store_id ${row.redxStoreId}.` };
  }

  async sellerChargeQuote(authorization: string | undefined, input: { deliveryAreaId: number; pickupAreaId: number; codAmountPaisa: string; weightGrams?: number }) {
    const { seller, sessionId } = await this.delivery.sellerContext(authorization);
    await this.permissions.assertOwnIntegration(seller.id);
    if (!input.deliveryAreaId || !input.pickupAreaId) throw this.fieldError([{ field: "deliveryAreaId", messageEn: "Pick delivery and pickup areas.", messageBn: "ডেলিভারি ও পিকআপ এলাকা বেছে নিন।" }]);
    const resolved = await this.resolveForSeller(seller.id);
    await recheckSellerWrite(this.prisma, sessionId);
    const result = await this.http.chargeCalculator(resolved.environment, resolved.token, {
      deliveryAreaId: input.deliveryAreaId, pickupAreaId: input.pickupAreaId,
      codAmountPaisa: /^\d+$/.test(input.codAmountPaisa ?? "") ? BigInt(input.codAmountPaisa) : 0n,
      weightGrams: input.weightGrams,
    });
    if (!result.ok) throw new BadRequestException(result.message ?? "RedX charge calculator failed.");
    const delivery = result.data?.deliveryCharge ?? result.data?.delivery_charge;
    const cod = result.data?.codCharge ?? result.data?.cod_charge ?? 0;
    const toPaisa = (v: unknown) => BigInt(Math.round(Number(v ?? 0) * 100));
    return {
      deliveryChargePaisa: toPaisa(delivery).toString(),
      codChargePaisa: toPaisa(cod).toString(),
      totalPaisa: (toPaisa(delivery) + toPaisa(cod)).toString(),
      accountType: resolved.accountType,
    };
  }

  // ------------------------------------------------- parcel track/info/update

  private async sellerRedxShipment(authorization: string | undefined, sellerOrderId: string) {
    const { seller, sessionId } = await this.delivery.sellerContext(authorization);
    const shipment = await this.prisma.courierShipment.findFirst({
      where: { sellerOrderId, sellerOrder: { sellerId: seller.id } },
      select: { id: true, provider: true, consignmentId: true, trackingNumber: true, status: true, accountType: true },
    });
    if (!shipment) throw new NotFoundException("Shipment not found.");
    if (shipment.provider !== "REDX") throw new ConflictException("This parcel is not booked with RedX.");
    const trackingId = shipment.consignmentId ?? shipment.trackingNumber;
    if (!trackingId) throw new ConflictException("This RedX parcel has no tracking ID yet.");
    const resolved = shipment.accountType === "SELLER"
      ? (await this.sellerCredentials(seller.id)) ?? (await this.platformCredentials())
      : (await this.platformCredentials()) ?? (await this.sellerCredentials(seller.id));
    if (!resolved) throw new BadRequestException("RedX account is not connected, so live parcel data cannot be read. Saved tracking still shows.");
    return { seller, sessionId, shipment, trackingId, resolved };
  }

  async sellerParcelTrack(authorization: string | undefined, sellerOrderId: string) {
    const { sessionId, shipment, trackingId, resolved } = await this.sellerRedxShipment(authorization, sellerOrderId);
    await recheckSellerWrite(this.prisma, sessionId);
    const [track, info] = await Promise.all([
      this.http.trackParcel(resolved.environment, resolved.token, trackingId),
      this.http.parcelInfo(resolved.environment, resolved.token, trackingId),
    ]);
    const events = track.ok ? parseRedxTrack(track.data) : [];
    const status = info.ok ? redxParcelStatus(info.data) : "";
    const charge = info.ok ? redxParcelChargePaisa(info.data) : null;
    if (status) {
      await this.delivery.applyStatusUpdate(shipment.id, mapProviderStatus("REDX", status), "COURIER_STATUS_REFRESHED", { sellerSessionId: sessionId }).catch(() => undefined);
    }
    if (charge !== null) {
      await sellerWriteTx(this.prisma, sessionId, (tx) => tx.courierShipment.update({
        where: { id: shipment.id }, data: { actualCourierChargePaisa: charge, deliveryChargePaisa: charge },
      })).catch(() => undefined);
    }
    return {
      trackingId, status: status || shipment.status, events,
      courierActualChargePaisa: charge?.toString() ?? null,
      accountType: resolved.accountType,
      message: track.ok || info.ok ? null : (track.message ?? info.message),
    };
  }

  /** PATCH /parcels update/cancel for the seller's own RedX parcel. */
  async sellerParcelUpdate(
    authorization: string | undefined, sellerOrderId: string,
    input: { action: string; cashCollectionAmountPaisa?: string; customerAddress?: string; reason?: string },
  ) {
    const { seller, sessionId, shipment, trackingId, resolved } = await this.sellerRedxShipment(authorization, sellerOrderId);
    void seller;
    if (!["UPDATE", "CANCEL"].includes(input.action)) throw this.fieldError([{ field: "action", messageEn: "Choose update or cancel.", messageBn: "আপডেট নাকি বাতিল বেছে নিন।" }]);
    const body: Record<string, unknown> = { tracking_id: trackingId };
    if (input.action === "CANCEL") {
      body.status = "cancelled";
      if (input.reason?.trim()) body.cancellation_reason = input.reason.trim().slice(0, 300);
    } else {
      if (input.cashCollectionAmountPaisa !== undefined) {
        if (!/^\d{1,12}$/.test(input.cashCollectionAmountPaisa)) throw this.fieldError([{ field: "cashCollectionAmountPaisa", messageEn: "Enter cash collection in paisa.", messageBn: "ক্যাশ কালেকশন পয়সায় লিখুন।" }]);
        body.cash_collection_amount = String(Math.round(Number(input.cashCollectionAmountPaisa) / 100));
      }
      if (input.customerAddress?.trim()) body.customer_address = input.customerAddress.trim().slice(0, 500);
      if (Object.keys(body).length === 1) throw this.fieldError([{ field: "cashCollectionAmountPaisa", messageEn: "Change the cash collection amount or address first.", messageBn: "আগে ক্যাশ কালেকশন বা ঠিকানা বদলান।" }]);
    }
    await recheckSellerWrite(this.prisma, sessionId);
    const result = await this.http.updateParcel(resolved.environment, resolved.token, body);
    if (!result.ok) throw new BadRequestException(result.message ?? "RedX parcel update failed.");
    if (input.action === "CANCEL") {
      await this.delivery.applyStatusUpdate(shipment.id, mapProviderStatus("REDX", "cancelled", input.reason?.trim() || "Cancelled via RedX PATCH /parcels."), "SELLER_MANUAL", { sellerSessionId: sessionId }).catch(() => undefined);
      await sellerWriteTx(this.prisma, sessionId, (tx) => tx.courierShipment.update({
        where: { id: shipment.id }, data: { cancelledAt: new Date() },
      })).catch(() => undefined);
    }
    return { message: input.action === "CANCEL" ? "RedX parcel cancelled." : "RedX parcel updated.", accountType: resolved.accountType };
  }

  // ------------------------------------------------------------- admin

  async adminStores(authorization?: string) {
    await this.delivery.staffActor(authorization);
    const [sellerStores, platform] = await Promise.all([
      this.prisma.sellerRedxPickupStore.findMany({
        orderBy: { createdAt: "desc" }, take: 200,
        include: { seller: { select: { storeName: true } } },
      }),
      this.platformCredentials(),
    ]);
    let livePlatformStores: unknown[] = [];
    let platformMessage: string | null = null;
    if (platform) {
      const result = await this.http.listPickupStores(platform.environment, platform.token);
      if (result.ok) livePlatformStores = parseRedxStoreRows(result.data?.pickup_stores ?? result.data);
      else platformMessage = result.message;
    } else {
      platformMessage = "Platform RedX account is not configured (central account or REDX_API_KEY env).";
    }
    return {
      platformConfigured: Boolean(platform),
      platformEnvironment: platform?.environment ?? null,
      platformMessage,
      livePlatformStores,
      sellerStores: sellerStores.map((row) => ({ ...this.serializeStore(row), storeName: row.seller.storeName })),
    };
  }

  async adminCreatePlatformStore(
    authorization: string | undefined,
    input: { name?: string; phone?: string; address?: string; areaId?: number },
  ) {
    const actor = await this.delivery.staffActor(authorization);
    const errors = validateRedxStoreInput(input);
    if (errors.length) throw this.fieldError(errors);
    const platform = await this.platformCredentials();
    if (!platform) throw new BadRequestException("Configure the platform RedX account first (Admin → Delivery → RedX, or REDX_API_KEY env).");
    await recheckAdminWrite(this.prisma, actor);
    const result = await this.http.createPickupStore(platform.environment, platform.token, {
      name: input.name!.trim(), phone: input.phone!.trim(), address: input.address!.trim(), areaId: input.areaId!,
    });
    if (!result.ok) throw new BadRequestException(result.message ?? "RedX could not create the platform pickup store.");
    const createdId = Number(result.data?.id ?? result.data?.pickup_store?.id ?? 0);
    if (!createdId) throw new BadRequestException("RedX did not return the new pickup store ID.");
    await adminWriteTx(this.prisma, actor, async (tx) => {
      await tx.adminAuditLog.create({
        data: { actorUserId: actor.userId, action: "REDX_PLATFORM_PICKUP_STORE_CREATED", targetType: "RedxStore", targetId: String(createdId), metadata: { name: input.name!.trim().slice(0, 120), areaId: input.areaId } },
      });
    });
    return { store: { redxStoreId: String(createdId), name: input.name!.trim() }, message: `Platform RedX pickup store created (ID ${createdId}).` };
  }

  async adminAreas(authorization: string | undefined, filter?: { postCode?: string; districtName?: string }) {
    await this.delivery.staffActor(authorization);
    const platform = await this.platformCredentials();
    if (!platform) throw new BadRequestException("Configure the platform RedX account first.");
    const result = await this.http.areas(platform.environment, platform.token, filter);
    if (!result.ok) throw new BadRequestException(result.message ?? "RedX area search failed.");
    const rows = Array.isArray(result.data?.areas) ? result.data.areas : [];
    return {
      areas: rows.map((row: any) => ({ id: Number(row.id ?? 0), name: String(row.name ?? ""), postCode: row.post_code ?? null, districtName: row.district_name ?? null }))
        .filter((row: any) => row.id > 0 && row.name),
    };
  }
}
