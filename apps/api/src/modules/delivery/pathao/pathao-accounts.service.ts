import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { PrismaService } from "../../../database/prisma.service";
import { adminWriteTx, guardedLogWrite, recheckAdminWrite, type AdminWriteActor } from "../session-guard";
import { decryptCredentials, encryptCredentials } from "../seller-courier-crypto";
import { PathaoHttp, type PathaoStoreRow } from "./pathao-http";
import { PathaoTokenService, centralScopeKey, type TokenScope } from "./pathao-token.service";
import {
  buildPathaoStorePayload,
  missingPathaoFields,
  pathaoBaseUrl,
  savedPathaoFields,
  storeApprovalFromEvidence,
  type PathaoStoreApprovalState,
} from "./pathao-rules";

/**
 * ANAN-owned (central) Pathao account management.
 *
 * What this owns:
 * - the one central Pathao account row per provider, with encrypted credentials;
 * - a connection test that proves the credentials by reading `GET /v2/stores`;
 * - a store list sync that stores provider evidence and never guesses approval;
 * - token health and a manual "refresh now" for the Admin;
 * - a small API health log with no request body and no secret.
 *
 * Booking: `DeliveryService.bookDelivery` uses this row (its token scope and
 * its approved store) when the account resolver picks the CENTRAL account.
 * A seller-owned Pathao account keeps its own SELLER token scope.
 */

export type CentralAccountView = {
  id: string;
  provider: "PATHAO";
  name: string;
  environment: string;
  isActive: boolean;
  isDefault: boolean;
  hasCredentials: boolean;
  savedFields: string[];
  lastTestedAt: string | null;
  lastTestError: string | null;
  createdAt: string;
  updatedAt: string;
  token: Awaited<ReturnType<PathaoTokenService["state"]>>;
  storeCounts: { total: number; approved: number; waiting: number };
};

type AccountRow = {
  id: string;
  provider: string;
  name: string;
  isActive: boolean;
  isDefault: boolean;
  environment: string;
  credentialsEncrypted: string;
  encryptedFields: string;
  lastTestedAt: Date | null;
  lastTestError: string | null;
  createdAt: Date;
  updatedAt: Date;
};

@Injectable()
export class PathaoAccountsService {
  private readonly logger = new Logger(PathaoAccountsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly http: PathaoHttp,
    private readonly tokens: PathaoTokenService,
  ) {}

  private scope(row: AccountRow): TokenScope {
    return {
      accountKey: centralScopeKey(row.id),
      accountId: row.id,
      environment: row.environment,
      credentialsEncrypted: row.credentialsEncrypted,
    };
  }

  private async requireRow(id: string): Promise<AccountRow> {
    const row = await this.prisma.courierAccount.findFirst({ where: { id, provider: "PATHAO", isCentral: true } });
    if (!row) throw new NotFoundException("That Pathao account does not exist.");
    return row as AccountRow;
  }

  private async view(row: AccountRow): Promise<CentralAccountView> {
    const [token, total, approved, waiting] = await Promise.all([
      this.tokens.state(this.scope(row)),
      this.prisma.pathaoStore.count({ where: { accountId: row.id } }),
      this.prisma.pathaoStore.count({ where: { accountId: row.id, approvalState: "APPROVED" } }),
      this.prisma.pathaoStore.count({
        where: { accountId: row.id, approvalState: { in: ["SUBMITTED", "PENDING_PROVIDER_APPROVAL"] } },
      }),
    ]);
    return {
      id: row.id,
      provider: "PATHAO",
      name: row.name,
      environment: row.environment,
      isActive: row.isActive,
      isDefault: row.isDefault,
      hasCredentials: Boolean(row.credentialsEncrypted),
      savedFields: savedPathaoFields(row.encryptedFields),
      lastTestedAt: row.lastTestedAt?.toISOString() ?? null,
      lastTestError: row.lastTestError,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      token,
      storeCounts: { total, approved, waiting },
    };
  }

  /** Everything the Admin Pathao screen needs. No credential value is included. */
  async list() {
    const rows = (await this.prisma.courierAccount.findMany({
      where: { provider: "PATHAO", isCentral: true },
      orderBy: { createdAt: "asc" },
    })) as AccountRow[];
    return { accounts: await Promise.all(rows.map((row) => this.view(row))) };
  }

