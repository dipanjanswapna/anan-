import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { PrismaService } from "../../../database/prisma.service";
import { adminWriteTx, guardedLogWrite, recheckAdminWrite, type AdminWriteActor } from "../session-guard";
import { CourierClient } from "../courier-client";
import { decryptCredentials, encryptCredentials } from "../seller-courier-crypto";
import {
  missingRedxFields,
  normalizeRedxEnvironment,
  parseRedxStoreRows,
  redxTokenHealth,
  savedRedxFields,
  type RedxEnvironment,
} from "./redx-rules";

/**
 * ANAN-owned (central) RedX account management.
 *
 * What this owns:
 * - the one central RedX account row, with the API token stored AES-256-GCM;
 * - a connection test that proves the token by reading `GET /pickup/stores`
 *   (books nothing);
 * - a store sync that records what the provider returned, and nothing else;
 * - a small API health log with no token, header or request body.
 *
 * Booking is not switched to this row in R2. `bookDelivery` still uses the
 * resolved seller or env credentials until the booking phase.
 */

export type CentralRedxAccountView = {
  id: string;
  provider: "REDX";
  name: string;
  environment: RedxEnvironment;
  isActive: boolean;
  isDefault: boolean;
  hasToken: boolean;
  savedFields: string[];
  token: { health: ReturnType<typeof redxTokenHealth> };
  lastTestedAt: string | null;
  lastTestError: string | null;
  storeCount: number;
  createdAt: string;
  updatedAt: string;
};

