import { ConflictException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { decryptCode, maskCode } from "./digital-crypto";

export type DigitalField = {
  key: string;
  label: string;
  type: "text" | "textarea" | "number" | "email" | "select";
  required: boolean;
  options?: string[];
  placeholder?: string;
  help?: string;
};

export function fieldsFromSchema(schema: Prisma.JsonValue | null | undefined): DigitalField[] {
  if (!Array.isArray(schema)) return [];
  return schema
    .filter((item): item is Prisma.JsonObject => typeof item === "object" && item !== null && !Array.isArray(item))
    .map((item) => ({
      key: String(item.key ?? ""),
      label: String(item.label ?? item.key ?? ""),
      type: (["text", "textarea", "number", "email", "select"].includes(String(item.type)) ? String(item.type) : "text") as DigitalField["type"],
      required: item.required === true,
      options: Array.isArray(item.options) ? item.options.map(String) : undefined,
      placeholder: typeof item.placeholder === "string" ? item.placeholder : undefined,
      help: typeof item.help === "string" ? item.help : undefined,
    }))
    .filter((field) => field.key);
}

export function sanitizeInput(schema: Prisma.JsonValue | null | undefined, raw: Record<string, unknown> | undefined) {
  const fields = fieldsFromSchema(schema);
  const input = raw ?? {};
  const result: Record<string, string> = {};
  for (const field of fields) {
    const value = input[field.key];
    const text = value === undefined || value === null ? "" : String(value).trim();
    if (!text) {
      if (field.required) throw new ConflictException(`${field.label} is required.`);
      continue;
    }
    if (text.length > (field.type === "textarea" ? 500 : 120)) throw new ConflictException(`${field.label} is too long.`);
    if (field.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) throw new ConflictException(`${field.label} must be a valid email address.`);
    if (field.type === "number" && !/^\d{1,20}$/.test(text)) throw new ConflictException(`${field.label} must contain digits only.`);
    if (field.type === "select" && field.options?.length && !field.options.includes(text)) throw new ConflictException(`Choose a valid ${field.label}.`);
    result[field.key] = text;
  }
  return result;
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 90);
}

export const DIGITAL_PRODUCT_INCLUDE = {
  type: true,
  plans: { orderBy: { sortOrder: "asc" as const } },
  seller: { select: { storeName: true, storeSlug: true } },
  _count: { select: { codes: true } },
} satisfies Prisma.DigitalProductInclude;

export type DigitalProductWithRelations = Prisma.DigitalProductGetPayload<{ include: typeof DIGITAL_PRODUCT_INCLUDE }>;

export function productView(product: DigitalProductWithRelations, admin = false) {
  return {
    id: product.id,
    slug: product.slug,
    nameEn: product.nameEn,
    nameBn: product.nameBn,
    shortDescription: product.shortDescription,
    description: product.description,
    seoTitle: product.seoTitle ?? null,
    seoDescription: product.seoDescription ?? null,
    updatedAt: product.updatedAt.toISOString(),
    instructions: product.instructions,
    terms: product.terms,
    imageUrl: product.imageUrl,
    region: product.region,
    deliveryMode: product.deliveryMode,
    supplierKey: product.supplierKey,
    pricePaisa: Number(product.pricePaisa),
    compareAtPricePaisa: product.compareAtPricePaisa ? Number(product.compareAtPricePaisa) : null,
    slaMinutes: product.slaMinutes,
    refundable: product.refundable,
    featured: product.featured,
    status: product.status,
    seller: product.seller,
    type: {
      id: product.type.id,
      code: product.type.code,
      nameEn: product.type.nameEn,
      nameBn: product.type.nameBn,
      inputSchema: fieldsFromSchema(product.type.inputSchema),
    },
    plans: product.plans.map((plan) => ({
      id: plan.id,
      name: plan.name,
      sku: plan.sku,
      pricePaisa: Number(plan.pricePaisa),
      ...(admin ? { costPaisa: Number(plan.costPaisa) } : {}),
      durationDays: plan.durationDays,
      stockLabel: plan.stockLabel,
      isActive: plan.isActive,
    })),
    ...(admin
      ? {
          typeId: product.typeId,
          sellerId: product.sellerId,
          costPaisa: Number(product.costPaisa),
          downloadUrl: product.downloadUrl,
          sortOrder: product.sortOrder,
          codeCount: product._count.codes,
          createdAt: product.createdAt.toISOString(),
          updatedAt: product.updatedAt.toISOString(),
        }
      : {}),
  };
}