  async create(actor: AdminWriteActor, input: Record<string, string | boolean | undefined>) {
    const missing = missingPathaoFields(input);
    if (missing.length) {
      throw new BadRequestException(`Enter all four Pathao merchant fields: ${missing.join(", ")}.`);
    }
    const existing = await this.prisma.courierAccount.findFirst({ where: { provider: "PATHAO", isCentral: true } });
    if (existing) {
      throw new ConflictException("A central Pathao account already exists. Edit it instead of adding a second one.");
    }
    const environment = String(input.environment ?? "production") === "sandbox" ? "sandbox" : "production";
    const { encrypted, fields } = encryptCredentials({
      PATHAO_API_KEY: String(input.PATHAO_API_KEY ?? ""),
      PATHAO_API_SECRET: String(input.PATHAO_API_SECRET ?? ""),
      PATHAO_USERNAME: String(input.PATHAO_USERNAME ?? ""),
      PATHAO_PASSWORD: String(input.PATHAO_PASSWORD ?? ""),
    });
    const row = await adminWriteTx(this.prisma, actor, async (tx) => {
      const created = await tx.courierAccount.create({
        data: {
          provider: "PATHAO",
          name: String(input.name ?? "ANAN Pathao").trim(),
          isCentral: true,
          environment,
          credentialsEncrypted: encrypted,
          encryptedFields: fields.join(","),
          isDefault: input.isDefault === true,
          createdByUserId: actor.userId,
        },
      });
      await tx.adminAuditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "COURIER_ACCOUNT_CREATED",
          targetType: "CourierAccount",
          targetId: created.id,
          metadata: { provider: "PATHAO", environment, savedFields: fields },
        },
      });
      return created;
    });
    return {
      account: await this.view(row as AccountRow),
      message: "Pathao account saved. Run a connection test to prove the credentials.",
    };
  }

  async update(actor: AdminWriteActor, id: string, input: { name?: string; environment?: string; isActive?: boolean; isDefault?: boolean }) {
    const row = await this.requireRow(id);
    const updated = await adminWriteTx(this.prisma, actor, async (tx) => {
      const saved = await tx.courierAccount.update({
      where: { id: row.id },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.environment !== undefined ? { environment: input.environment === "sandbox" ? "sandbox" : "production" } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
      },
    });
      await tx.adminAuditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "COURIER_ACCOUNT_UPDATED",
          targetType: "CourierAccount",
          targetId: row.id,
          metadata: { provider: "PATHAO", fields: Object.keys(input) },
        },
      });
      return saved;
    });
    return { account: await this.view(updated as AccountRow), message: "Pathao account updated." };
  }

  /**
   * Prove the credentials: get a token, then read the store list. Reading the
   * store list books nothing, so a test can never create a parcel.
   */
  async test(actor: AdminWriteActor, id: string) {
    const row = await this.requireRow(id);
    const started = Date.now();
    await recheckAdminWrite(this.prisma, actor);
    try {
      const { token } = await this.tokens.accessToken(this.scope(row), { kind: "admin", sessionId: actor.sessionId });
      const result = await this.http.stores(pathaoBaseUrl(row.environment), token);
      const latencyMs = Date.now() - started;
      await adminWriteTx(this.prisma, actor, async (tx) => {
        await tx.courierAccount.update({
          where: { id: row.id },
          data: {
            lastTestedAt: new Date(),
            lastTestError: result.ok ? null : result.message,
          },
        });
        await tx.adminAuditLog.create({
          data: {
            actorUserId: actor.userId,
            action: "COURIER_ACCOUNT_TESTED",
            targetType: "CourierAccount",
            targetId: row.id,
            metadata: { provider: "PATHAO", ok: result.ok, statusCode: result.statusCode },
          },
        });
      });
      await this.logHealth(actor, {
        accountId: row.id,
        action: "ACCOUNT_TEST",
        ok: result.ok,
        statusCode: result.statusCode,
        latencyMs,
        errorCode: result.ok ? null : "PATHAO_TEST_FAILED",
        message: result.message,
      });
      const fresh = await this.requireRow(row.id);
      return {
        ok: result.ok,
        statusCode: result.statusCode,
        message: result.ok
          ? "Pathao accepted the credentials and returned the store list."
          : `Pathao refused the test: ${result.message ?? "no reason given"}`,
        account: await this.view(fresh),
      };
    } catch (error) {
      if (error instanceof UnauthorizedException || error instanceof ForbiddenException) throw error;
      const message = error instanceof Error ? error.message.slice(0, 300) : "Pathao test failed.";
      await adminWriteTx(this.prisma, actor, (tx) =>
        tx.courierAccount.update({ where: { id: row.id }, data: { lastTestedAt: new Date(), lastTestError: message } }),
      );
      await this.logHealth(actor, {
        accountId: row.id,
        action: "ACCOUNT_TEST",
        ok: false,
        statusCode: 0,
        latencyMs: Date.now() - started,
        errorCode: "PATHAO_TOKEN_FAILED",
        message,
      });
      throw error;
    }
  }

  /** Force a token rotation, for a token that is stuck or near expiry. */
  async refresh(actor: AdminWriteActor, id: string) {
    const row = await this.requireRow(id);
    // Deleting the stored expiry makes the token service refresh or sign in.
    await adminWriteTx(this.prisma, actor, (tx) =>
      tx.pathaoToken.updateMany({
        where: { accountKey: centralScopeKey(row.id) },
        data: { expiresAt: new Date(Date.now() - 1000) },
      }),
    );
    await recheckAdminWrite(this.prisma, actor);
    const { health } = await this.tokens.accessToken(this.scope(row), { kind: "admin", sessionId: actor.sessionId });
    await adminWriteTx(this.prisma, actor, (tx) => tx.adminAuditLog.create({
      data: {
        actorUserId: actor.userId,
        action: "COURIER_TOKEN_REFRESHED",
        targetType: "CourierAccount",
        targetId: row.id,
        metadata: { provider: "PATHAO" },
      },
    }));
    await this.logHealth(actor, { accountId: row.id, action: "TOKEN_REFRESH", ok: true, statusCode: 200, latencyMs: null, errorCode: null, message: null });
    return { token: await this.tokens.state(this.scope(row)), health, message: "Pathao token refreshed." };
  }

  async stores(id: string) {
    const row = await this.requireRow(id);
    const rows = await this.prisma.pathaoStore.findMany({
      where: { accountId: row.id },
      orderBy: [{ isDefaultStore: "desc" }, { name: "asc" }],
    });
    return {
      stores: rows.map((store) => ({
        id: store.id,
        storeId: store.storeId,
        name: store.name,
        address: store.address,
        cityId: store.cityId,
        zoneId: store.zoneId,
        hubId: store.hubId,
        isActive: store.isActive,
        isDefaultStore: store.isDefaultStore,
        isDefaultReturnStore: store.isDefaultReturnStore,
        approvalState: store.approvalState,
        lastSyncedAt: store.lastSyncedAt?.toISOString() ?? null,
      })),
    };
  }

  /**
   * Read `GET /v2/stores` and record what the provider says. A store that is
   * missing from the list keeps its submitted state; it is never marked approved
   * because an ANAN Admin clicked something.
   */
  async syncStores(actor: AdminWriteActor, id: string) {
    const row = await this.requireRow(id);
    const started = Date.now();
    await recheckAdminWrite(this.prisma, actor);
    const { token } = await this.tokens.accessToken(this.scope(row), { kind: "admin", sessionId: actor.sessionId });
    const result = await this.http.stores(pathaoBaseUrl(row.environment), token);
    const latencyMs = Date.now() - started;
    if (!result.ok) {
      await this.logHealth(actor, {
        accountId: row.id,
        action: "STORE_SYNC",
        ok: false,
        statusCode: result.statusCode,
        latencyMs,
        errorCode: "PATHAO_STORE_SYNC_FAILED",
        message: result.message,
      });
      throw new BadRequestException(`Pathao did not return the store list: ${result.message ?? "no reason given"}`);
    }
    const list = result.data?.data?.data ?? [];
    if (!Array.isArray(list)) throw new BadRequestException("Pathao returned an unexpected store list.");

    const now = new Date();
    let approved = 0;
    await adminWriteTx(this.prisma, actor, async (tx) => {
    for (const store of list) {
      const parsed = parseStoreRow(store);
      if (!parsed) continue;
      const existing = await tx.pathaoStore.findFirst({
        where: { accountId: row.id, storeId: parsed.storeId },
      });
      const approvalState = storeApprovalFromEvidence({
        inProviderList: true,
        isActive: parsed.isActive,
        previousState: existing?.approvalState,
      });
      if (approvalState === "APPROVED") approved += 1;
      await tx.pathaoStore.upsert({
        where: { accountId_storeId: { accountId: row.id, storeId: parsed.storeId } },
        create: {
          accountId: row.id,
          storeId: parsed.storeId,
          name: parsed.name,
          address: parsed.address,
          cityId: parsed.cityId,
          zoneId: parsed.zoneId,
          hubId: parsed.hubId,
          isActive: parsed.isActive,
          isDefaultStore: parsed.isDefaultStore,
          isDefaultReturnStore: parsed.isDefaultReturnStore,
          approvalState,
          approvedEvidenceAt: approvalState === "APPROVED" ? now : null,
          lastSyncedAt: now,
        },
        update: {
          name: parsed.name,
          address: parsed.address,
          cityId: parsed.cityId,
          zoneId: parsed.zoneId,
          hubId: parsed.hubId,
          isActive: parsed.isActive,
          isDefaultStore: parsed.isDefaultStore,
          isDefaultReturnStore: parsed.isDefaultReturnStore,
          approvalState,
          ...(approvalState === "APPROVED" ? { approvedEvidenceAt: now } : {}),
          lastSyncedAt: now,
        },
      });
    }
    await tx.adminAuditLog.create({
      data: {
        actorUserId: actor.userId,
        action: "COURIER_STORES_SYNCED",
        targetType: "CourierAccount",
        targetId: row.id,
        metadata: { provider: "PATHAO", returned: list.length, approved },
      },
    });
    });
    await this.logHealth(actor, {
      accountId: row.id,
      action: "STORE_SYNC",
      ok: true,
      statusCode: result.statusCode,
      latencyMs,
      errorCode: null,
      message: `${list.length} store(s) returned`,
    });
    return {
      ...(await this.stores(row.id)),
      message: `Store list synced. ${list.length} store(s) returned, ${approved} active.`,
    };
  }

  /**
   * Create one pickup store on the central Pathao account with the documented
   * `POST /v2/stores` call. The created row is stored as waiting for provider
   * approval, never APPROVED from the creation reply. The provider's store
   * list is then synced when `syncAfterSubmit` is not false.
   */
  async createStore(
    actor: AdminWriteActor,
    id: string,
    input: {
      name: string; contactName: string; contactNumber: string; secondaryContact?: string;
      otpNumber?: string; address: string; cityId: number; zoneId: number; areaId: number;
      isDefaultStore?: boolean; syncAfterSubmit?: boolean;
    },
  ) {
    const row = await this.requireRow(id);
    let payload: Record<string, unknown>;
    try {
      payload = buildPathaoStorePayload(input);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : "The Pathao store details are incomplete.");
    }
    const duplicate = await this.prisma.pathaoStore.findFirst({
      where: { accountId: row.id, name: input.name.trim() },
      select: { id: true, storeId: true },
    });
    if (duplicate) throw new ConflictException("A Pathao store with this name already exists for this account.");
    await recheckAdminWrite(this.prisma, actor);
    const { token } = await this.tokens.accessToken(this.scope(row), { kind: "admin", sessionId: actor.sessionId });
    const started = Date.now();
    const result = await this.http.createStore(pathaoBaseUrl(row.environment), token, payload);
    const latencyMs = Date.now() - started;
    const data = result.data ?? {};
    const createdId = String(data.store_id ?? "").trim();
    const now = new Date();
    await adminWriteTx(this.prisma, actor, async (tx) => {
      await tx.adminAuditLog.create({
        data: {
          actorUserId: actor.userId,
          action: result.ok ? "COURIER_STORE_CREATED" : "COURIER_STORE_CREATE_FAILED",
          targetType: "CourierAccount",
          targetId: row.id,
          metadata: { provider: "PATHAO", ok: result.ok, statusCode: result.statusCode },
        },
      });
      if (result.ok && createdId) {
      // Creating a store returns "wait for approval". Only the provider store
      // list is evidence of activation, so a new row is never APPROVED here,
      // even when the creation reply carries an is_active flag.
      await tx.pathaoStore.upsert({
        where: { accountId_storeId: { accountId: row.id, storeId: createdId } },
        create: {
          accountId: row.id,
          storeId: createdId,
          name: String(data.store_name ?? input.name).trim(),
          address: String(data.store_address ?? input.address).trim(),
          cityId: input.cityId,
          zoneId: input.zoneId,
          isActive: false,
          isDefaultStore: input.isDefaultStore === true,
          approvalState: "PENDING_PROVIDER_APPROVAL",
          approvedEvidenceAt: null,
          lastSyncedAt: now,
        },
        update: { lastSyncedAt: now },
      });
      }
    });
    await this.logHealth(actor, {
      accountId: row.id,
      action: "STORE_CREATE",
      ok: result.ok,
      statusCode: result.statusCode,
      latencyMs,
      errorCode: result.ok ? null : "PATHAO_STORE_CREATE_FAILED",
      message: result.ok ? "Pathao accepted the store request" : result.message,
    });
    if (!result.ok) {
      throw new BadRequestException(`Pathao did not create the store: ${result.message ?? "no reason given"}`);
    }
    let syncNote = "";
    if (input.syncAfterSubmit !== false) {
      try {
        await this.syncStores(actor, row.id);
        syncNote = " The provider store list was synced.";
      } catch {
        syncNote = " The store was sent to Pathao, but the store list sync failed. Run Sync stores again.";
      }
    }
    return {
      ...(await this.stores(row.id)),
      message: createdId
        ? `Pathao store ${createdId} submitted. It stays pending until Pathao reports it active.${syncNote}`
        : `Pathao accepted the store request. It stays pending until Pathao reports it active.${syncNote}`,
    };
  }

  /** Cached Pathao city/zone/area rows for pickers. `kind` and `parentId` filter. */
  async locations(kind?: string, parentId?: number) {
    const k = String(kind ?? "").trim().toUpperCase();
    const rows = await this.prisma.pathaoLocationCache.findMany({
      where: {
        ...(k ? { kind: k } : {}),
        ...(parentId != null && Number.isInteger(parentId) ? { parentId } : {}),
      },
      orderBy: [{ kind: "asc" }, { name: "asc" }],
      take: 2000,
    });
    return {
      locations: rows.map((row) => ({ id: row.id, kind: row.kind, providerId: row.providerId, parentId: row.parentId, name: row.name })),
    };
  }

  /**
   * Refresh the Pathao city → zone → area cache from the resolved provider.
   * Bounded: at most 100 cities, 30 zones per city, 100 areas per zone. A
   * provider failure stops that branch and keeps existing cached rows.
   */
  async syncLocations(actor: AdminWriteActor, id: string) {
    const row = await this.requireRow(id);
    await recheckAdminWrite(this.prisma, actor);
    const { token } = await this.tokens.accessToken(this.scope(row), { kind: "admin", sessionId: actor.sessionId });
    const baseUrl = pathaoBaseUrl(row.environment);
    const started = Date.now();
    const cities = await this.http.cities(baseUrl, token);
    if (!cities.ok || !cities.data) {
      await this.logHealth(actor, { accountId: row.id, action: "LOCATION_SYNC", ok: false, statusCode: cities.statusCode, latencyMs: Date.now() - started, errorCode: "PATHAO_LOCATION_SYNC_FAILED", message: cities.message });
      throw new BadRequestException(`Pathao did not return the city list: ${cities.message ?? "no reason given"}`);
    }
    const now = new Date();
    // Each cache row is its own guarded write: external zone/area calls are
    // interleaved with saves, so no transaction is held across a provider
    // call, and a revoke mid-sync stops the next save (and the sync).
    const save = async (kind: string, providerId: number, parentId: number | null, name: string) => {
      await adminWriteTx(this.prisma, actor, (tx) => tx.pathaoLocationCache.upsert({
        where: { kind_providerId: { kind, providerId } },
        create: { kind, providerId, parentId, name },
        update: { parentId, name },
      }));
    };
    let zonesSaved = 0;
    let areasSaved = 0;
    for (const city of cities.data.slice(0, 100)) {
      await save("CITY", city.id, null, city.name);
      const zones = await this.http.zones(baseUrl, token, city.id);
      if (!zones.ok || !zones.data) continue;
      for (const zone of zones.data.slice(0, 30)) {
        await save("ZONE", zone.id, city.id, zone.name);
        zonesSaved += 1;
        const areas = await this.http.areas(baseUrl, token, zone.id);
        if (!areas.ok || !areas.data) continue;
        for (const area of areas.data.slice(0, 100)) {
          await save("AREA", area.id, zone.id, area.name);
          areasSaved += 1;
        }
      }
    }
    const cityCount = cities.data.length;
    await adminWriteTx(this.prisma, actor, (tx) => tx.adminAuditLog.create({
      data: { actorUserId: actor.userId, action: "PATHAO_LOCATIONS_SYNCED", targetType: "CourierAccount", targetId: row.id, metadata: { provider: "PATHAO", cities: cityCount, zones: zonesSaved, areas: areasSaved } },
    }));
    await this.logHealth(actor, { accountId: row.id, action: "LOCATION_SYNC", ok: true, statusCode: cities.statusCode, latencyMs: Date.now() - started, errorCode: null, message: `${cities.data.length} cities, ${zonesSaved} zones, ${areasSaved} areas` });
    return { ...(await this.locations()), syncedAt: now.toISOString(), message: `Pathao locations synced: ${cities.data.length} cities, ${zonesSaved} zones, ${areasSaved} areas.` };
  }

  /** Recent provider calls: a status, a duration and a short sentence only. */
  async health(id?: string) {
    const rows = await this.prisma.courierApiHealthLog.findMany({
      where: { provider: "PATHAO", ...(id ? { accountId: id } : {}) },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    const failures = rows.filter((row) => !row.ok).length;
    return {
      failures,
      logs: rows.map((row) => ({
        id: row.id,
        action: row.action,
        ok: row.ok,
        statusCode: row.statusCode,
        latencyMs: row.latencyMs,
        errorCode: row.errorCode,
        message: row.message,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  private async logHealth(actor: AdminWriteActor, input: {
    accountId: string;
    action: string;
    ok: boolean;
    statusCode: number | null;
    latencyMs: number | null;
    errorCode: string | null;
    message: string | null;
  }) {
    await guardedLogWrite(
      () => adminWriteTx(this.prisma, actor, (tx) => tx.courierApiHealthLog.create({
        data: {
          provider: "PATHAO",
          action: input.action,
          ok: input.ok,
          statusCode: input.statusCode,
          latencyMs: input.latencyMs,
          errorCode: input.errorCode,
          message: input.message?.slice(0, 300) ?? null,
          accountId: input.accountId,
        },
      })),
      (error) => this.logger.warn(`Pathao health log failed: ${error instanceof Error ? error.message : "unknown error"}`),
    );
  }

  /** Decrypted credentials for the provider call, never for a response. */
  credentialsFor(row: AccountRow): Record<string, string> {
    return decryptCredentials(row.credentialsEncrypted);
  }

  /** Store state for one account, used by later booking phases. */
  async approvedStoreIds(id: string): Promise<string[]> {
    const rows = await this.prisma.pathaoStore.findMany({
      where: { accountId: id, approvalState: "APPROVED" as PathaoStoreApprovalState, isActive: true },
      select: { storeId: true },
    });
    return rows.map((row) => row.storeId).filter(Boolean);
  }
}

/** One provider row to stored fields. Any missing id or name is skipped. */
export function parseStoreRow(store: PathaoStoreRow): {
  storeId: string;
  name: string;
  address: string;
  cityId: number | null;
  zoneId: number | null;
  hubId: number | null;
  isActive: boolean;
  isDefaultStore: boolean;
  isDefaultReturnStore: boolean;
} | null {
  if (!store || typeof store !== "object") return null;
  const storeId = String(store.store_id ?? "").trim();
  const name = String(store.store_name ?? "").trim();
  if (!storeId || !name) return null;
  const int = (value: unknown) => {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? Math.floor(number) : null;
  };
  const flag = (value: unknown) => value === true || Number(value) === 1;
  return {
    storeId,
    name,
    address: String(store.store_address ?? "").trim(),
    cityId: int(store.city_id),
    zoneId: int(store.zone_id),
    hubId: int(store.hub_id),
    isActive: flag(store.is_active),
    isDefaultStore: flag(store.is_default_store),
    isDefaultReturnStore: flag(store.is_default_return_store),
  };
}
