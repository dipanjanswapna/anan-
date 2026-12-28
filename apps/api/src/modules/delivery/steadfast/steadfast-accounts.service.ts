import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { PrismaService } from "../../../database/prisma.service";
import { adminWriteTx, guardedLogWrite, recheckAdminWrite, type AdminWriteActor } from "../session-guard";
import { decryptCredentials, encryptCredentials } from "../seller-courier-crypto";
import { SteadfastHttp } from "./steadfast-http";
import {
  missingSteadfastFields,
  savedSteadfastFields,
  steadfastHealth,
} from "./steadfast-rules";

/**
 * ANAN-owned (central) Steadfast account management.
 *
 * One central `CourierAccount` row for provider STEADFAST. The two documented
 * credentials (Api-Key and Secret-Key) are stored as one AES-256-GCM blob and
 * are never returned by any route. A connection test calls GET /ping then
 * GET /get_balance (read-only; books nothing). Every test writes a health row
 * and an Admin audit row with field names only.
 */

export type CentralSteadfastAccountView = {
  id: string;
  provider: "STEADFAST";
  name: string;
  isActive: boolean;
  isDefault: boolean;
  hasCredentials: boolean;
  savedFields: string[];
  token: { health: ReturnType<typeof steadfastHealth> };
  lastTestedAt: string | null;
  lastTestError: string | null;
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
  credentialsEncrypted: string;
  encryptedFields: string;
  lastTestedAt: Date | null;
  lastTestError: string | null;
  createdAt: Date;
  updatedAt: Date;
};

@Injectable()
export class SteadfastAccountsService {
  private readonly logger = new Logger(SteadfastAccountsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly http: SteadfastHttp,
  ) {}

  private async requireRow(id: string): Promise<AccountRow> {
    const row = await this.prisma.courierAccount.findFirst({ where: { id, provider: "STEADFAST", isCentral: true } });
    if (!row) throw new NotFoundException("That Steadfast account does not exist.");
    return row as AccountRow;
  }

  private async view(row: AccountRow): Promise<CentralSteadfastAccountView> {
    const credentials = row.credentialsEncrypted ? decryptCredentials(row.credentialsEncrypted) : {};
    const hasCredentials = missingSteadfastFields(credentials).length === 0;
    return {
      id: row.id,
      provider: "STEADFAST",
      name: row.name,
      isActive: row.isActive,
      isDefault: row.isDefault,
      hasCredentials,
      savedFields: savedSteadfastFields(row.encryptedFields),
      token: { health: steadfastHealth({ hasCredentials, lastTestedAt: row.lastTestedAt, lastTestError: row.lastTestError }) },
      lastTestedAt: row.lastTestedAt?.toISOString() ?? null,
      lastTestError: row.lastTestError,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async list() {
    const rows = (await this.prisma.courierAccount.findMany({
      where: { provider: "STEADFAST", isCentral: true },
      orderBy: { createdAt: "asc" },
    })) as AccountRow[];
    return { accounts: await Promise.all(rows.map((row) => this.view(row))) };
  }

  async create(actor: AdminWriteActor, input: Record<string, unknown>) {
    const missing = missingSteadfastFields(input);
    if (missing.length) throw new BadRequestException(`Enter the Steadfast credentials: ${missing.join(", ")}.`);
    const existing = await this.prisma.courierAccount.findFirst({ where: { provider: "STEADFAST", isCentral: true } });
    if (existing) throw new ConflictException("A central Steadfast account already exists. Edit it instead of adding a second one.");
    const { encrypted, fields } = encryptCredentials({
      STEADFAST_API_KEY: String(input.STEADFAST_API_KEY ?? "").trim(),
      STEADFAST_API_SECRET: String(input.STEADFAST_API_SECRET ?? "").trim(),
    });
    const row = await adminWriteTx(this.prisma, actor, async (tx) => {
      const created = await tx.courierAccount.create({
        data: {
          provider: "STEADFAST",
          name: String(input.name ?? "ANAN Steadfast").trim().slice(0, 80),
          isCentral: true,
          environment: "production",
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
          metadata: { provider: "STEADFAST", savedFields: fields },
        },
      });
      return created;
    });
    return { account: await this.view(row as AccountRow), message: "Steadfast account saved. Run a connection test to prove the credentials." };
  }

  async update(
    actor: AdminWriteActor,
    id: string,
    input: { name?: string; isActive?: boolean; isDefault?: boolean; STEADFAST_API_KEY?: string; STEADFAST_API_SECRET?: string },
  ) {
    const row = await this.requireRow(id);
    const provided = [input.STEADFAST_API_KEY, input.STEADFAST_API_SECRET].filter((value) => value !== undefined);
    let credentialsEncrypted: string | undefined;
    let encryptedFields: string | undefined;
    let rotatedFields: string[] = [];
    if (provided.length > 0) {
      if (provided.length !== 2) {
        throw new BadRequestException("To change the Steadfast keys, enter both the API key and the secret key together.");
      }
      const clean = {
        STEADFAST_API_KEY: String(input.STEADFAST_API_KEY ?? "").trim(),
        STEADFAST_API_SECRET: String(input.STEADFAST_API_SECRET ?? "").trim(),
      };
      const missing = missingSteadfastFields(clean);
      if (missing.length) throw new BadRequestException(`The Steadfast credentials are incomplete: ${missing.join(", ")}.`);
      const next = encryptCredentials(clean);
      credentialsEncrypted = next.encrypted;
      encryptedFields = next.fields.join(",");
      rotatedFields = next.fields;
    }
    const updated = await adminWriteTx(this.prisma, actor, async (tx) => {
      const saved = await tx.courierAccount.update({
      where: { id: row.id },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim().slice(0, 80) } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
        ...(credentialsEncrypted !== undefined ? { credentialsEncrypted, encryptedFields, lastTestedAt: null, lastTestError: null } : {}),
      },
    });
      await tx.adminAuditLog.create({
        data: {
          actorUserId: actor.userId,
          action: rotatedFields.length ? "COURIER_ACCOUNT_CREDENTIALS_UPDATED" : "COURIER_ACCOUNT_UPDATED",
          targetType: "CourierAccount",
          targetId: row.id,
          metadata: { provider: "STEADFAST", fields: Object.keys(input), rotatedFields },
        },
      });
      return saved;
    });
    return {
      account: await this.view(updated as AccountRow),
      message: rotatedFields.length ? "Steadfast keys updated. Run a connection test again." : "Steadfast account updated.",
    };
  }

