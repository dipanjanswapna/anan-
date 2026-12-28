import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";
import {
  AddDigitalCodesDto,
  CancelDigitalSubscriptionDto,
  CreateDigitalProductDto,
  CreateDigitalSupplierDto,
  CreateDigitalTypeDto,
  DigitalOrderQueryDto,
  DigitalProductQueryDto,
  DigitalSubscriptionQueryDto,
  RenewDigitalSubscriptionDto,
  UpdateDigitalProductDto,
  UpdateDigitalSupplierDto,
  UpdateDigitalTypeDto,
} from "./dto/digital.dto";
import { encryptCode, hashCode } from "./digital-crypto";
import { DigitalAuth } from "./digital-auth";
import { DigitalFulfillmentService } from "./digital-fulfillment.service";
import { DIGITAL_PRODUCT_INCLUDE, productView, slugify } from "./digital-shared";
import { providerStatus } from "./digital-provider";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { lockAdminSessionForWrite } from "../customers/customer-session";

@Injectable()
export class DigitalAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: DigitalAuth,
    private readonly fulfillment: DigitalFulfillmentService,
  ) {}

  private async audit(
    actorId: string,
    action: string,
    targetType: string,
    targetId: string,
    metadata?: Prisma.InputJsonValue,
    client: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    await client.adminAuditLog.create({ data: { actorUserId: actorId, action, targetType, targetId, metadata } });
  }

  private async guard(tx: Prisma.TransactionClient, actor: { sessionId: string }) {
    await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.DIGITAL_MANAGE);
  }

  // ---------------------------------------------------------------- types

  async types(authorization?: string) {
    await this.auth.admin(authorization);
    const types = await this.prisma.digitalProductType.findMany({
      orderBy: { sortOrder: "asc" },
      include: { _count: { select: { products: true } } },
    });
    return { types: types.map((type) => ({ ...type, productCount: type._count.products, _count: undefined })) };
  }

  async createType(authorization: string | undefined, dto: CreateDigitalTypeDto) {
    const actor = await this.auth.admin(authorization);
    const exists = await this.prisma.digitalProductType.findUnique({ where: { code: dto.code }, select: { id: true } });
    if (exists) throw new ConflictException("A product type with this code already exists.");
    const type = await this.prisma.$transaction(async (tx) => {
      await this.guard(tx, actor);
      const created = await tx.digitalProductType.create({
      data: {
        code: dto.code,
        nameEn: dto.nameEn,
        nameBn: dto.nameBn,
        description: dto.description,
        defaultDeliveryMode: dto.defaultDeliveryMode,
        inputSchema: dto.inputSchema as unknown as Prisma.InputJsonValue,
        isActive: dto.isActive ?? true,
        sortOrder: dto.sortOrder ?? 0,
      },
      });
      await this.audit(actor.userId, "DIGITAL_TYPE_CREATED", "DIGITAL_PRODUCT_TYPE", created.id, { code: created.code }, tx);
      return created;
    });
    return { type, message: "Digital product type saved." };
  }

  async updateType(authorization: string | undefined, id: string, dto: UpdateDigitalTypeDto) {
    const actor = await this.auth.admin(authorization);
    const existing = await this.prisma.digitalProductType.findUnique({ where: { id }, select: { id: true } });
    if (!existing) throw new NotFoundException("Digital product type not found.");
    const type = await this.prisma.$transaction(async (tx) => {
      await this.guard(tx, actor);
      const updated = await tx.digitalProductType.update({
      where: { id },
      data: {
        ...(dto.nameEn !== undefined ? { nameEn: dto.nameEn } : {}),
        ...(dto.nameBn !== undefined ? { nameBn: dto.nameBn } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.defaultDeliveryMode ? { defaultDeliveryMode: dto.defaultDeliveryMode } : {}),
        ...(dto.inputSchema ? { inputSchema: dto.inputSchema as unknown as Prisma.InputJsonValue } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
      },
      });
      await this.audit(actor.userId, "DIGITAL_TYPE_UPDATED", "DIGITAL_PRODUCT_TYPE", updated.id, undefined, tx);
      return updated;
    });
    return { type, message: "Digital product type updated." };
  }

  // ------------------------------------------------------------- products

  async products(authorization: string | undefined, query: DigitalProductQueryDto) {
    await this.auth.admin(authorization);
    const where: Prisma.DigitalProductWhereInput = {
      ...(query.type ? { type: { code: query.type } } : {}),
      ...(query.search
        ? {
            OR: [
              { nameEn: { contains: query.search, mode: "insensitive" } },
              { slug: { contains: query.search, mode: "insensitive" } },
              { type: { nameEn: { contains: query.search, mode: "insensitive" } } },
            ],
          }
        : {}),
    };
    const [total, products, grouped] = await Promise.all([
      this.prisma.digitalProduct.count({ where }),
      this.prisma.digitalProduct.findMany({
        where,
        include: DIGITAL_PRODUCT_INCLUDE,
        orderBy: { updatedAt: "desc" },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.digitalProduct.groupBy({ by: ["status"], _count: { _all: true } }),
    ]);
    return {
      items: products.map((product) => productView(product, true)),
      total,
      page: query.page,
      limit: query.limit,
      counts: Object.fromEntries(grouped.map((row) => [row.status, row._count._all])),
    };
  }

  private async uniqueSlug(base: string, ignoreId?: string) {
    const root = slugify(base) || "digital-product";
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const candidate = attempt === 0 ? root : `${root}-${attempt + 1}`;
      const clash = await this.prisma.digitalProduct.findFirst({
        where: { slug: candidate, ...(ignoreId ? { id: { not: ignoreId } } : {}) },
        select: { id: true },
      });
      if (!clash) return candidate;
    }
    return `${root}-${Date.now().toString(36)}`;
  }

  private async uniqueSku(base: string) {
    const root = (slugify(base) || "digital").slice(0, 40).toUpperCase();
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const candidate = attempt === 0 ? `DGL-${root}` : `DGL-${root}-${attempt + 1}`;
      const clash = await this.prisma.digitalPlan.findUnique({ where: { sku: candidate }, select: { id: true } });
      if (!clash) return candidate;
    }
    return `DGL-${root}-${Date.now().toString(36).toUpperCase()}`;
  }

  private async validateProductInput(dto: CreateDigitalProductDto | UpdateDigitalProductDto, typeId?: string) {
    if (typeId) {
      const type = await this.prisma.digitalProductType.findUnique({ where: { id: typeId }, select: { id: true, isActive: true } });
      if (!type) throw new ConflictException("Choose a valid digital product type.");
      if (!type.isActive) throw new ConflictException("That digital product type is inactive.");
    }
    if (dto.pricePaisa !== undefined && dto.pricePaisa < 100) throw new ConflictException("Price must be at least ৳1.");
    if (dto.compareAtPricePaisa != null && dto.pricePaisa != null && dto.compareAtPricePaisa <= dto.pricePaisa) {
      throw new ConflictException("Compare-at price must be higher than the selling price.");
    }
    if (dto.status === "APPROVED" && dto.plans !== undefined && dto.plans.length === 0) {
      throw new ConflictException("An approved digital product needs at least one active plan.");
    }
    for (const plan of dto.plans ?? []) {
      if (plan.pricePaisa < 100) throw new ConflictException("Every plan price must be at least ৳1.");
      if (plan.costPaisa != null && plan.costPaisa > plan.pricePaisa) throw new ConflictException("Plan cost cannot be higher than its selling price.");
    }
  }

  async createProduct(authorization: string | undefined, dto: CreateDigitalProductDto) {
    const actor = await this.auth.admin(authorization);
    await this.validateProductInput(dto, dto.typeId);
    if (dto.sellerId) {
      const seller = await this.prisma.sellerProfile.findFirst({ where: { id: dto.sellerId, status: "APPROVED" }, select: { id: true } });
      if (!seller) throw new ConflictException("Choose an approved seller.");
    }
    const status = dto.status ?? "DRAFT";
    const plans = dto.plans?.length
      ? dto.plans
      : [{ name: "Standard", pricePaisa: dto.pricePaisa, costPaisa: dto.costPaisa ?? 0 }];
    const slug = dto.slug ? await this.uniqueSlug(dto.slug) : await this.uniqueSlug(dto.nameEn);
    const product = await this.prisma.$transaction(
      async (tx) => {
        await this.guard(tx, actor);
        const created = await tx.digitalProduct.create({
          data: {
            typeId: dto.typeId,
            sellerId: dto.sellerId ?? null,
            nameEn: dto.nameEn,
            nameBn: dto.nameBn,
            slug,
            shortDescription: dto.shortDescription,
            description: dto.description,
            instructions: dto.instructions,
            terms: dto.terms,
            deliveryMode: dto.deliveryMode,
            supplierKey: dto.supplierKey,
            downloadUrl: dto.downloadUrl,
            imageUrl: dto.imageUrl,
            region: dto.region,
            seoTitle: dto.seoTitle?.trim() || null,
            seoDescription: dto.seoDescription?.trim() || null,
            pricePaisa: BigInt(dto.pricePaisa),
            compareAtPricePaisa: dto.compareAtPricePaisa != null ? BigInt(dto.compareAtPricePaisa) : null,
            costPaisa: BigInt(dto.costPaisa ?? 0),
            slaMinutes: dto.slaMinutes ?? 15,
            refundable: dto.refundable ?? true,
            status,
            featured: dto.featured ?? false,
            sortOrder: dto.sortOrder ?? 0,
            createdByUserId: actor.userId,
          },
        });
        let index = 0;
        for (const plan of plans) {
          await tx.digitalPlan.create({
            data: {
              productId: created.id,
              name: plan.name,
              sku: plan.sku ?? (await this.uniqueSku(`${dto.nameEn}-${plan.name}`)),
              pricePaisa: BigInt(plan.pricePaisa),
              costPaisa: BigInt(plan.costPaisa ?? 0),
              durationDays: plan.durationDays,
              stockLabel: plan.stockLabel,
              isActive: plan.isActive ?? true,
              sortOrder: plan.sortOrder ?? index,
            },
          });
          index += 1;
        }
        return tx.digitalProduct.findUniqueOrThrow({ where: { id: created.id }, include: DIGITAL_PRODUCT_INCLUDE });
      },
      { isolationLevel: "Serializable" },
    );
    await this.audit(actor.userId, "DIGITAL_PRODUCT_CREATED", "DIGITAL_PRODUCT", product.id, { status });
    return {
      product: productView(product, true),
      message: status === "APPROVED" ? "Digital product created and published." : "Digital product saved as a draft.",
    };
  }

  async updateProduct(authorization: string | undefined, id: string, dto: UpdateDigitalProductDto) {
    const actor = await this.auth.admin(authorization);
    const existing = await this.prisma.digitalProduct.findUnique({ where: { id }, select: { id: true, nameEn: true } });
    if (!existing) throw new NotFoundException("Digital product not found.");
    await this.validateProductInput(dto, dto.typeId);
    const product = await this.prisma.$transaction(
      async (tx) => {
        await this.guard(tx, actor);
        await tx.digitalProduct.update({
          where: { id },
          data: {
            ...(dto.typeId ? { typeId: dto.typeId } : {}),
            ...(dto.sellerId !== undefined ? { sellerId: dto.sellerId || null } : {}),
            ...(dto.nameEn !== undefined ? { nameEn: dto.nameEn } : {}),
            ...(dto.nameBn !== undefined ? { nameBn: dto.nameBn } : {}),
            ...(dto.shortDescription !== undefined ? { shortDescription: dto.shortDescription } : {}),
            ...(dto.description !== undefined ? { description: dto.description } : {}),
            ...(dto.instructions !== undefined ? { instructions: dto.instructions } : {}),
            ...(dto.terms !== undefined ? { terms: dto.terms } : {}),
            ...(dto.deliveryMode ? { deliveryMode: dto.deliveryMode } : {}),
            ...(dto.supplierKey !== undefined ? { supplierKey: dto.supplierKey || null } : {}),
            ...(dto.downloadUrl !== undefined ? { downloadUrl: dto.downloadUrl || null } : {}),
            ...(dto.imageUrl !== undefined ? { imageUrl: dto.imageUrl || null } : {}),
            ...(dto.region !== undefined ? { region: dto.region || null } : {}),
            ...(dto.seoTitle !== undefined ? { seoTitle: dto.seoTitle?.trim() || null } : {}),
            ...(dto.seoDescription !== undefined ? { seoDescription: dto.seoDescription?.trim() || null } : {}),
            ...(dto.pricePaisa !== undefined ? { pricePaisa: BigInt(dto.pricePaisa) } : {}),
            ...(dto.compareAtPricePaisa !== undefined ? { compareAtPricePaisa: BigInt(dto.compareAtPricePaisa) } : {}),
            ...(dto.costPaisa !== undefined ? { costPaisa: BigInt(dto.costPaisa) } : {}),
            ...(dto.slaMinutes !== undefined ? { slaMinutes: dto.slaMinutes } : {}),
            ...(dto.refundable !== undefined ? { refundable: dto.refundable } : {}),
            ...(dto.status ? { status: dto.status } : {}),
            ...(dto.featured !== undefined ? { featured: dto.featured } : {}),
            ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
          },
        });
        for (const plan of dto.plans ?? []) {
          if (plan.id) {
            const owned = await tx.digitalPlan.findFirst({ where: { id: plan.id, productId: id }, select: { id: true } });
            if (!owned) throw new ConflictException("A plan does not belong to this product.");
            await tx.digitalPlan.update({
              where: { id: plan.id },
              data: {
                name: plan.name,
                pricePaisa: BigInt(plan.pricePaisa),
                costPaisa: BigInt(plan.costPaisa ?? 0),
                durationDays: plan.durationDays,
                stockLabel: plan.stockLabel,
                isActive: plan.isActive ?? true,
                sortOrder: plan.sortOrder ?? 0,
              },
            });
          } else {
            await tx.digitalPlan.create({
              data: {
                productId: id,
                name: plan.name,
                sku: plan.sku ?? (await this.uniqueSku(`${dto.nameEn ?? existing.nameEn}-${plan.name}`)),
                pricePaisa: BigInt(plan.pricePaisa),
                costPaisa: BigInt(plan.costPaisa ?? 0),
                durationDays: plan.durationDays,
                stockLabel: plan.stockLabel,
                isActive: plan.isActive ?? true,
                sortOrder: plan.sortOrder ?? 0,
              },
            });
          }
        }
        return tx.digitalProduct.findUniqueOrThrow({ where: { id }, include: DIGITAL_PRODUCT_INCLUDE });
      },
      { isolationLevel: "Serializable" },
    );
    await this.audit(actor.userId, "DIGITAL_PRODUCT_UPDATED", "DIGITAL_PRODUCT", product.id, dto.status ? { status: dto.status } : undefined);
    return { product: productView(product, true), message: "Digital product updated." };
  }

  // ---------------------------------------------------------------- codes

  async codes(authorization: string | undefined, productId: string) {
    await this.auth.admin(authorization);
    const product = await this.prisma.digitalProduct.findUnique({ where: { id: productId }, select: { id: true, nameEn: true } });
    if (!product) throw new NotFoundException("Digital product not found.");
    const codes = await this.prisma.digitalCode.findMany({
      where: { productId },
      orderBy: { createdAt: "desc" },
      take: 200,
      select: { id: true, label: true, status: true, planId: true, orderItemId: true, reservedAt: true, deliveredAt: true, createdAt: true },
    });
    const grouped = await this.prisma.digitalCode.groupBy({ by: ["status"], where: { productId }, _count: { _all: true } });
    return {
      product,
      codes: codes.map((code) => ({
        ...code,
        reservedAt: code.reservedAt?.toISOString() ?? null,
        deliveredAt: code.deliveredAt?.toISOString() ?? null,
        createdAt: code.createdAt.toISOString(),
      })),
      counts: Object.fromEntries(grouped.map((row) => [row.status, row._count._all])),
    };
  }

  async addCodes(authorization: string | undefined, productId: string, dto: AddDigitalCodesDto) {
    const actor = await this.auth.admin(authorization);
    const product = await this.prisma.digitalProduct.findUnique({ where: { id: productId }, select: { id: true } });
    if (!product) throw new NotFoundException("Digital product not found.");
    if (dto.planId) {
      const plan = await this.prisma.digitalPlan.findFirst({ where: { id: dto.planId, productId }, select: { id: true } });
      if (!plan) throw new ConflictException("That plan does not belong to this product.");
    }
    const seen = new Set<string>();
    const normalized: { code: string; hash: string }[] = [];
    for (const raw of dto.codes) {
      const code = raw.trim();
      if (!code) continue;
      const hash = hashCode(code);
      if (seen.has(hash)) continue;
      seen.add(hash);
      normalized.push({ code, hash });
    }
    if (!normalized.length) throw new ConflictException("Add at least one non-empty code.");
    const duplicates = await this.prisma.digitalCode.findMany({ where: { codeHash: { in: normalized.map((row) => row.hash) } }, select: { codeHash: true } });
    const duplicateHashes = new Set(duplicates.map((code) => code.codeHash));
    const fresh = normalized.filter((row) => !duplicateHashes.has(row.hash));
    if (!fresh.length) throw new ConflictException("All of those codes already exist.");
    await this.prisma.$transaction(async (tx) => {
      await this.guard(tx, actor);
      for (const row of fresh) {
        await tx.digitalCode.create({
          data: { productId, planId: dto.planId ?? null, codeEncrypted: encryptCode(row.code), codeHash: row.hash, label: dto.label ?? null },
        });
      }
    });
    await this.audit(actor.userId, "DIGITAL_CODES_ADDED", "DIGITAL_PRODUCT", productId, { added: fresh.length, skipped: normalized.length - fresh.length });
    return { added: fresh.length, skipped: normalized.length - fresh.length, message: `${fresh.length} code(s) added to secure stock.` };
  }

  // --------------------------------------------------------------- orders

  private orderWhere(query: DigitalOrderQueryDto): Prisma.DigitalOrderWhereInput {
    return {
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { orderNumber: { contains: query.search, mode: "insensitive" } },
              { user: { phone: { contains: query.search } } },
              { user: { name: { contains: query.search, mode: "insensitive" } } },
              { user: { email: { contains: query.search, mode: "insensitive" } } },
            ],
          }
        : {}),
    };
  }

  async orders(authorization: string | undefined, query: DigitalOrderQueryDto) {
    await this.auth.admin(authorization);
    const where = this.orderWhere(query);
    const [total, orders, grouped] = await Promise.all([
      this.prisma.digitalOrder.count({ where }),
      this.prisma.digitalOrder.findMany({
        where,
        include: {
          user: { select: { name: true, phone: true } },
          lines: { select: { id: true, productNameEn: true, planName: true, quantity: true, fulfillmentStatus: true, lastError: true } },
        },
        orderBy: { createdAt: "desc" },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.digitalOrder.groupBy({ by: ["status"], _count: { _all: true } }),
    ]);
    return {
      items: orders.map((order) => ({
        id: order.id,
        orderNumber: order.orderNumber,
        status: order.status,
        paymentMethod: order.paymentMethod,
        totalPaisa: Number(order.totalPaisa),
        customer: order.user,
        items: order.lines,
        createdAt: order.createdAt.toISOString(),
      })),
      total,
      page: query.page,
      limit: query.limit,
      counts: Object.fromEntries(grouped.map((row) => [row.status, row._count._all])),
    };
  }

  async order(authorization: string | undefined, id: string) {
    await this.auth.admin(authorization);
    return { order: await this.fulfillment.load(id, "admin") };
  }

  async summary(authorization?: string) {
    await this.auth.admin(authorization);
    const [orderCounts, productCounts, codes, lowStock, ledger, providerItems, subscriptionCounts, refunds] = await Promise.all([
      this.prisma.digitalOrder.groupBy({ by: ["status"], _count: { _all: true } }),
      this.prisma.digitalProduct.groupBy({ by: ["status"], _count: { _all: true } }),
      this.prisma.digitalCode.groupBy({ by: ["status"], _count: { _all: true } }),
      this.prisma.digitalProduct.findMany({
        where: { deliveryMode: "CODE_POOL", status: "APPROVED" },
        select: { id: true, nameEn: true, slug: true, _count: { select: { codes: { where: { status: "AVAILABLE" } } } } },
        take: 100,
      }),
      this.prisma.digitalLedgerEntry.groupBy({ by: ["kind"], _sum: { amountPaisa: true, costPaisa: true } }),
      this.prisma.digitalOrderItem.groupBy({
        by: ["fulfillmentStatus"],
        where: { product: { deliveryMode: "PROVIDER_API" }, attempts: { gt: 0 } },
        _count: { _all: true },
      }),
      this.prisma.digitalSubscription.groupBy({ by: ["status"], _count: { _all: true } }),
      this.prisma.digitalRefund.aggregate({ _count: { _all: true }, _sum: { amountPaisa: true } }),
    ]);
    const sale = ledger.find((row) => row.kind === "SALE");
    const refunded = ledger.find((row) => row.kind === "REFUND");
    const revenuePaisa = (sale?._sum.amountPaisa ?? BigInt(0)) - (refunded?._sum.amountPaisa ?? BigInt(0));
    const costPaisa = sale?._sum.costPaisa ?? BigInt(0);
    const providerDelivered = providerItems.filter((row) => row.fulfillmentStatus === "SUCCEEDED").reduce((sum, row) => sum + row._count._all, 0);
    const providerAttempted = providerItems.reduce((sum, row) => sum + row._count._all, 0);
    return {
      orders: Object.fromEntries(orderCounts.map((row) => [row.status, row._count._all])),
      products: Object.fromEntries(productCounts.map((row) => [row.status, row._count._all])),
      codes: Object.fromEntries(codes.map((row) => [row.status, row._count._all])),
      lowStock: lowStock
        .filter((product) => product._count.codes < 5)
        .map((product) => ({ id: product.id, nameEn: product.nameEn, slug: product.slug, available: product._count.codes })),
      finance: {
        revenuePaisa: Number(revenuePaisa),
        costPaisa: Number(costPaisa),
        marginPaisa: Number(revenuePaisa - costPaisa),
        refundedPaisa: Number(refunds._sum.amountPaisa ?? 0),
        refundCount: refunds._count._all,
      },
      subscriptions: Object.fromEntries(subscriptionCounts.map((row) => [row.status, row._count._all])),
      providers: {
        configured: providerStatus(),
        attempted: providerAttempted,
        delivered: providerDelivered,
        successRate: providerAttempted ? Math.round((providerDelivered / providerAttempted) * 100) : null,
      },
    };
  }

  async markPaid(authorization: string | undefined, id: string, reference?: string) {
    const actor = await this.auth.admin(authorization);
    const order = await this.fulfillment.markPaid(id, actor, reference);
    await this.audit(actor.userId, "DIGITAL_PAYMENT_VERIFIED", "DIGITAL_ORDER", id, { reference: reference ?? null });
    return { order, message: "Payment recorded and fulfilment started." };
  }

  /**
   * Settle one stuck delivery claim without waiting for the worker sweep.
   * Same rules as the worker: a live claim is refused and a provider item still
   * needs a supplier check before any retry.
   */
  async releaseClaim(authorization: string | undefined, id: string, itemId: string) {
    const actor = await this.auth.admin(authorization);
    const result = await this.fulfillment.releaseStuckClaim(id, itemId, actor);
    await this.audit(actor.userId, "DIGITAL_CLAIM_RELEASED", "DIGITAL_ORDER", id, { itemId, outcome: result.outcome });
    return result;
  }

  async retry(authorization: string | undefined, id: string, options: { confirmSupplierChecked?: boolean } = {}) {
    const actor = await this.auth.admin(authorization);
    const order = await this.fulfillment.retry(id, actor, options);
    await this.audit(actor.userId, "DIGITAL_FULFILLMENT_RETRIED", "DIGITAL_ORDER", id);
    return { order, message: "Fulfilment retried." };
  }

  async deliver(authorization: string | undefined, id: string, itemId: string, note: string) {
    const actor = await this.auth.admin(authorization);
    const order = await this.fulfillment.deliverManually(id, itemId, actor, note);
    await this.audit(actor.userId, "DIGITAL_MANUAL_DELIVERY", "DIGITAL_ORDER_ITEM", itemId, { orderId: id });
    return { order, message: "Delivery recorded." };
  }

  async refund(authorization: string | undefined, id: string, note?: string) {
    const actor = await this.auth.admin(authorization);
    const order = await this.fulfillment.refund(id, actor, note);
    await this.audit(actor.userId, "DIGITAL_ORDER_REFUNDED", "DIGITAL_ORDER", id, { note: note ?? null });
    return { order, message: "Refund recorded." };
  }

  // -------------------------------------------------------------- suppliers

  async suppliers(authorization?: string) {
    await this.auth.admin(authorization);
    const suppliers = await this.prisma.digitalSupplier.findMany({ orderBy: { name: "asc" } });
    const configured = new Set(providerStatus());
    return {
      suppliers: suppliers.map((supplier) => ({
        ...supplier,
        createdAt: supplier.createdAt.toISOString(),
        updatedAt: supplier.updatedAt.toISOString(),
        adapterConfigured: configured.has(supplier.key.toLowerCase()),
      })),
      adapters: providerStatus(),
    };
  }

  async createSupplier(authorization: string | undefined, dto: CreateDigitalSupplierDto) {
    const actor = await this.auth.admin(authorization);
    const exists = await this.prisma.digitalSupplier.findUnique({ where: { key: dto.key }, select: { id: true } });
    if (exists) throw new ConflictException("A supplier with this key already exists.");
    const supplier = await this.prisma.$transaction(async (tx) => {
      await this.guard(tx, actor);
      const created = await tx.digitalSupplier.create({
      data: {
        key: dto.key,
        name: dto.name,
        kind: dto.kind ?? "MANUAL",
        contactNote: dto.contactNote,
        isActive: dto.isActive ?? true,
      },
      });
      await this.audit(actor.userId, "DIGITAL_SUPPLIER_CREATED", "DIGITAL_SUPPLIER", created.id, { key: created.key }, tx);
      return created;
    });
    return { supplier, message: "Supplier saved. Provider credentials stay in deployment environment variables." };
  }

  async updateSupplier(authorization: string | undefined, id: string, dto: UpdateDigitalSupplierDto) {
    const actor = await this.auth.admin(authorization);
    const existing = await this.prisma.digitalSupplier.findUnique({ where: { id }, select: { id: true } });
    if (!existing) throw new NotFoundException("Supplier not found.");
    const supplier = await this.prisma.$transaction(async (tx) => {
      await this.guard(tx, actor);
      const updated = await tx.digitalSupplier.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.kind !== undefined ? { kind: dto.kind } : {}),
        ...(dto.contactNote !== undefined ? { contactNote: dto.contactNote } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
      });
      await this.audit(actor.userId, "DIGITAL_SUPPLIER_UPDATED", "DIGITAL_SUPPLIER", id, { isActive: updated.isActive }, tx);
      return updated;
    });
    return { supplier, message: "Supplier updated." };
  }

  // ---------------------------------------------------------- subscriptions

  private subscriptionEffectiveStatus(status: string, expiresAt: Date): string {
    if (status === "CANCELLED") return "CANCELLED";
    if (status === "EXPIRED" || expiresAt.getTime() <= Date.now()) return "EXPIRED";
    if (expiresAt.getTime() - Date.now() <= 7 * 24 * 60 * 60 * 1000) return "EXPIRING";
    return "ACTIVE";
  }

  async subscriptions(authorization: string | undefined, query: DigitalSubscriptionQueryDto) {
    await this.auth.admin(authorization);
    const subscriptions = await this.prisma.digitalSubscription.findMany({
      include: {
        user: { select: { id: true, name: true, phone: true, email: true } },
        product: { select: { nameEn: true, slug: true } },
        plan: { select: { name: true } },
        order: { select: { orderNumber: true } },
        renewals: { orderBy: { createdAt: "desc" }, take: 10 },
      },
      orderBy: { expiresAt: "asc" },
      take: 200,
    });
    const mapped = subscriptions.map((subscription) => ({
      id: subscription.id,
      status: this.subscriptionEffectiveStatus(subscription.status, subscription.expiresAt),
      storedStatus: subscription.status,
      autoRenew: subscription.autoRenew,
      consentAt: subscription.consentAt?.toISOString() ?? null,
      startsAt: subscription.startsAt.toISOString(),
      expiresAt: subscription.expiresAt.toISOString(),
      durationDays: subscription.durationDays,
      renewalPricePaisa: Number(subscription.renewalPricePaisa),
      cancelledAt: subscription.cancelledAt?.toISOString() ?? null,
      customer: subscription.user,
      product: subscription.product,
      plan: subscription.plan,
      orderNumber: subscription.order.orderNumber,
      renewals: subscription.renewals.map((renewal) => ({
        id: renewal.id,
        status: renewal.status,
        amountPaisa: Number(renewal.amountPaisa),
        periodStart: renewal.periodStart.toISOString(),
        periodEnd: renewal.periodEnd.toISOString(),
        paymentReference: renewal.paymentReference,
        createdAt: renewal.createdAt.toISOString(),
      })),
    }));
    const counts: Record<string, number> = { ACTIVE: 0, EXPIRING: 0, CANCELLED: 0, EXPIRED: 0 };
    for (const subscription of mapped) counts[subscription.status] = (counts[subscription.status] ?? 0) + 1;
    return {
      subscriptions: query.status ? mapped.filter((subscription) => subscription.status === query.status) : mapped,
      counts,
    };
  }

  async renewSubscription(authorization: string | undefined, id: string, dto: RenewDigitalSubscriptionDto) {
    const actor = await this.auth.admin(authorization);
    const result = await this.prisma.$transaction(async (tx) => {
      await this.guard(tx, actor);
      const subscription = await tx.digitalSubscription.findUnique({ where: { id } });
      if (!subscription) throw new NotFoundException("Subscription not found.");
      if (subscription.status === "CANCELLED") throw new ConflictException("A cancelled subscription must be restored before renewal.");
      const now = new Date();
      const periodStart = subscription.expiresAt.getTime() > now.getTime() ? subscription.expiresAt : now;
      const periodEnd = new Date(periodStart.getTime() + subscription.durationDays * 24 * 60 * 60 * 1000);
      const renewal = await tx.digitalRenewal.create({
        data: {
          subscriptionId: id,
          status: "PAID",
          amountPaisa: subscription.renewalPricePaisa,
          periodStart,
          periodEnd,
          paymentReference: dto.paymentReference?.trim() || null,
          note: dto.note?.trim() || "Renewal payment verified by ANAN.",
          processedByUserId: actor.userId,
        },
      });
      const updated = await tx.digitalSubscription.update({
        where: { id },
        data: { status: "ACTIVE", expiresAt: periodEnd, cancelledAt: null },
      });
      await tx.digitalLedgerEntry.create({
        data: {
          dedupeKey: `RENEWAL:${renewal.id}`,
          kind: "SALE",
          orderId: subscription.orderId,
          amountPaisa: subscription.renewalPricePaisa,
          costPaisa: BigInt(0),
          note: `Subscription renewal for ${subscription.id}. Supplier cost is reconciled separately.`,
        },
      });
      await tx.digitalOrderEvent.create({
        data: {
          orderId: subscription.orderId,
          actorUserId: actor.userId,
          actorRole: actor.role,
          eventType: "SUBSCRIPTION_RENEWED",
          note: `Renewed until ${periodEnd.toISOString()}.`,
        },
      });
      return { renewal, subscription: updated };
    });
    await this.audit(actor.userId, "DIGITAL_SUBSCRIPTION_RENEWED", "DIGITAL_SUBSCRIPTION", id, { periodEnd: result.subscription.expiresAt.toISOString() });
    return {
      renewal: { ...result.renewal, amountPaisa: Number(result.renewal.amountPaisa) },
      subscription: { ...result.subscription, renewalPricePaisa: Number(result.subscription.renewalPricePaisa) },
      message: "Renewal recorded and the subscription extended.",
    };
  }

  async cancelSubscription(authorization: string | undefined, id: string, dto: CancelDigitalSubscriptionDto) {
    const actor = await this.auth.admin(authorization);
    const subscription = await this.prisma.digitalSubscription.findUnique({ where: { id }, select: { id: true, orderId: true, status: true } });
    if (!subscription) throw new NotFoundException("Subscription not found.");
    if (subscription.status === "CANCELLED") throw new ConflictException("This subscription is already cancelled.");
    await this.prisma.$transaction(async (tx) => {
      await this.guard(tx, actor);
      await tx.digitalSubscription.update({ where: { id }, data: { status: "CANCELLED", cancelledAt: new Date() } });
      await tx.digitalRenewal.updateMany({ where: { subscriptionId: id, status: "PENDING" }, data: { status: "CANCELLED", note: dto.note?.trim() || "Cancelled by ANAN." } });
      await tx.digitalOrderEvent.create({
        data: {
          orderId: subscription.orderId,
          actorUserId: actor.userId,
          actorRole: actor.role,
          eventType: "SUBSCRIPTION_CANCELLED",
          note: dto.note?.trim() || "Subscription cancelled.",
        },
      });
    });
    await this.audit(actor.userId, "DIGITAL_SUBSCRIPTION_CANCELLED", "DIGITAL_SUBSCRIPTION", id);
    return { message: "Subscription cancelled. Access already delivered is not revoked by this action." };
  }

  async ledger(authorization: string | undefined) {
    await this.auth.admin(authorization);
    const entries = await this.prisma.digitalLedgerEntry.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { order: { select: { orderNumber: true } } },
    });
    return {
      entries: entries.map((entry) => ({
        id: entry.id,
        kind: entry.kind,
        amountPaisa: Number(entry.amountPaisa),
        costPaisa: Number(entry.costPaisa),
        currency: entry.currency,
        note: entry.note,
        orderNumber: entry.order?.orderNumber ?? null,
        createdAt: entry.createdAt.toISOString(),
      })),
    };
  }
}
