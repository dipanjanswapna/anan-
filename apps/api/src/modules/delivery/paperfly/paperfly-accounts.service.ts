import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { PrismaService } from "../../../database/prisma.service";
import { adminWriteTx, guardedLogWrite, recheckAdminWrite, type AdminWriteActor } from "../session-guard";
import { CourierClient } from "../courier-client";
import { decryptCredentials, encryptCredentials } from "../seller-courier-crypto";
import {
  missingPaperflyFields,
  paperflyTokenHealth,
  savedPaperflyFields,
} from "./paperfly-rules";

/**
 * ANAN-owned (central) Paperfly account management.
 *
 * What this owns:
 * - the one central Paperfly `CourierAccount` row with the three documented
 *   credentials stored AES-256-GCM (field names only in every reply);
 * - a connection test that proves the credentials by reading the tracking
 *   endpoint for a dummy reference (books nothing), the same call the seller
 *   connection test already uses;
 * - credential rotation with an audit row that lists field names only;
 * - API health rows for the test calls.
 *
 * Not owned here (Paperfly has no such API in the document): pickup store
 * sync, COD remittance, sandbox host. Booking is not switched to this row in
 * P3; `bookDelivery` keeps the resolved seller or env credentials.
 */

export type CentralPaperflyAccountView = {
  id: string;
  provider: "PAPERFLY";
  name: string;
  isActive: boolean;
  isDefault: boolean;
  hasCredentials: boolean;
  savedFields: string[];
  token: { health: ReturnType<typeof paperflyTokenHealth> };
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
export class PaperflyAccountsService {
  private readonly logger = new Logger(PaperflyAccountsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly client: CourierClient,
  ) {}

  private async requireRow(id: string): Promise<AccountRow> {
    const row = await this.prisma.courierAccount.findFirst({ where: { id, provider: "PAPERFLY", isCentral: true } });
    if (!row) throw new NotFoundException("That Paperfly account does not exist.");
    return row as AccountRow;
  }

  private async view(row: AccountRow): Promise<CentralPaperflyAccountView> {
    const credentials = row.credentialsEncrypted ? decryptCredentials(row.credentialsEncrypted) : {};
    const hasCredentials = missingPaperflyFields(credentials).length === 0;
    return {
      id: row.id,
      provider: "PAPERFLY",
      name: row.name,
      isActive: row.isActive,
      isDefault: row.isDefault,
      hasCredentials,
      savedFields: savedPaperflyFields(row.encryptedFields),
      token: { health: paperflyTokenHealth({ hasCredentials, lastTestedAt: row.lastTestedAt, lastTestError: row.lastTestError }) },
      lastTestedAt: row.lastTestedAt?.toISOString() ?? null,
      lastTestError: row.lastTestError,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  /** Everything the Admin Paperfly screen needs. No credential value is included. */
  async list() {
    const rows = (await this.prisma.courierAccount.findMany({
      where: { provider: "PAPERFLY", isCentral: true },
      orderBy: { createdAt: "asc" },
    })) as AccountRow[];
    return { accounts: await Promise.all(rows.map((row) => this.view(row))) };
  }

  async create(actor: AdminWriteActor, input: Record<string, unknown>) {
    const missing = missingPaperflyFields(input);
    if (missing.length) throw new BadRequestException(`Enter the Paperfly credentials: ${missing.join(", ")}.`);
    const existing = await this.prisma.courierAccount.findFirst({ where: { provider: "PAPERFLY", isCentral: true } });
    if (existing) throw new ConflictException("A central Paperfly account already exists. Edit it instead of adding a second one.");
    const { encrypted, fields } = encryptCredentials({
      PAPERFLY_USERNAME: String(input.PAPERFLY_USERNAME ?? ""),
      PAPERFLY_PASSWORD: String(input.PAPERFLY_PASSWORD ?? ""),
      PAPERFLY_API_KEY: String(input.PAPERFLY_API_KEY ?? ""),
    });
    const row = await adminWriteTx(this.prisma, actor, async (tx) => {
      const created = await tx.courierAccount.create({
        data: {
          provider: "PAPERFLY",
          name: String(input.name ?? "ANAN Paperfly").trim().slice(0, 80),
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
          metadata: { provider: "PAPERFLY", savedFields: fields },
        },
      });
      return created;
    });
    return { account: await this.view(row as AccountRow), message: "Paperfly account saved. Run a connection test to prove the credentials." };
  }

  async update(
    actor: AdminWriteActor,
    id: string,
    input: { name?: string; isActive?: boolean; isDefault?: boolean; PAPERFLY_USERNAME?: string; PAPERFLY_PASSWORD?: string; PAPERFLY_API_KEY?: string },
  ) {
    const row = await this.requireRow(id);
    const credentialInput = {
      PAPERFLY_USERNAME: input.PAPERFLY_USERNAME,
      PAPERFLY_PASSWORD: input.PAPERFLY_PASSWORD,
      PAPERFLY_API_KEY: input.PAPERFLY_API_KEY,
    };
    const provided = Object.entries(credentialInput).filter(([, value]) => value !== undefined).map(([name]) => name);
    let credentialsEncrypted: string | undefined;
    let encryptedFields: string | undefined;
    let rotatedFields: string[] = [];
    if (provided.length > 0) {
      // A partial credential set is refused: rotating one field alone would
      // leave a mixed old/new login, so all three must arrive together.
      if (provided.length !== 3) {
        throw new BadRequestException("To change the Paperfly credentials, enter the user name, password and key together.");
      }
      const clean = {
        PAPERFLY_USERNAME: String(input.PAPERFLY_USERNAME ?? "").trim(),
        PAPERFLY_PASSWORD: String(input.PAPERFLY_PASSWORD ?? "").trim(),
        PAPERFLY_API_KEY: String(input.PAPERFLY_API_KEY ?? "").trim(),
      };
      if (missingPaperflyFields(clean).length) throw new BadRequestException("The Paperfly credentials are incomplete.");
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
        ...(credentialsEncrypted !== undefined ? { credentialsEncrypted, encryptedFields } : {}),
      },
    });
      await tx.adminAuditLog.create({
        data: {
          actorUserId: actor.userId,
          action: rotatedFields.length ? "COURIER_ACCOUNT_CREDENTIALS_UPDATED" : "COURIER_ACCOUNT_UPDATED",
          targetType: "CourierAccount",
          targetId: row.id,
          metadata: { provider: "PAPERFLY", fields: Object.keys(input), rotatedFields },
        },
      });
      return saved;
    });
    return {
      account: await this.view(updated as AccountRow),
      message: rotatedFields.length ? "Paperfly credentials updated. Run a connection test again." : "Paperfly account updated.",
    };
  }

  /** Prove the credentials with the documented tracking call for a dummy reference. */
  async test(actor: AdminWriteActor, id: string) {
    const row = await this.requireRow(id);
    const credentials = decryptCredentials(row.credentialsEncrypted);
    if (missingPaperflyFields(credentials).length) {
      throw new BadRequestException("Save the Paperfly credentials before testing.");
    }
    const started = Date.now();
    await recheckAdminWrite(this.prisma, actor);
    try {
      await this.client.probeConnection("PAPERFLY", { PAPERFLY: credentials });
      const latencyMs = Date.now() - started;
      await adminWriteTx(this.prisma, actor, async (tx) => {
        await tx.courierAccount.update({ where: { id: row.id }, data: { lastTestedAt: new Date(), lastTestError: null } });
        await tx.adminAuditLog.create({
          data: { actorUserId: actor.userId, action: "COURIER_ACCOUNT_TESTED", targetType: "CourierAccount", targetId: row.id, metadata: { provider: "PAPERFLY", ok: true } },
        });
      });
      await this.logHealth(actor, { accountId: row.id, action: "ACCOUNT_TEST", ok: true, statusCode: null, latencyMs, errorCode: null, message: "Tracking lookup accepted the credentials" });
      return { ok: true, message: "Paperfly accepted the credentials.", account: await this.view(await this.requireRow(row.id)) };
    } catch (error) {
      if (error instanceof UnauthorizedException || error instanceof ForbiddenException) throw error;
      const message = (error instanceof Error ? error.message : "Paperfly refused the credentials.").slice(0, 300);
      await adminWriteTx(this.prisma, actor, async (tx) => {
        await tx.courierAccount.update({ where: { id: row.id }, data: { lastTestedAt: new Date(), lastTestError: message } });
        await tx.adminAuditLog.create({
          data: { actorUserId: actor.userId, action: "COURIER_ACCOUNT_TESTED", targetType: "CourierAccount", targetId: row.id, metadata: { provider: "PAPERFLY", ok: false } },
        });
      });
      await this.logHealth(actor, { accountId: row.id, action: "ACCOUNT_TEST", ok: false, statusCode: null, latencyMs: Date.now() - started, errorCode: "PAPERFLY_TEST_FAILED", message });
      return { ok: false, message: `Paperfly refused the test: ${message}`, account: await this.view(await this.requireRow(row.id)) };
    }
  }

  /** Recent Paperfly webhook deliveries for the Admin inbox. No secret is stored or returned. */
  async webhooks() {
    const rows = await this.prisma.courierWebhookEvent.findMany({
      where: { provider: "PAPERFLY" },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return {
      events: rows.map((row) => ({
        id: row.id,
        eventName: row.eventName,
        consignment: row.consignment,
        status: row.status,
        processed: row.processed,
        processedAt: row.processedAt?.toISOString() ?? null,
        error: row.error,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  /** Paperfly COD rows split by account type. Delivered never means paid. */
  async cod() {
    const rows = await this.prisma.codSettlement.findMany({
      where: { shipment: { provider: "PAPERFLY" } },
      orderBy: { createdAt: "desc" },
      take: 200,
      include: {
        shipment: { select: { accountType: true, status: true, consignmentId: true, trackingNumber: true, providerStatus: true } },
      },
    });
    const remittances = await this.prisma.paperflyRemittance.findMany({ orderBy: { paidAt: "desc" }, take: 100 });
    return {
      settlements: rows.map((row) => ({
        id: row.id,
        sellerOrderId: row.sellerOrderId,
        accountType: row.accountType ?? row.shipment?.accountType ?? null,
        shipmentStatus: row.shipment?.status ?? null,
        trackingNumber: row.shipment?.trackingNumber ?? null,
        codStatus: row.status,
        expectedPaisa: row.expectedAmountPaisa.toString(),
        collectedPaisa: row.collectedAmountPaisa?.toString() ?? null,
        remittedPaisa: row.remittedAmountPaisa?.toString() ?? null,
        remittedAt: row.remittedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
      })),
      remittances: remittances.map((row) => ({
        id: row.id,
        accountType: row.accountType,
        paymentReference: row.paymentReference,
        amountPaisa: row.amountPaisa.toString(),
        paidAt: row.paidAt.toISOString(),
        note: row.note,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  /**
   * Record one Paperfly payout from provider evidence. A duplicate reference is
   * refused. The row is evidence of a payout only; it never marks a shipment
   * paid by itself and never touches the seller ledger.
   */
  async recordRemittance(
    actor: AdminWriteActor,
    input: { accountType: string; paymentReference: string; amountPaisa: string | number; paidAt: string; note?: string },
  ) {
    const accountType = String(input.accountType ?? "").toUpperCase();
    if (!["CENTRAL", "SELLER"].includes(accountType)) {
      throw new BadRequestException("Account type must be CENTRAL or SELLER.");
    }
    const paymentReference = String(input.paymentReference ?? "").trim();
    if (!paymentReference || paymentReference.length > 120) {
      throw new BadRequestException("Enter the provider payment reference (max 120 characters).");
    }
    const amount = Number(input.amountPaisa);
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isInteger(amount)) {
      throw new BadRequestException("Enter the remittance amount in paisa as a positive whole number.");
    }
    const paidAt = new Date(input.paidAt);
    if (Number.isNaN(paidAt.getTime())) throw new BadRequestException("Enter a valid payment date.");
    const existing = await this.prisma.paperflyRemittance.findUnique({ where: { paymentReference } });
    if (existing) throw new ConflictException("A remittance with this payment reference already exists.");
    const row = await adminWriteTx(this.prisma, actor, async (tx) => {
      const created = await tx.paperflyRemittance.create({
        data: {
          accountType,
          paymentReference,
          amountPaisa: BigInt(Math.round(amount)),
          paidAt,
          note: input.note?.trim().slice(0, 300) || null,
          recordedByUserId: actor.userId,
        },
      });
      await tx.adminAuditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "PAPERFLY_REMITTANCE_RECORDED",
          targetType: "PaperflyRemittance",
          targetId: created.id,
          metadata: { provider: "PAPERFLY", accountType, amountPaisa: String(amount) },
        },
      });
      return created;
    });
    return {
      remittance: {
        id: row.id,
        accountType: row.accountType,
        paymentReference: row.paymentReference,
        amountPaisa: row.amountPaisa.toString(),
        paidAt: row.paidAt.toISOString(),
      },
      message: "Paperfly remittance recorded.",
    };
  }

  /** Recent provider calls: action, status, duration and a short message only. */
  async health(id?: string) {
    const rows = await this.prisma.courierApiHealthLog.findMany({
      where: { provider: "PAPERFLY", ...(id ? { accountId: id } : {}) },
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
          provider: "PAPERFLY",
          action: input.action,
          ok: input.ok,
          statusCode: input.statusCode,
          latencyMs: input.latencyMs,
          errorCode: input.errorCode,
          message: input.message?.slice(0, 300) ?? null,
          accountId: input.accountId,
        },
      })),
      (error) => this.logger.warn(`Paperfly health log failed: ${error instanceof Error ? error.message : "unknown error"}`),
    );
  }
}