  /**
   * Prove the account: GET /ping (host reachable), then GET /get_balance with
   * the stored keys (credentials valid, read-only). Neither call books a parcel.
   */
  async test(actor: AdminWriteActor, id: string) {
    const row = await this.requireRow(id);
    const credentials = decryptCredentials(row.credentialsEncrypted);
    if (missingSteadfastFields(credentials).length) {
      throw new BadRequestException("Save the Steadfast credentials before testing.");
    }
    const started = Date.now();
    await recheckAdminWrite(this.prisma, actor);
    const ping = await this.http.ping();
    if (!ping.ok) {
      const message = `Steadfast service check failed: ${ping.message ?? "no answer"}`;
      await this.recordFailure(actor, row, message, ping.statusCode, Date.now() - started, "ACCOUNT_TEST");
      return { ok: false, message, account: await this.view(await this.requireRow(row.id)) };
    }
    const balance = await this.http.balance(credentials);
    const latencyMs = Date.now() - started;
    if (!balance.ok) {
      const message = `Steadfast refused the keys: ${balance.message ?? "no reason given"}`;
      await this.recordFailure(actor, row, message, balance.statusCode, latencyMs, "ACCOUNT_TEST");
      return { ok: false, message, account: await this.view(await this.requireRow(row.id)) };
    }
    await adminWriteTx(this.prisma, actor, async (tx) => {
      await tx.courierAccount.update({ where: { id: row.id }, data: { lastTestedAt: new Date(), lastTestError: null } });
      await tx.adminAuditLog.create({
        data: { actorUserId: actor.userId, action: "COURIER_ACCOUNT_TESTED", targetType: "CourierAccount", targetId: row.id, metadata: { provider: "STEADFAST", ok: true, statusCode: balance.statusCode } },
      });
    });
    await this.logHealth(actor, { accountId: row.id, action: "ACCOUNT_TEST", ok: true, statusCode: balance.statusCode, latencyMs, errorCode: null, message: "Ping and balance check accepted the keys" });
    return { ok: true, message: "Steadfast accepted the keys. Ping and balance check passed.", account: await this.view(await this.requireRow(row.id)) };
  }

  private async recordFailure(actor: AdminWriteActor, row: AccountRow, message: string, statusCode: number, latencyMs: number, action: string) {
    const clean = message.slice(0, 300);
    await adminWriteTx(this.prisma, actor, async (tx) => {
      await tx.courierAccount.update({ where: { id: row.id }, data: { lastTestedAt: new Date(), lastTestError: clean } });
      await tx.adminAuditLog.create({
        data: { actorUserId: actor.userId, action: "COURIER_ACCOUNT_TESTED", targetType: "CourierAccount", targetId: row.id, metadata: { provider: "STEADFAST", ok: false, statusCode } },
      });
    });
    await this.logHealth(actor, { accountId: row.id, action, ok: false, statusCode, latencyMs, errorCode: "STEADFAST_TEST_FAILED", message: clean });
  }

  async health(id?: string) {
    const rows = await this.prisma.courierApiHealthLog.findMany({
      where: { provider: "STEADFAST", ...(id ? { accountId: id } : {}) },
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
          provider: "STEADFAST",
          action: input.action,
          ok: input.ok,
          statusCode: input.statusCode,
          latencyMs: input.latencyMs,
          errorCode: input.errorCode,
          message: input.message?.slice(0, 300) ?? null,
          accountId: input.accountId,
        },
      })),
      (error) => this.logger.warn(`Steadfast health log failed: ${error instanceof Error ? error.message : "unknown error"}`),
    );
  }
}
