import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";
import {
  AddDigitalCodesDto,
  CreateDigitalProductDto,
  CreateDigitalTypeDto,
  DigitalOrderQueryDto,
  DigitalProductQueryDto,
  UpdateDigitalProductDto,
  UpdateDigitalTypeDto,
} from "./dto/digital.dto";
import { encryptCode, hashCode } from "./digital-crypto";
import { DigitalAuth } from "./digital-auth";
import { DigitalFulfillmentService } from "./digital-fulfillment.service";
import { DIGITAL_PRODUCT_INCLUDE, productView, slugify } from "./digital-shared";

@Injectable()
export class DigitalAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: DigitalAuth,
    private readonly fulfillment: DigitalFulfillmentService,
  ) {}

  private async audit(actorId: string, action: string, targetType: string, targetId: string, metadata?: Prisma.InputJsonValue) {
    await this.prisma.adminAuditLog.create({ data: { actorUserId: actorId, action, targetType, targetId, metadata } });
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
    const type = await this.prisma.digitalProductType.create({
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
    await this.audit(actor.userId, "DIGITAL_TYPE_CREATED", "DIGITAL_PRODUCT_TYPE", type.id, { code: type.code });
    return { type, message: "Digital product type saved." };
  }

  async updateType(authorization: string | undefined, id: string, dto: UpdateDigitalTypeDto) {
    const actor = await this.auth.admin(authorization);
    const existing = await this.prisma.digitalProductType.findUnique({ where: { id }, select: { id: true } });
    if (!existing) throw new NotFoundException("Digital product type not found.");
    const type = await this.prisma.digitalProductType.update({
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
    await this.audit(actor.userId, "DIGITAL_TYPE_UPDATED", "DIGITAL_PRODUCT_TYPE", type.id);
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
    await this.prisma.$transaction(
      fresh.map((row) =>
        this.prisma.digitalCode.create({
          data: { productId, planId: dto.planId ?? null, codeEncrypted: encryptCode(row.code), codeHash: row.hash, label: dto.label ?? null },
        }),
      ),
    );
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
          items: { select: { id: true, productNameEn: true, planName: true, quantity: true, fulfillmentStatus: true, lastError: true } },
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
        items: order.items,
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
    const [orderCounts, productCounts, codes, lowStock] = await Promise.all([
      this.prisma.digitalOrder.groupBy({ by: ["status"], _count: { _all: true } }),
      this.prisma.digitalProduct.groupBy({ by: ["status"], _count: { _all: true } }),
      this.prisma.digitalCode.groupBy({ by: ["status"], _count: { _all: true } }),
      this.prisma.digitalProduct.findMany({
        where: { deliveryMode: "CODE_POOL", status: "APPROVED" },
        select: { id: true, nameEn: true, slug: true, _count: { select: { codes: { where: { status: "AVAILABLE" } } } } },
        take: 100,
      }),
    ]);
    return {
      orders: Object.fromEntries(orderCounts.map((row) => [row.status, row._count._all])),
      products: Object.fromEntries(productCounts.map((row) => [row.status, row._count._all])),
      codes: Object.fromEntries(codes.map((row) => [row.status, row._count._all])),
      lowStock: lowStock
        .filter((product) => product._count.codes < 5)
        .map((product) => ({ id: product.id, nameEn: product.nameEn, slug: product.slug, available: product._count.codes })),
    };
  }

  async markPaid(authorization: string | undefined, id: string, reference?: string) {
    const actor = await this.auth.admin(authorization);
    const order = await this.fulfillment.markPaid(id, actor, reference);
    await this.audit(actor.userId, "DIGITAL_PAYMENT_VERIFIED", "DIGITAL_ORDER", id, { reference: reference ?? null });
    return { order, message: "Payment recorded and fulfilment started." };
  }

  async retry(authorization: string | undefined, id: string) {
    const actor = await this.auth.admin(authorization);
    const order = await this.fulfillment.retry(id, actor);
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

  async suppliers(authorization?: string) {
    await this.auth.admin(authorization);
    return { suppliers: await this.prisma.digitalSupplier.findMany({ orderBy: { name: "asc" } }) };
  }
}
