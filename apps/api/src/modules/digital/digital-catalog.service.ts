import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { randomInt } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { CreateDigitalOrderDto, DigitalProductQueryDto } from "./dto/digital.dto";
import { DigitalAuth } from "./digital-auth";
import { PromotionsService } from "../promotions/promotions.service";
import { DIGITAL_PRODUCT_INCLUDE, ORDER_INCLUDE, orderView, productView, sanitizeInput } from "./digital-shared";
import { lockSessionForWrite } from "../customers/customer-session";

function effectiveSubscriptionStatus(status: string, expiresAt: Date): string {
  if (status === "CANCELLED") return "CANCELLED";
  if (status === "EXPIRED" || expiresAt.getTime() <= Date.now()) return "EXPIRED";
  if (expiresAt.getTime() - Date.now() <= 7 * 24 * 60 * 60 * 1000) return "EXPIRING";
  return "ACTIVE";
}

@Injectable()
export class DigitalCatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: DigitalAuth,
    private readonly promotions: PromotionsService,
  ) {}

  async list(query: DigitalProductQueryDto) {
    const where = {
      status: "APPROVED" as const,
      type: { isActive: true },
      plans: { some: { isActive: true } },
      ...(query.type ? { type: { code: query.type, isActive: true } } : {}),
      ...(query.search
        ? {
            OR: [
              { nameEn: { contains: query.search, mode: "insensitive" as const } },
              { nameBn: { contains: query.search, mode: "insensitive" as const } },
              { shortDescription: { contains: query.search, mode: "insensitive" as const } },
              { type: { nameEn: { contains: query.search, mode: "insensitive" as const } } },
            ],
          }
        : {}),
    };
    const [total, products] = await Promise.all([
      this.prisma.digitalProduct.count({ where }),
      this.prisma.digitalProduct.findMany({
        where,
        include: DIGITAL_PRODUCT_INCLUDE,
        orderBy: [{ featured: "desc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    return { items: products.map((product) => productView(product)), total, page: query.page, limit: query.limit };
  }

  async types() {
    const types = await this.prisma.digitalProductType.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: "asc" },
      include: { _count: { select: { products: { where: { status: "APPROVED" } } } } },
    });
    return {
      types: types.map((type) => ({
        id: type.id,
        code: type.code,
        nameEn: type.nameEn,
        nameBn: type.nameBn,
        description: type.description,
        count: type._count.products,
      })),
    };
  }

  async detail(slug: string) {
    const product = await this.prisma.digitalProduct.findFirst({
      where: { slug, status: "APPROVED", type: { isActive: true } },
      include: DIGITAL_PRODUCT_INCLUDE,
    });
    if (!product) throw new NotFoundException("Digital product not found.");
    return { product: productView(product) };
  }

  private orderNumber(): string {
    const now = new Date();
    const stamp = `${String(now.getFullYear()).slice(2)}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
    return `AND-${stamp}-${randomInt(100000, 999999)}`;
  }

  async createOrder(authorization: string | undefined, dto: CreateDigitalOrderDto) {
    const customer = await this.auth.customer(authorization);
    const existing = await this.prisma.digitalOrder.findUnique({
      where: { userId_idempotencyKey: { userId: customer.userId, idempotencyKey: dto.idempotencyKey } },
      include: ORDER_INCLUDE,
    });
    if (existing) {
      await this.prisma.$transaction((tx) => lockSessionForWrite(tx, customer.sessionId));
      return { order: orderView(existing, "customer"), duplicate: true };
    }

    const planIds = dto.items.map((item) => item.planId);
    if (new Set(planIds).size !== planIds.length) throw new ConflictException("Each plan can appear only once in an order.");
    const plans = await this.prisma.digitalPlan.findMany({
      where: { id: { in: planIds }, isActive: true, product: { status: "APPROVED", type: { isActive: true } } },
      include: { product: { include: { type: true } } },
    });
    if (plans.length !== planIds.length) throw new ConflictException("One of the selected plans is no longer available.");

    if (dto.autoRenew && !dto.autoRenewConsent) {
      throw new ConflictException("Auto-renew needs explicit customer consent. Leave it off to buy a one-time term.");
    }
    if (dto.autoRenew && !plans.some((plan) => plan.durationDays != null && plan.durationDays > 0)) {
      throw new ConflictException("Auto-renew is available only for subscription plans with a term.");
    }

    const prepared = dto.items.map((item) => {
      const plan = plans.find((candidate) => candidate.id === item.planId);
      if (!plan) throw new ConflictException("Plan not found.");
      const quantity = item.quantity ?? 1;
      if (plan.product.deliveryMode === "CODE_POOL" && quantity !== 1) {
        throw new ConflictException(`${plan.product.nameEn} is delivered as one code per line. Add another line for a second code.`);
      }
      return {
        plan,
        quantity,
        input: sanitizeInput(plan.product.type.inputSchema, item.input),
        lineTotalPaisa: plan.pricePaisa * BigInt(quantity),
        unitCostPaisa: plan.costPaisa ?? plan.product.costPaisa,
      };
    });
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        const order = await this.prisma.$transaction(
          async (tx) => {
            await lockSessionForWrite(tx, customer.sessionId);
            const quote = await this.promotions.quote(tx, {
              userId: customer.userId,
              channel: "DIGITAL",
              promoCode: dto.promoCode,
              lines: prepared.map((line) => ({
                key: line.plan.id,
                channel: "DIGITAL" as const,
                productId: line.plan.productId,
                planId: line.plan.id,
                typeCode: line.plan.product.type.code,
                name: `${line.plan.product.nameEn} — ${line.plan.name}`,
                unitPricePaisa: line.plan.pricePaisa,
                quantity: line.quantity,
              })),
            });
            const created = await tx.digitalOrder.create({
              data: {
                orderNumber: this.orderNumber(),
                userId: customer.userId,
                idempotencyKey: dto.idempotencyKey,
                status: "PENDING_PAYMENT",
                paymentMethod: dto.paymentMethod ?? "MANUAL",
                subtotalPaisa: quote.price.subtotalPaisa,
                discountPaisa: quote.price.discountPaisa,
                totalPaisa: quote.price.totalPaisa,
                // Same support/audit snapshot the physical checkout writes.
                promoCode: quote.promoCode,
                autoRenew: dto.autoRenew ?? false,
                autoRenewConsentAt: dto.autoRenew && dto.autoRenewConsent ? new Date() : null,
                lines: {
                  create: prepared.map((line) => ({
                    productId: line.plan.productId,
                    planId: line.plan.id,
                    productNameEn: line.plan.product.nameEn,
                    planName: line.plan.name,
                    quantity: line.quantity,
                    unitPricePaisa: line.plan.pricePaisa,
                    unitCostPaisa: line.unitCostPaisa,
                    lineTotalPaisa: line.lineTotalPaisa,
                    lineCostPaisa: line.unitCostPaisa * BigInt(line.quantity),
                    input: line.input,
                  })),
                },
                digitalOrderEvents: {
                  create: {
                    actorUserId: customer.userId,
                    actorRole: "CUSTOMER",
                    eventType: "ORDER_CREATED",
                    note: "Awaiting payment verification. Digital orders are never fulfilled on a browser success message.",
                  },
                },
              },
              include: ORDER_INCLUDE,
            });
            await this.promotions.applyToOrder(tx, {
              quote,
              userId: customer.userId,
              channel: "DIGITAL",
              orderKey: `DIGITAL:${created.id}`,
              digitalOrderId: created.id,
            });
            return created;
          },
          { isolationLevel: "Serializable" },
        );
        return { order: orderView(order, "customer"), duplicate: false };
      } catch (error) {
        const prismaCode = error instanceof Error && "code" in error ? (error as { code?: string }).code : undefined;
        // Two concurrent coupons can conflict at serializable isolation; retry
        // so the loser re-reads the counter and gets a clear limit rejection.
        if (prismaCode === "P2034") continue;
        if (prismaCode === "P2002") {
          const target = String((error as { meta?: { target?: unknown } }).meta?.target ?? "");
          if (target.includes("orderNumber")) continue;
          const duplicate = await this.prisma.digitalOrder.findUnique({
            where: { userId_idempotencyKey: { userId: customer.userId, idempotencyKey: dto.idempotencyKey } },
            include: ORDER_INCLUDE,
          });
          if (duplicate) return { order: orderView(duplicate, "customer"), duplicate: true };
        }
        throw error;
      }
    }
    throw new ConflictException("Could not allocate an order number. Please try again.");
  }

  async myOrders(authorization: string | undefined) {
    const customer = await this.auth.customer(authorization);
    const orders = await this.prisma.digitalOrder.findMany({
      where: { userId: customer.userId },
      include: { lines: { select: { id: true, productNameEn: true, planName: true, quantity: true, fulfillmentStatus: true } } },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    return {
      orders: orders.map((order) => ({
        id: order.id,
        orderNumber: order.orderNumber,
        status: order.status,
        totalPaisa: Number(order.totalPaisa),
        createdAt: order.createdAt.toISOString(),
        items: order.lines,
      })),
    };
  }

  async mySubscriptions(authorization: string | undefined) {
    const customer = await this.auth.customer(authorization);
    const subscriptions = await this.prisma.digitalSubscription.findMany({
      where: { userId: customer.userId },
      include: {
        product: { select: { nameEn: true, slug: true, imageUrl: true } },
        plan: { select: { name: true } },
        order: { select: { orderNumber: true } },
        renewals: { orderBy: { createdAt: "desc" }, take: 5 },
      },
      orderBy: [{ expiresAt: "asc" }],
      take: 50,
    });
    return {
      subscriptions: subscriptions.map((subscription) => ({
        id: subscription.id,
        status: effectiveSubscriptionStatus(subscription.status, subscription.expiresAt),
        storedStatus: subscription.status,
        autoRenew: subscription.autoRenew,
        startsAt: subscription.startsAt.toISOString(),
        expiresAt: subscription.expiresAt.toISOString(),
        durationDays: subscription.durationDays,
        pricePaisa: Number(subscription.renewalPricePaisa),
        cancelledAt: subscription.cancelledAt?.toISOString() ?? null,
        product: subscription.product,
        plan: subscription.plan,
        orderNumber: subscription.order.orderNumber,
        renewals: subscription.renewals.map((renewal) => ({
          id: renewal.id,
          status: renewal.status,
          amountPaisa: Number(renewal.amountPaisa),
          periodStart: renewal.periodStart.toISOString(),
          periodEnd: renewal.periodEnd.toISOString(),
          createdAt: renewal.createdAt.toISOString(),
        })),
      })),
    };
  }

  async myOrder(authorization: string | undefined, orderId: string) {
    const customer = await this.auth.customer(authorization);
    const order = await this.prisma.digitalOrder.findFirst({ where: { id: orderId, userId: customer.userId }, include: ORDER_INCLUDE });
    if (!order) throw new NotFoundException("Digital order not found.");
    return { order: orderView(order, "customer") };
  }
}