export type DigitalOrderWithRelations = Prisma.DigitalOrderGetPayload<{
  include: {
    user: { select: { name: true; phone: true; email: true } };
    lines: { include: { deliveries: { include: { code: true } }; product: { select: { slug: true; nameEn: true; deliveryMode: true; instructions: true; downloadUrl: true } }; plan: { select: { name: true } } } };
    digitalOrderEvents: true;
  };
}>;

export function orderView(order: DigitalOrderWithRelations, viewer: "customer" | "admin") {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    paymentMethod: order.paymentMethod,
    paymentReference: order.paymentReference,
    paidAt: order.paidAt?.toISOString() ?? null,
    subtotalPaisa: Number(order.subtotalPaisa),
    discountPaisa: Number(order.discountPaisa),
    totalPaisa: Number(order.totalPaisa),
    // The code the buyer typed, so the receipt and support can explain the
    // discount without re-reading OrderDiscount/PromoRedemption.
    promoCode: order.promoCode,
    autoRenew: order.autoRenew,
    autoRenewConsentAt: order.autoRenewConsentAt?.toISOString() ?? null,
    notes: order.notes,
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
    ...(viewer === "admin" ? { customer: order.user } : {}),
    items: order.lines.map((item) => ({
      id: item.id,
      productId: item.productId,
      productSlug: item.product.slug,
      productName: item.productNameEn,
      planName: item.planName,
      quantity: item.quantity,
      unitPricePaisa: Number(item.unitPricePaisa),
      lineTotalPaisa: Number(item.lineTotalPaisa),
      ...(viewer === "admin" ? { unitCostPaisa: Number(item.unitCostPaisa), lineCostPaisa: Number(item.lineCostPaisa) } : {}),
      input: item.input,
      fulfillmentStatus: item.fulfillmentStatus,
      attempts: item.attempts,
      lastError: item.lastError,
      providerRef: item.providerRef,
      deliveredAt: item.deliveredAt?.toISOString() ?? null,
      deliveryMode: item.product.deliveryMode,
      instructions: item.product.instructions,
      downloadUrl: item.fulfillmentStatus === "SUCCEEDED" ? item.product.downloadUrl : null,
      deliveries:
        viewer === "customer"
          ? item.deliveries.map((delivery) => ({
              id: delivery.id,
              type: delivery.type,
              note: delivery.note,
              code: delivery.code ? decryptCode(delivery.code.codeEncrypted) : null,
              createdAt: delivery.createdAt.toISOString(),
            }))
          : item.deliveries.map((delivery) => ({
              id: delivery.id,
              type: delivery.type,
              note: delivery.note,
              code: delivery.code ? maskCode(decryptCode(delivery.code.codeEncrypted)) : null,
              createdAt: delivery.createdAt.toISOString(),
            })),
    })),
    digitalOrderEvents:
      viewer === "admin"
        ? order.digitalOrderEvents.map((event) => ({
            id: event.id,
            eventType: event.eventType,
            note: event.note,
            actorRole: event.actorRole,
            createdAt: event.createdAt.toISOString(),
          }))
        : undefined,
  };
}

export const ORDER_INCLUDE = {
  user: { select: { name: true, phone: true, email: true } },
  lines: {
    include: {
      deliveries: { include: { code: true }, orderBy: { createdAt: "asc" as const } },
      product: { select: { slug: true, nameEn: true, deliveryMode: true, instructions: true, downloadUrl: true } },
      plan: { select: { name: true } },
    },
    orderBy: { createdAt: "asc" as const },
  },
  digitalOrderEvents: { orderBy: { createdAt: "asc" as const } },
} satisfies Prisma.DigitalOrderInclude;