type AccountRow = {
  id: string;
  provider: string;
  name: string;
  isCentral: boolean;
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
export class RedxAccountsService {
  private readonly logger = new Logger(RedxAccountsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly client: CourierClient,
  ) {}

  private environment(row: { environment: string }): RedxEnvironment {
    return normalizeRedxEnvironment(row.environment) ?? "production";
  }

  private async requireRow(id: string): Promise<AccountRow> {
    const row = await this.prisma.courierAccount.findFirst({ where: { id, provider: "REDX", isCentral: true } });
    if (!row) throw new NotFoundException("That RedX account does not exist.");
    return row as AccountRow;
  }

  private async view(row: AccountRow): Promise<CentralRedxAccountView> {
    const storeCount = await this.prisma.redxStore.count({ where: { accountId: row.id } });
    const credentials = row.credentialsEncrypted ? decryptCredentials(row.credentialsEncrypted) : {};
    const hasToken = Boolean(credentials.REDX_API_KEY);
    return {
      id: row.id,
      provider: "REDX",
      name: row.name,
      environment: this.environment(row),
      isActive: row.isActive,
      isDefault: row.isDefault,
      hasToken,
      savedFields: savedRedxFields(row.encryptedFields),
      token: { health: redxTokenHealth({ hasToken, lastTestedAt: row.lastTestedAt, lastTestError: row.lastTestError }) },
      lastTestedAt: row.lastTestedAt?.toISOString() ?? null,
      lastTestError: row.lastTestError,
      storeCount,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  /** Everything the Admin RedX screen needs. No token value is included. */
  async list() {
    const rows = (await this.prisma.courierAccount.findMany({
      where: { provider: "REDX", isCentral: true },
      orderBy: { createdAt: "asc" },
    })) as AccountRow[];
    return { accounts: await Promise.all(rows.map((row) => this.view(row))) };
  }

  async create(actor: AdminWriteActor, input: Record<string, unknown>) {
    const missing = missingRedxFields(input);
    if (missing.length) throw new BadRequestException("Enter the RedX API access token.");
    const environment = normalizeRedxEnvironment(input.environment);
    if (!environment) throw new BadRequestException("RedX environment must be production or sandbox.");
    const existing = await this.prisma.courierAccount.findFirst({ where: { provider: "REDX", isCentral: true } });
    if (existing) throw new ConflictException("A central RedX account already exists. Edit it instead of adding a second one.");
    const token = String(input.REDX_API_KEY ?? "").trim();
    const { encrypted, fields } = encryptCredentials({ REDX_API_KEY: token, REDX_ENVIRONMENT: environment });
    const row = await adminWriteTx(this.prisma, actor, async (tx) => {
      const created = await tx.courierAccount.create({
        data: {
          provider: "REDX",
          name: String(input.name ?? "ANAN RedX").trim().slice(0, 80),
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
          metadata: { provider: "REDX", environment, savedFields: fields },
        },
      });
      return created;
    });
    return { account: await this.view(row as AccountRow), message: "RedX account saved. Run a connection test to prove the token." };
  }

  async update(actor: AdminWriteActor, id: string, input: { name?: string; environment?: string; isActive?: boolean; isDefault?: boolean }) {
    const row = await this.requireRow(id);
    let credentialsEncrypted: string | undefined;
    let environment: RedxEnvironment | undefined;
    if (input.environment !== undefined) {
      const next = normalizeRedxEnvironment(input.environment);
      if (!next) throw new BadRequestException("RedX environment must be production or sandbox.");
      environment = next;
      // Keep the stored credential blob in step with the row environment so a
      // client built from credentials uses the same host as the account.
      const current = decryptCredentials(row.credentialsEncrypted);
      credentialsEncrypted = encryptCredentials({ ...current, REDX_ENVIRONMENT: next }).encrypted;
    }
    const updated = await adminWriteTx(this.prisma, actor, async (tx) => {
      const saved = await tx.courierAccount.update({
      where: { id: row.id },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim().slice(0, 80) } : {}),
        ...(environment !== undefined ? { environment } : {}),
        ...(credentialsEncrypted !== undefined ? { credentialsEncrypted } : {}),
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
          metadata: { provider: "REDX", fields: Object.keys(input) },
        },
      });
      return saved;
    });
    return { account: await this.view(updated as AccountRow), message: "RedX account updated." };
  }

  private credentialOverrides(row: AccountRow): Record<string, string> {
    const credentials = decryptCredentials(row.credentialsEncrypted);
    return {
      REDX_API_KEY: credentials.REDX_API_KEY ?? "",
      REDX_ENVIRONMENT: this.environment(row),
    };
  }

  /** Prove the token: read `GET /pickup/stores`. Books nothing, creates nothing. */
  async test(actor: AdminWriteActor, id: string) {
    const row = await this.requireRow(id);
    const started = Date.now();
    await recheckAdminWrite(this.prisma, actor);
    try {
      const stores = await this.client.redxStores({ REDX: this.credentialOverrides(row) });
      const latencyMs = Date.now() - started;
      await adminWriteTx(this.prisma, actor, async (tx) => {
        await tx.courierAccount.update({ where: { id: row.id }, data: { lastTestedAt: new Date(), lastTestError: null } });
        await tx.adminAuditLog.create({
          data: { actorUserId: actor.userId, action: "COURIER_ACCOUNT_TESTED", targetType: "CourierAccount", targetId: row.id, metadata: { provider: "REDX", ok: true } },
        });
      });
      await this.logHealth(actor, { accountId: row.id, action: "ACCOUNT_TEST", ok: true, statusCode: 200, latencyMs, errorCode: null, message: `${stores.length} store(s) returned` });
      return { ok: true, message: "RedX accepted the token and returned the pickup store list.", account: await this.view(await this.requireRow(row.id)) };
    } catch (error) {
      if (error instanceof UnauthorizedException || error instanceof ForbiddenException) throw error;
      const message = (error instanceof Error ? error.message : "RedX refused the token.").slice(0, 300);
      await adminWriteTx(this.prisma, actor, async (tx) => {
        await tx.courierAccount.update({ where: { id: row.id }, data: { lastTestedAt: new Date(), lastTestError: message } });
        await tx.adminAuditLog.create({
          data: { actorUserId: actor.userId, action: "COURIER_ACCOUNT_TESTED", targetType: "CourierAccount", targetId: row.id, metadata: { provider: "REDX", ok: false } },
        });
      });
      await this.logHealth(actor, { accountId: row.id, action: "ACCOUNT_TEST", ok: false, statusCode: null, latencyMs: Date.now() - started, errorCode: "REDX_TEST_FAILED", message });
      return { ok: false, message: `RedX refused the test: ${message}`, account: await this.view(await this.requireRow(row.id)) };
    }
  }

  async stores(id: string) {
    const row = await this.requireRow(id);
    if (!row) return { stores: [] };
    const rows = await this.prisma.redxStore.findMany({ where: { accountId: row.id }, orderBy: [{ name: "asc" }, { storeId: "asc" }] });
    return {
      stores: rows.map((store) => ({
        id: store.id,
        storeId: store.storeId,
        name: store.name,
        address: store.address,
        areaName: store.areaName,
        areaId: store.areaId,
        phone: store.phone,
        lastSyncedAt: store.lastSyncedAt?.toISOString() ?? null,
      })),
    };
  }

  /** Read `GET /pickup/stores` and record what the provider returned. */
  async syncStores(actor: AdminWriteActor, id: string) {
    const row = await this.requireRow(id);
    const started = Date.now();
    let raw: Array<{ id: number; name: string; address: string; areaName?: string; areaId?: number; phone?: string }>;
    await recheckAdminWrite(this.prisma, actor);
    try {
      raw = await this.client.redxStores({ REDX: this.credentialOverrides(row) });
    } catch (error) {
      const message = (error instanceof Error ? error.message : "RedX did not return the store list.").slice(0, 300);
      await this.logHealth(actor, { accountId: row.id, action: "STORE_SYNC", ok: false, statusCode: null, latencyMs: Date.now() - started, errorCode: "REDX_STORE_SYNC_FAILED", message });
      throw new BadRequestException(`RedX did not return the store list: ${message}`);
    }
    const parsed = parseRedxStoreRows(raw);
    const now = new Date();
    await adminWriteTx(this.prisma, actor, async (tx) => {
    for (const store of parsed) {
      await tx.redxStore.upsert({
        where: { accountId_storeId: { accountId: row.id, storeId: store.storeId } },
        create: {
          accountId: row.id,
          storeId: store.storeId,
          name: store.name,
          address: store.address,
          areaName: store.areaName,
          areaId: store.areaId,
          phone: store.phone,
          lastSyncedAt: now,
        },
        update: {
          name: store.name,
          address: store.address,
          areaName: store.areaName,
          areaId: store.areaId,
          phone: store.phone,
          lastSyncedAt: now,
        },
      });
    }
    await tx.adminAuditLog.create({
      data: { actorUserId: actor.userId, action: "COURIER_STORES_SYNCED", targetType: "CourierAccount", targetId: row.id, metadata: { provider: "REDX", returned: parsed.length } },
    });
    });
    await this.logHealth(actor, { accountId: row.id, action: "STORE_SYNC", ok: true, statusCode: 200, latencyMs: Date.now() - started, errorCode: null, message: `${parsed.length} store(s) returned` });
    return { ...(await this.stores(row.id)), message: `Store list synced. ${parsed.length} store(s) returned.` };
  }

  /** Recent provider calls: action, status, duration and a short message only. */
  async health(id?: string) {
    const rows = await this.prisma.courierApiHealthLog.findMany({
      where: { provider: "REDX", ...(id ? { accountId: id } : {}) },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    return {
      failures: rows.filter((row) => !row.ok).length,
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
          provider: "REDX",
          action: input.action,
          ok: input.ok,
          statusCode: input.statusCode,
          latencyMs: input.latencyMs,
          errorCode: input.errorCode,
          message: input.message?.slice(0, 300) ?? null,
          accountId: input.accountId,
        },
      })),
      (error) => this.logger.warn(`RedX health log failed: ${error instanceof Error ? error.message : "unknown error"}`),
    );
  }
}
