import { BadRequestException, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { createHash, randomInt } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { lockSellerSessionForWrite } from "../customers/customer-session";
import { bucketByDay, clampInt, seoScore, slugify, toCsv, trendPct } from "./panel-helpers";

/** Seller Centre panel aggregates + bulk tools. Ownership always comes from the session. */
@Injectable()
export class SellerPanelService {
  constructor(private readonly prisma: PrismaService) {}

  private async context(auth?: string) {
    const match = auth?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("An approved seller session is required.");
    const tokenHash = createHash("sha256").update(match[1]).digest("hex");
    const session = await this.prisma.customerSession.findFirst({
      where: { tokenHash, revokedAt: null, expiresAt: { gt: new Date() },
        user: { role: "SELLER", isActive: true, sellerProfile: { is: { status: "APPROVED" } } } },
      select: { id: true, userId: true, user: { select: { sellerProfile: { select: {
        id: true, storeName: true, storeSlug: true, logoUrl: true, bannerUrl: true, description: true,
        tagline: true, contactPhone: true, contactEmail: true, address: true, isPublished: true, verifiedAt: true,
      } } } } },
    });
    const seller = session?.user.sellerProfile;
    if (!session || !seller) throw new UnauthorizedException("An approved seller session is required.");
    return { seller, userId: session.userId, sessionId: session.id };
  }

  async badges(auth?: string) {
    const { seller, userId } = await this.context(auth);
    const [orders, returns, messages, notifications, lowStock] = await Promise.all([
      this.prisma.sellerOrder.count({ where: { sellerId: seller.id, status: "PENDING_ACCEPTANCE" } }),
      this.prisma.returnRequest.count({ where: { status: "REQUESTED", sellerOrder: { sellerId: seller.id } } }),
      this.prisma.chatNotification.count({ where: { userId, readAt: null } }),
      this.prisma.sellerNotification.count({ where: { sellerProfileId: seller.id, readAt: null } }),
      this.prisma.product.count({ where: { sellerId: seller.id, trackInventory: true, stockOnHand: { lte: 5 } } }),
    ]);
    return { badges: { "/seller/orders": orders, "/seller/returns": returns, "/seller/chat": messages,
      "/seller/products": lowStock, notifications } };
  }

  async dashboard(auth: string | undefined, daysRaw?: string) {
    const { seller, userId } = await this.context(auth);
    const days = clampInt(daysRaw, 14, 7, 90);
    const now = new Date();
    const from = new Date(now.getTime() - days * 86_400_000);
    const prevFrom = new Date(now.getTime() - days * 2 * 86_400_000);
    const sold = { sellerId: seller.id, status: { notIn: ["CANCELLED", "REJECTED"] as never[] } };
    const [cur, prev, seriesRows, lowStock, nextPayout, unread, returns, recent, checklist] = await Promise.all([
      this.prisma.sellerOrder.aggregate({ where: { ...sold, createdAt: { gte: from } }, _count: true, _sum: { subtotalPaisa: true } }),
      this.prisma.sellerOrder.aggregate({ where: { ...sold, createdAt: { gte: prevFrom, lt: from } }, _count: true, _sum: { subtotalPaisa: true } }),
      this.prisma.sellerOrder.findMany({ where: { ...sold, createdAt: { gte: from } },
        select: { createdAt: true, subtotalPaisa: true }, take: 3000 }),
      this.prisma.product.findMany({ where: { sellerId: seller.id, trackInventory: true, stockOnHand: { lte: 5 } },
        orderBy: { stockOnHand: "asc" }, take: 8,
        select: { id: true, nameEn: true, stockOnHand: true, lowStockAlert: true, status: true } }),
      this.prisma.sellerLedgerEntry.aggregate({ where: { sellerId: seller.id, payoutId: null, availableAt: { gt: now } },
        _sum: { amountPaisa: true }, _min: { availableAt: true } }),
      this.prisma.chatNotification.count({ where: { userId, readAt: null } }),
      this.prisma.returnRequest.count({ where: { status: "REQUESTED", sellerOrder: { sellerId: seller.id } } }),
      this.prisma.sellerOrder.findMany({ where: { sellerId: seller.id }, orderBy: { createdAt: "desc" }, take: 8,
        select: { id: true, status: true, subtotalPaisa: true, createdAt: true,
          items: { take: 2, select: { productNameEn: true, quantity: true } },
          order: { select: { user: { select: { name: true } } } } } }),
      this.checklist(auth),
    ]);
    const available = await this.prisma.sellerLedgerEntry.aggregate({
      where: { sellerId: seller.id, payoutId: null, availableAt: { lte: now } }, _sum: { amountPaisa: true } });
    return {
      days, store: { name: seller.storeName, slug: seller.storeSlug },
      kpis: {
        revenuePaisa: String(cur._sum.subtotalPaisa ?? 0n),
        revenueTrendPct: trendPct(Number(cur._sum.subtotalPaisa ?? 0n), Number(prev._sum.subtotalPaisa ?? 0n)),
        orders: cur._count, ordersTrendPct: trendPct(cur._count, prev._count),
        availablePaisa: String(available._sum.amountPaisa ?? 0n),
        upcomingPaisa: String(nextPayout._sum.amountPaisa ?? 0n),
        nextPayoutAt: nextPayout._min.availableAt?.toISOString() ?? null,
        unreadMessages: unread, pendingReturns: returns,
      },
      series: bucketByDay(seriesRows.map((r) => ({ createdAt: r.createdAt, totalPaisa: r.subtotalPaisa })), days, now),
      lowStock, checklist: checklist.items,
      recentOrders: recent.map((o) => ({ ...o, subtotalPaisa: o.subtotalPaisa.toString(), createdAt: o.createdAt.toISOString() })),
    };
  }

  async search(auth: string | undefined, qRaw?: string) {
    const { seller } = await this.context(auth);
    const q = (qRaw ?? "").trim().slice(0, 80);
    if (q.length < 2) return { results: [] };
    const contains = { contains: q, mode: "insensitive" as const };
    const [products, orders] = await Promise.all([
      this.prisma.product.findMany({ where: { sellerId: seller.id, OR: [{ nameEn: contains }, { productCode: contains }] },
        take: 8, select: { id: true, nameEn: true, status: true, productCode: true } }),
      this.prisma.sellerOrder.findMany({ where: { sellerId: seller.id, OR: [{ id: { contains: q } },
        { order: { user: { OR: [{ name: contains }, { phone: { contains: q } }] } } }] },
        take: 8, orderBy: { createdAt: "desc" }, select: { id: true, status: true, order: { select: { user: { select: { name: true } } } } } }),
    ]);
    return { results: [
      ...products.map((p) => ({ kind: "product", id: p.id, title: p.nameEn, sub: `${p.productCode} · ${p.status}`, href: `/seller/products/${p.id}` })),
      ...orders.map((o) => ({ kind: "order", id: o.id, title: `Order #${o.id.slice(-8).toUpperCase()}`,
        sub: `${o.order.user.name ?? "Customer"} · ${o.status}`, href: "/seller/orders" })),
    ] };
  }

  async products(auth?: string) {
    const { seller } = await this.context(auth);
    const rows = await this.prisma.product.findMany({ where: { sellerId: seller.id },
      orderBy: { updatedAt: "desc" }, take: 200,
      select: { id: true, nameEn: true, nameBn: true, productCode: true, status: true, pricePaisa: true,
        compareAtPricePaisa: true, stockOnHand: true, lowStockAlert: true, brand: true, tags: true,
        shortDescriptionEn: true, descriptionEn: true, seoTitle: true, seoDescription: true, updatedAt: true,
        _count: { select: { images: true, orderItems: true, reviews: true } } } });
    return { products: rows.map((r) => ({ ...r, pricePaisa: r.pricePaisa.toString(),
      compareAtPricePaisa: r.compareAtPricePaisa?.toString() ?? null, updatedAt: r.updatedAt.toISOString(),
      seo: seoScore({ ...r, imageCount: r._count.images }) })) };
  }

  async productsBulk(auth: string | undefined, body: {
    ids?: string[]; priceAdjustPct?: number; stockSet?: number; lowStockAlert?: number; visibility?: string;
  }) {
    const { seller, sessionId } = await this.context(auth);
    const ids = [...new Set((body.ids ?? []).filter(Boolean))].slice(0, 100);
    if (!ids.length) throw new BadRequestException("Choose at least one product.");
    const pct = body.priceAdjustPct === undefined ? undefined : clampInt(body.priceAdjustPct, 0, -90, 500);
    const stockSet = body.stockSet === undefined ? undefined : clampInt(body.stockSet, 0, 0, 1_000_000);
    const alert = body.lowStockAlert === undefined ? undefined : clampInt(body.lowStockAlert, 5, 0, 100_000);
    const visibility = body.visibility === "PUBLIC" || body.visibility === "HIDDEN" ? body.visibility : undefined;
    if (pct === undefined && stockSet === undefined && alert === undefined && !visibility) {
      throw new BadRequestException("Choose a change to apply.");
    }
    let updated = 0;
    await this.prisma.$transaction(async (tx) => {
      await lockSellerSessionForWrite(tx, sessionId);
      const rows = await tx.product.findMany({ where: { id: { in: ids }, sellerId: seller.id },
        select: { id: true, pricePaisa: true } });
      if (rows.length !== ids.length) throw new NotFoundException("One of those products is not yours.");
      for (const row of rows) {
        await tx.product.update({ where: { id: row.id }, data: {
          ...(pct !== undefined ? { pricePaisa: BigInt(Math.max(100, Math.round(Number(row.pricePaisa) * (100 + pct) / 100))) } : {}),
          ...(stockSet !== undefined ? { stockOnHand: stockSet } : {}),
          ...(alert !== undefined ? { lowStockAlert: alert } : {}),
          ...(visibility ? { visibility } : {}),
        } });
        updated += 1;
      }
    });
    return { ok: true, updated };
  }

  async duplicate(auth: string | undefined, productId: string) {
    const { seller, userId, sessionId } = await this.context(auth);
    let created: { id: string; slug: string } | null = null;
    await this.prisma.$transaction(async (tx) => {
      await lockSellerSessionForWrite(tx, sessionId);
      const source = await tx.product.findFirst({ where: { id: productId, sellerId: seller.id } });
      if (!source) throw new NotFoundException("Product not found.");
      const suffix = randomInt(1000, 9999).toString();
      const copy = await tx.product.create({ data: {
        sellerId: seller.id, categoryId: source.categoryId,
        productCode: `${randomInt(10000000, 99999999)}`,
        nameEn: `${source.nameEn} (copy)`.slice(0, 200), nameBn: source.nameBn,
        slug: `${slugify(source.nameEn)}-copy-${suffix}-${Date.now().toString(36)}`,
        brand: source.brand, shortDescriptionEn: source.shortDescriptionEn, shortDescriptionBn: source.shortDescriptionBn,
        descriptionEn: source.descriptionEn, descriptionBn: source.descriptionBn, tags: source.tags,
        searchKeywords: source.searchKeywords, productType: source.productType, visibility: "HIDDEN",
        pricePaisa: source.pricePaisa, compareAtPricePaisa: source.compareAtPricePaisa, costPricePaisa: source.costPricePaisa,
        stockOnHand: 0, lowStockAlert: source.lowStockAlert, trackInventory: source.trackInventory,
        warehouse: source.warehouse, weightGrams: source.weightGrams, seoTitle: source.seoTitle,
        seoDescription: source.seoDescription, attributes: source.attributes ?? undefined,
        status: "DRAFT", createdByUserId: userId,
      }, select: { id: true, slug: true } });
      created = copy;
    });
    return { ok: true, product: created };
  }

  async reorderImages(auth: string | undefined, productId: string, body: { imageIds?: string[] }) {
    const { seller, sessionId } = await this.context(auth);
    const ids = [...new Set((body.imageIds ?? []).filter(Boolean))].slice(0, 30);
    if (!ids.length) throw new BadRequestException("Send the new image order.");
    await this.prisma.$transaction(async (tx) => {
      await lockSellerSessionForWrite(tx, sessionId);
      const product = await tx.product.findFirst({ where: { id: productId, sellerId: seller.id }, select: { id: true } });
      if (!product) throw new NotFoundException("Product not found.");
      const images = await tx.productImage.findMany({ where: { productId, id: { in: ids } }, select: { id: true } });
      if (images.length !== ids.length) throw new NotFoundException("One of those images is not on this product.");
      for (let i = 0; i < ids.length; i += 1) {
        await tx.productImage.update({ where: { id: ids[i] }, data: { sortOrder: i, isPrimary: i === 0 } });
      }
    });
    return { ok: true, count: ids.length };
  }

  async payoutCalendar(auth?: string) {
    const { seller } = await this.context(auth);
    const [upcoming, payouts] = await Promise.all([
      this.prisma.sellerLedgerEntry.findMany({ where: { sellerId: seller.id, payoutId: null, availableAt: { gt: new Date() } },
        orderBy: { availableAt: "asc" }, take: 200, select: { amountPaisa: true, availableAt: true, kind: true } }),
      this.prisma.sellerPayout.findMany({ where: { sellerId: seller.id }, orderBy: { requestedAt: "desc" }, take: 30,
        select: { id: true, status: true, amountPaisa: true, method: true, requestedAt: true, paidAt: true } }),
    ]);
    const byDay = new Map<string, bigint>();
    for (const row of upcoming) {
      const day = row.availableAt.toISOString().slice(0, 10);
      byDay.set(day, (byDay.get(day) ?? 0n) + row.amountPaisa);
    }
    return {
      releases: [...byDay.entries()].map(([date, amount]) => ({ date, amountPaisa: amount.toString() })),
      payouts: payouts.map((p) => ({ ...p, amountPaisa: p.amountPaisa.toString(),
        requestedAt: p.requestedAt.toISOString(), paidAt: p.paidAt?.toISOString() ?? null })),
    };
  }

  async checklist(auth?: string) {
    const { seller } = await this.context(auth);
    const [products, live, pickup, courier] = await Promise.all([
      this.prisma.product.count({ where: { sellerId: seller.id } }),
      this.prisma.product.count({ where: { sellerId: seller.id, status: "APPROVED" } }),
      this.prisma.sellerPickupAddress.count({ where: { sellerId: seller.id } }).catch(() => 0),
      this.prisma.sellerCourierAccount.count({ where: { sellerId: seller.id } }).catch(() => 0),
    ]);
    const items = [
      { key: "logo", label: "Add a store logo", done: Boolean(seller.logoUrl), href: "/seller/store" },
      { key: "banner", label: "Add a store banner", done: Boolean(seller.bannerUrl), href: "/seller/store" },
      { key: "about", label: "Write your store description", done: Boolean(seller.description?.trim()), href: "/seller/store" },
      { key: "contact", label: "Add contact phone or email", done: Boolean(seller.contactPhone || seller.contactEmail), href: "/seller/store" },
      { key: "address", label: "Add your store address", done: Boolean(seller.address?.trim()), href: "/seller/store" },
      { key: "product", label: "Create your first product", done: products > 0, href: "/seller/products/new" },
      { key: "live", label: "Get a product approved and live", done: live > 0, href: "/seller/products" },
      { key: "pickup", label: "Add a pickup address", done: pickup > 0, href: "/seller/delivery" },
      { key: "courier", label: "Connect a courier account", done: courier > 0, href: "/seller/delivery/my-couriers" },
      { key: "published", label: "Publish your storefront", done: seller.isPublished, href: "/seller/store" },
    ];
    return { items, done: items.filter((i) => i.done).length, total: items.length };
  }

  async storeShare(auth?: string) {
    const { seller } = await this.context(auth);
    const base = (process.env.ANAN_PUBLIC_WEB_URL ?? "https://anan-web.vercel.app").replace(/\/$/, "");
    const url = `${base}/stores/${seller.storeSlug}`;
    return { storeName: seller.storeName, slug: seller.storeSlug, url,
      shareText: `Shop ${seller.storeName} on ANAN: ${url}` };
  }

  async cannedReplies(auth?: string) {
    const { seller } = await this.context(auth);
    const row = await this.prisma.adminAuditLog.findFirst({
      where: { targetType: "seller", targetId: seller.id, action: "panel.seller.canned" },
      orderBy: { createdAt: "desc" } });
    const replies = ((row?.metadata as { replies?: string[] } | null)?.replies ?? []).filter(Boolean);
    return { replies: replies.length ? replies : [
      "Assalamu alaikum! Thank you for your message. How can I help?",
      "Yes, this item is available. You can place the order from the product page.",
      "Delivery usually takes 2–4 working days inside Bangladesh.",
      "Cash on delivery is available. Please check the product when it arrives.",
    ], custom: replies.length > 0 };
  }

  async saveCannedReplies(auth: string | undefined, body: { replies?: unknown }) {
    const { seller, userId, sessionId } = await this.context(auth);
    const replies = Array.isArray(body.replies)
      ? body.replies.map((r) => String(r ?? "").trim().slice(0, 500)).filter(Boolean).slice(0, 20) : [];
    if (!replies.length) throw new BadRequestException("Add at least one reply.");
    await this.prisma.$transaction(async (tx) => {
      await lockSellerSessionForWrite(tx, sessionId);
      await tx.adminAuditLog.create({ data: { actorUserId: userId, action: "panel.seller.canned",
        targetType: "seller", targetId: seller.id, metadata: { replies } } });
    });
    return { ok: true, replies };
  }

  async notifications(auth?: string) {
    const { seller } = await this.context(auth);
    const [items, unread] = await Promise.all([
      this.prisma.sellerNotification.findMany({ where: { sellerProfileId: seller.id },
        orderBy: { createdAt: "desc" }, take: 50 }),
      this.prisma.sellerNotification.count({ where: { sellerProfileId: seller.id, readAt: null } }),
    ]);
    return { unread, items: items.map((i) => ({ ...i, createdAt: i.createdAt.toISOString(),
      readAt: i.readAt?.toISOString() ?? null })) };
  }

  async notificationsMarkAll(auth?: string) {
    const { seller, sessionId } = await this.context(auth);
    const result = await this.prisma.$transaction(async (tx) => {
      await lockSellerSessionForWrite(tx, sessionId);
      return tx.sellerNotification.updateMany({ where: { sellerProfileId: seller.id, readAt: null },
        data: { readAt: new Date() } });
    });
    return { ok: true, marked: result.count };
  }

  async exportCsv(auth: string | undefined, kind: string): Promise<{ filename: string; csv: string }> {
    const { seller } = await this.context(auth);
    const stamp = new Date().toISOString().slice(0, 10);
    if (kind === "orders") {
      const rows = await this.prisma.sellerOrder.findMany({ where: { sellerId: seller.id },
        orderBy: { createdAt: "desc" }, take: 2000,
        select: { id: true, status: true, subtotalPaisa: true, deliveryFeePaisa: true, createdAt: true,
          order: { select: { paymentMethod: true, user: { select: { name: true, phone: true } } } } } });
      return { filename: `anan-my-orders-${stamp}.csv`, csv: toCsv(
        ["seller_order_id", "status", "subtotal_taka", "delivery_taka", "payment", "customer", "phone", "created_at"],
        rows.map((r) => [r.id, r.status, (Number(r.subtotalPaisa) / 100).toFixed(2),
          (Number(r.deliveryFeePaisa) / 100).toFixed(2), r.order.paymentMethod,
          r.order.user.name ?? "", r.order.user.phone ?? "", r.createdAt.toISOString()])) };
    }
    if (kind === "finance") {
      const rows = await this.prisma.sellerLedgerEntry.findMany({ where: { sellerId: seller.id },
        orderBy: { createdAt: "desc" }, take: 2000 });
      return { filename: `anan-my-finance-${stamp}.csv`, csv: toCsv(
        ["entry_id", "kind", "amount_taka", "description", "available_at", "created_at"],
        rows.map((r) => [r.id, r.kind, (Number(r.amountPaisa) / 100).toFixed(2), r.description,
          r.availableAt.toISOString(), r.createdAt.toISOString()])) };
    }
    throw new BadRequestException("Unknown export.");
  }
}
