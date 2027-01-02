import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { AdminAccessService } from "../auth/admin-access.service";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { lockAdminSessionForWrite } from "../customers/customer-session";
import { bucketByDay, clampInt, cleanTags, toCsv, trendPct } from "./panel-helpers";

/**
 * Admin panel aggregates + operations that had no endpoint before:
 * dashboard, customers, staff, inventory, order ops, exports, audit
 * search, unified health, analytics depth, review bulk moderation.
 * Notes/tags/priority/assignment/movements persist as AdminAuditLog rows
 * (append-only, already the platform's audit store) — no new table needed.
 * Every write re-checks the session inside its transaction.
 */
@Injectable()
export class AdminPanelService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AdminAccessService,
  ) {}

  private read(auth?: string) { return this.access.anyAdmin(auth); }
  private catalog(auth?: string) { return this.access.require(auth, ADMIN_PERMISSIONS.CATALOG_MANAGE); }

  private async audit(tx: Parameters<typeof lockAdminSessionForWrite>[0] & {
    adminAuditLog: { create: (args: unknown) => Promise<unknown> };
  }, actorId: string, action: string, targetType: string, targetId: string, metadata: Record<string, unknown>) {
    await tx.adminAuditLog.create({ data: { actorUserId: actorId, action, targetType, targetId, metadata } });
  }

  async badges(auth?: string) {
    await this.read(auth);
    const [products, applications, returns, notifications, orders, reviews, lowStock, payments] = await Promise.all([
      this.prisma.product.count({ where: { status: "PENDING_APPROVAL" } }),
      this.prisma.sellerApplication.count({ where: { status: "PENDING" } }),
      this.prisma.returnRequest.count({ where: { status: "REQUESTED" } }),
      this.prisma.adminNotification.count({ where: { readAt: null } }),
      this.prisma.order.count({ where: { status: { in: ["PENDING_ADMIN_CONFIRMATION", "PENDING_SELLER_ACCEPTANCE"] } } }),
      this.prisma.productReview.count({ where: { status: "HIDDEN" } }),
      this.prisma.product.count({ where: { trackInventory: true, status: "APPROVED", stockOnHand: { lte: 5 } } }),
      this.prisma.sellerPayout.count({ where: { status: "REQUESTED" } }),
    ]);
    return { badges: {
      "/admin/products": products, "/admin/seller-applications": applications,
      "/admin/returns": returns, "/admin/notifications": notifications,
      "/admin/orders": orders, "/admin/reviews": reviews,
      "/admin/inventory": lowStock, "/admin/settlements": payments,
    } };
  }

  async dashboard(auth: string | undefined, daysRaw?: string) {
    await this.read(auth);
    const days = clampInt(daysRaw, 14, 7, 90);
    const now = new Date();
    const from = new Date(now.getTime() - days * 86_400_000);
    const prevFrom = new Date(now.getTime() - days * 2 * 86_400_000);
    const live = { status: { not: "CANCELLED" as never } };
    const [cur, prev, queues, alerts, recentOrders, topProducts] = await Promise.all([
      this.prisma.order.aggregate({ where: { ...live, createdAt: { gte: from } }, _count: true, _sum: { totalPaisa: true } }),
      this.prisma.order.aggregate({ where: { ...live, createdAt: { gte: prevFrom, lt: from } }, _count: true, _sum: { totalPaisa: true } }),
      this.badges(auth).then((r) => r.badges),
      this.prisma.adminNotification.findMany({ where: { readAt: null }, orderBy: { createdAt: "desc" }, take: 6 }),
      this.prisma.order.findMany({
        orderBy: { createdAt: "desc" }, take: 8,
        select: { id: true, status: true, paymentMethod: true, paymentStatus: true, totalPaisa: true, createdAt: true,
          user: { select: { name: true, phone: true } } },
      }),
      this.prisma.orderItem.groupBy({
        by: ["productId", "productNameEn"], where: { createdAt: { gte: from } },
        _sum: { quantity: true, lineTotalPaisa: true }, orderBy: { _sum: { quantity: "desc" } }, take: 5,
      }),
    ]);
    const seriesRows = await this.prisma.order.findMany({
      where: { ...live, createdAt: { gte: from } }, select: { createdAt: true, totalPaisa: true }, take: 5000,
    });
    const [customers, sellers, productsLive, gmvAll] = await Promise.all([
      this.prisma.user.count({ where: { role: "CUSTOMER" } }),
      this.prisma.sellerProfile.count({ where: { status: "APPROVED" } }),
      this.prisma.product.count({ where: { status: "APPROVED" } }),
      this.prisma.order.aggregate({ where: live, _sum: { totalPaisa: true }, _count: true }),
    ]);
    const revenue = Number(cur._sum.totalPaisa ?? 0n);
    const prevRevenue = Number(prev._sum.totalPaisa ?? 0n);
    return {
      days,
      kpis: {
        revenuePaisa: String(cur._sum.totalPaisa ?? 0n), revenueTrendPct: trendPct(revenue, prevRevenue),
        orders: cur._count, ordersTrendPct: trendPct(cur._count, prev._count),
        avgOrderPaisa: cur._count ? String(BigInt(revenue) / BigInt(cur._count)) : "0",
        customers, sellers, productsLive,
        lifetimeOrders: gmvAll._count, lifetimeRevenuePaisa: String(gmvAll._sum.totalPaisa ?? 0n),
      },
      series: bucketByDay(seriesRows, days, now),
      queues,
      alerts: alerts.map((a) => ({ ...a, createdAt: a.createdAt.toISOString(), readAt: a.readAt?.toISOString() ?? null })),
      recentOrders: recentOrders.map((o) => ({ ...o, totalPaisa: o.totalPaisa.toString(), createdAt: o.createdAt.toISOString() })),
      topProducts: topProducts.map((t) => ({
        productId: t.productId, name: t.productNameEn,
        quantity: t._sum.quantity ?? 0, revenuePaisa: String(t._sum.lineTotalPaisa ?? 0n),
      })),
    };
  }

  async search(auth: string | undefined, qRaw?: string) {
    await this.read(auth);
    const q = (qRaw ?? "").trim().slice(0, 80);
    if (q.length < 2) return { results: [] };
    const contains = { contains: q, mode: "insensitive" as const };
    const [orders, products, customers, stores] = await Promise.all([
      this.prisma.order.findMany({ where: { OR: [{ id: contains }, { user: { OR: [{ name: contains }, { phone: contains }, { email: contains }] } }] },
        take: 6, orderBy: { createdAt: "desc" }, select: { id: true, status: true, totalPaisa: true, user: { select: { name: true } } } }),
      this.prisma.product.findMany({ where: { OR: [{ nameEn: contains }, { productCode: contains }, { slug: contains }] },
        take: 6, select: { id: true, nameEn: true, status: true, productCode: true } }),
      this.prisma.user.findMany({ where: { role: "CUSTOMER", OR: [{ name: contains }, { phone: contains }, { email: contains }] },
        take: 6, select: { id: true, name: true, phone: true, email: true } }),
      this.prisma.sellerProfile.findMany({ where: { OR: [{ storeName: contains }, { storeSlug: contains }] },
        take: 6, select: { id: true, storeName: true, storeSlug: true, status: true } }),
    ]);
    return { results: [
      ...orders.map((o) => ({ kind: "order", id: o.id, title: `Order #${o.id.slice(-8).toUpperCase()}`, sub: `${o.user.name ?? "Customer"} · ${o.status}`, href: "/admin/orders" })),
      ...products.map((p) => ({ kind: "product", id: p.id, title: p.nameEn, sub: `${p.productCode} · ${p.status}`, href: `/admin/products/${p.id}` })),
      ...customers.map((c) => ({ kind: "customer", id: c.id, title: c.name ?? c.phone ?? c.email ?? "Customer", sub: c.phone ?? c.email ?? "", href: "/admin/customers" })),
      ...stores.map((s) => ({ kind: "store", id: s.id, title: s.storeName, sub: `${s.storeSlug} · ${s.status}`, href: "/admin/stores" })),
    ] };
  }

  async customers(auth: string | undefined, q?: string, pageRaw?: string, filter?: string) {
    await this.catalog(auth);
    const page = clampInt(pageRaw, 1, 1, 10000);
    const take = 25;
    const term = (q ?? "").trim();
    const where: Record<string, unknown> = { role: "CUSTOMER" };
    if (filter === "blocked") where.isActive = false;
    if (filter === "active") where.isActive = true;
    if (term) where.OR = [{ name: { contains: term, mode: "insensitive" } }, { phone: { contains: term } }, { email: { contains: term, mode: "insensitive" } }];
    const [total, rows] = await Promise.all([
      this.prisma.user.count({ where: where as never }),
      this.prisma.user.findMany({ where: where as never, orderBy: { createdAt: "desc" }, skip: (page - 1) * take, take,
        select: { id: true, name: true, email: true, phone: true, isActive: true, createdAt: true,
          _count: { select: { orders: true, returnRequests: true, productReviews: true } } } }),
    ]);
    const spend = await this.prisma.order.groupBy({ by: ["userId"], where: { userId: { in: rows.map((r) => r.id) }, status: { not: "CANCELLED" } },
      _sum: { totalPaisa: true } });
    const spendMap = new Map(spend.map((s) => [s.userId, String(s._sum.totalPaisa ?? 0n)]));
    const meta = await this.latestMeta("customer", rows.map((r) => r.id));
    return { page, total, totalPages: Math.max(1, Math.ceil(total / take)),
      customers: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), spendPaisa: spendMap.get(r.id) ?? "0",
        tags: (meta.get(r.id)?.tags as string[] | undefined) ?? [] })) };
  }

  private async latestMeta(targetType: string, ids: string[]) {
    if (!ids.length) return new Map<string, Record<string, unknown>>();
    const rows = await this.prisma.adminAuditLog.findMany({
      where: { targetType, targetId: { in: ids }, action: { startsWith: "panel." } },
      orderBy: { createdAt: "desc" }, take: 500,
    });
    const map = new Map<string, Record<string, unknown>>();
    for (const row of rows) {
      const prev = map.get(row.targetId) ?? {};
      const meta = (row.metadata ?? {}) as Record<string, unknown>;
      map.set(row.targetId, { ...meta, ...prev });
    }
    return map;
  }

  async customerDetail(auth: string | undefined, id: string) {
    await this.catalog(auth);
    const user = await this.prisma.user.findFirst({ where: { id, role: "CUSTOMER" },
      select: { id: true, name: true, email: true, phone: true, isActive: true, createdAt: true, emailVerifiedAt: true, phoneVerifiedAt: true,
        addresses: { take: 5, select: { id: true, label: true, recipientName: true, phone: true, addressLine: true, district: true, division: true } } } });
    if (!user) throw new NotFoundException("Customer not found.");
    const [orders, returns, notes] = await Promise.all([
      this.prisma.order.findMany({ where: { userId: id }, orderBy: { createdAt: "desc" }, take: 10,
        select: { id: true, status: true, totalPaisa: true, paymentMethod: true, createdAt: true } }),
      this.prisma.returnRequest.count({ where: { customerId: id } }),
      this.prisma.adminAuditLog.findMany({ where: { targetType: "customer", targetId: id, action: { startsWith: "panel." } },
        orderBy: { createdAt: "desc" }, take: 30, include: { actor: { select: { name: true, email: true } } } }),
    ]);
    const meta = await this.latestMeta("customer", [id]);
    return { customer: { ...user, createdAt: user.createdAt.toISOString(),
        emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null, phoneVerifiedAt: user.phoneVerifiedAt?.toISOString() ?? null,
        tags: (meta.get(id)?.tags as string[] | undefined) ?? [] },
      orders: orders.map((o) => ({ ...o, totalPaisa: o.totalPaisa.toString(), createdAt: o.createdAt.toISOString() })),
      returnCount: returns,
      notes: notes.map((n) => ({ id: n.id, action: n.action, metadata: n.metadata, createdAt: n.createdAt.toISOString(),
        actor: n.actor?.name ?? n.actor?.email ?? "Admin" })) };
  }

  async customerMeta(auth: string | undefined, id: string, body: { note?: string; tags?: unknown }) {
    const actor = await this.catalog(auth);
    const note = (body.note ?? "").trim().slice(0, 1000);
    const tags = body.tags === undefined ? undefined : cleanTags(body.tags);
    if (!note && tags === undefined) throw new BadRequestException("Add a note or tags.");
    await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
      const user = await tx.user.findFirst({ where: { id, role: "CUSTOMER" }, select: { id: true } });
      if (!user) throw new NotFoundException("Customer not found.");
      await this.audit(tx as never, actor.id, "panel.customer.meta", "customer", id,
        { ...(note ? { note } : {}), ...(tags !== undefined ? { tags } : {}) });
    });
    return { ok: true };
  }

  async customerBlock(auth: string | undefined, id: string, body: { blocked?: boolean; reason?: string }) {
    const actor = await this.catalog(auth);
    const blocked = Boolean(body.blocked);
    await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
      const user = await tx.user.findFirst({ where: { id, role: "CUSTOMER" }, select: { id: true } });
      if (!user) throw new NotFoundException("Customer not found.");
      await tx.user.update({ where: { id }, data: { isActive: !blocked } });
      if (blocked) await tx.customerSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit(tx as never, actor.id, blocked ? "panel.customer.block" : "panel.customer.unblock", "customer", id,
        { reason: (body.reason ?? "").trim().slice(0, 300) });
    });
    return { ok: true, blocked };
  }

  async staff(auth?: string) {
    await this.access.require(auth, ADMIN_PERMISSIONS.STAFF_MANAGE);
    const rows = await this.prisma.user.findMany({ where: { role: { in: ["ADMIN", "STAFF"] } }, orderBy: { createdAt: "asc" },
      select: { id: true, name: true, email: true, role: true, isSuperAdmin: true, isActive: true, mfaEnabled: true, createdAt: true,
        adminPermissions: { select: { permission: true } },
        _count: { select: { sessions: true } } } });
    return { permissions: Object.values(ADMIN_PERMISSIONS),
      staff: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(),
        permissions: r.adminPermissions.map((p) => p.permission), adminPermissions: undefined })) };
  }

  async staffPermissions(auth: string | undefined, id: string, body: { permissions?: unknown }) {
    const actor = await this.access.require(auth, ADMIN_PERMISSIONS.STAFF_MANAGE);
    const allowed = new Set<string>(Object.values(ADMIN_PERMISSIONS));
    const wanted = Array.isArray(body.permissions)
      ? [...new Set(body.permissions.map(String).filter((p) => allowed.has(p)))] : [];
    await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.STAFF_MANAGE);
      const target = await tx.user.findFirst({ where: { id, role: { in: ["ADMIN", "STAFF"] } },
        select: { id: true, isSuperAdmin: true } });
      if (!target) throw new NotFoundException("Staff account not found.");
      if (target.isSuperAdmin && !actor.isSuperAdmin) throw new ForbiddenException("Only a super admin can change a super admin.");
      await tx.adminPermission.deleteMany({ where: { userId: id } });
      if (wanted.length) await tx.adminPermission.createMany({ data: wanted.map((permission) => ({ userId: id, permission })) });
      await this.audit(tx as never, actor.id, "panel.staff.permissions", "staff", id, { permissions: wanted });
    });
    return { ok: true, permissions: wanted };
  }

  async staffActive(auth: string | undefined, id: string, body: { active?: boolean }) {
    const actor = await this.access.require(auth, ADMIN_PERMISSIONS.STAFF_MANAGE);
    if (id === actor.id) throw new BadRequestException("You cannot deactivate your own account.");
    const active = Boolean(body.active);
    await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.STAFF_MANAGE);
      const target = await tx.user.findFirst({ where: { id, role: { in: ["ADMIN", "STAFF"] } },
        select: { id: true, isSuperAdmin: true } });
      if (!target) throw new NotFoundException("Staff account not found.");
      if (target.isSuperAdmin && !actor.isSuperAdmin) throw new ForbiddenException("Only a super admin can change a super admin.");
      await tx.user.update({ where: { id }, data: { isActive: active } });
      if (!active) await tx.customerSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit(tx as never, actor.id, active ? "panel.staff.activate" : "panel.staff.deactivate", "staff", id, {});
    });
    return { ok: true, active };
  }

  async inventory(auth: string | undefined, q?: string, filter?: string) {
    await this.catalog(auth);
    const term = (q ?? "").trim();
    const where: Record<string, unknown> = { trackInventory: true };
    if (filter === "low") where.stockOnHand = { gt: 0, lte: 5 };
    if (filter === "out") where.stockOnHand = { lte: 0 };
    if (filter === "live") where.status = "APPROVED";
    if (term) where.OR = [{ nameEn: { contains: term, mode: "insensitive" } }, { productCode: { contains: term } },
      { seller: { storeName: { contains: term, mode: "insensitive" } } }];
    const [rows, counts, movements] = await Promise.all([
      this.prisma.product.findMany({ where: where as never, orderBy: { stockOnHand: "asc" }, take: 100,
        select: { id: true, nameEn: true, productCode: true, status: true, stockOnHand: true, lowStockAlert: true, pricePaisa: true,
          seller: { select: { storeName: true } } } }),
      Promise.all([
        this.prisma.product.count({ where: { trackInventory: true, stockOnHand: { gt: 0, lte: 5 } } }),
        this.prisma.product.count({ where: { trackInventory: true, stockOnHand: { lte: 0 } } }),
        this.prisma.product.count({ where: { trackInventory: true } }),
      ]),
      this.prisma.adminAuditLog.findMany({ where: { action: "panel.inventory.adjust" }, orderBy: { createdAt: "desc" }, take: 30,
        include: { actor: { select: { name: true, email: true } } } }),
    ]);
    return { counts: { low: counts[0], out: counts[1], tracked: counts[2] },
      items: rows.map((r) => ({ ...r, pricePaisa: r.pricePaisa.toString(),
        health: r.stockOnHand <= 0 ? "out" : r.stockOnHand <= r.lowStockAlert ? "low" : "ok" })),
      movements: movements.map((m) => ({ id: m.id, productId: m.targetId, metadata: m.metadata,
        createdAt: m.createdAt.toISOString(), actor: m.actor?.name ?? m.actor?.email ?? "Admin" })) };
  }

  async inventoryAdjust(auth: string | undefined, body: { items?: Array<{ productId?: string; delta?: number; setTo?: number; reason?: string }> }) {
    const actor = await this.catalog(auth);
    const items = (body.items ?? []).slice(0, 100).filter((i) => i.productId);
    if (!items.length) throw new BadRequestException("Choose at least one product.");
    const results: Array<{ productId: string; stockOnHand: number }> = [];
    await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
      for (const item of items) {
        const product = await tx.product.findUnique({ where: { id: item.productId }, select: { id: true, stockOnHand: true, nameEn: true } });
        if (!product) throw new NotFoundException(`Product ${item.productId} not found.`);
        const next = item.setTo !== undefined
          ? clampInt(item.setTo, product.stockOnHand, 0, 1_000_000)
          : Math.max(0, product.stockOnHand + clampInt(item.delta, 0, -1_000_000, 1_000_000));
        await tx.product.update({ where: { id: product.id }, data: { stockOnHand: next } });
        await this.audit(tx as never, actor.id, "panel.inventory.adjust", "product", product.id,
          { name: product.nameEn, from: product.stockOnHand, to: next, reason: (item.reason ?? "").trim().slice(0, 200) });
        results.push({ productId: product.id, stockOnHand: next });
      }
    });
    return { ok: true, results };
  }

  async orders(auth: string | undefined, q?: string, status?: string, payment?: string, pageRaw?: string) {
    await this.catalog(auth);
    const page = clampInt(pageRaw, 1, 1, 10000);
    const take = 25;
    const term = (q ?? "").trim();
    const where: Record<string, unknown> = {};
    if (status && status !== "ALL") where.status = status;
    if (payment && payment !== "ALL") where.paymentMethod = payment;
    if (term) where.OR = [{ id: { contains: term } },
      { user: { OR: [{ name: { contains: term, mode: "insensitive" } }, { phone: { contains: term } }] } }];
    const [total, rows, counts] = await Promise.all([
      this.prisma.order.count({ where: where as never }),
      this.prisma.order.findMany({ where: where as never, orderBy: { createdAt: "desc" }, skip: (page - 1) * take, take,
        select: { id: true, status: true, paymentMethod: true, paymentStatus: true, totalPaisa: true, createdAt: true,
          user: { select: { id: true, name: true, phone: true } },
          sellerOrders: { select: { id: true, status: true, seller: { select: { storeName: true } } } },
          _count: { select: { items: true } } } }),
      this.prisma.order.groupBy({ by: ["status"], _count: true }),
    ]);
    const meta = await this.latestMeta("order", rows.map((r) => r.id));
    return { page, total, totalPages: Math.max(1, Math.ceil(total / take)),
      counts: counts.map((c) => ({ status: c.status, count: c._count })),
      orders: rows.map((r) => ({ ...r, totalPaisa: r.totalPaisa.toString(), createdAt: r.createdAt.toISOString(),
        priority: (meta.get(r.id)?.priority as string | undefined) ?? "NORMAL",
        tags: (meta.get(r.id)?.tags as string[] | undefined) ?? [],
        assignee: (meta.get(r.id)?.assignee as string | undefined) ?? null })) };
  }

  async orderDetail(auth: string | undefined, id: string) {
    await this.catalog(auth);
    const order = await this.prisma.order.findUnique({ where: { id },
      include: { user: { select: { id: true, name: true, phone: true, email: true } },
        items: { select: { id: true, productNameEn: true, quantity: true, unitPricePaisa: true, lineTotalPaisa: true } },
        sellerOrders: { select: { id: true, status: true, subtotalPaisa: true, seller: { select: { storeName: true, storeSlug: true } },
          shipment: { select: { courierName: true, trackingNumber: true, status: true } } } },
        events: { orderBy: { createdAt: "desc" }, take: 20, select: { id: true, eventType: true, note: true, actorRole: true, createdAt: true } } } });
    if (!order) throw new NotFoundException("Order not found.");
    const notes = await this.prisma.adminAuditLog.findMany({ where: { targetType: "order", targetId: id, action: { startsWith: "panel." } },
      orderBy: { createdAt: "desc" }, take: 30, include: { actor: { select: { name: true, email: true } } } });
    const meta = await this.latestMeta("order", [id]);
    return { order: { id: order.id, status: order.status, paymentMethod: order.paymentMethod, paymentStatus: order.paymentStatus,
        totalPaisa: order.totalPaisa.toString(), subtotalPaisa: order.subtotalPaisa.toString(),
        deliveryFeePaisa: order.deliveryFeePaisa.toString(), discountPaisa: order.discountPaisa.toString(),
        createdAt: order.createdAt.toISOString(), addressSnapshot: order.addressSnapshot, user: order.user,
        items: order.items.map((i) => ({ ...i, unitPricePaisa: i.unitPricePaisa.toString(), lineTotalPaisa: i.lineTotalPaisa.toString() })),
        sellerOrders: order.sellerOrders.map((s) => ({ ...s, subtotalPaisa: s.subtotalPaisa.toString() })),
        events: order.events.map((e) => ({ ...e, createdAt: e.createdAt.toISOString() })),
        priority: (meta.get(id)?.priority as string | undefined) ?? "NORMAL",
        tags: (meta.get(id)?.tags as string[] | undefined) ?? [],
        assignee: (meta.get(id)?.assignee as string | undefined) ?? null },
      notes: notes.map((n) => ({ id: n.id, action: n.action, metadata: n.metadata, createdAt: n.createdAt.toISOString(),
        actor: n.actor?.name ?? n.actor?.email ?? "Admin" })) };
  }

  async orderMeta(auth: string | undefined, ids: string[], body: { note?: string; tags?: unknown; priority?: string; assignee?: string }) {
    const actor = await this.catalog(auth);
    const cleanIds = [...new Set(ids.filter(Boolean))].slice(0, 100);
    if (!cleanIds.length) throw new BadRequestException("Choose at least one order.");
    const priority = body.priority && ["LOW", "NORMAL", "HIGH", "URGENT"].includes(body.priority) ? body.priority : undefined;
    const meta: Record<string, unknown> = {};
    if (body.note?.trim()) meta.note = body.note.trim().slice(0, 1000);
    if (body.tags !== undefined) meta.tags = cleanTags(body.tags);
    if (priority) meta.priority = priority;
    if (body.assignee !== undefined) meta.assignee = body.assignee.trim().slice(0, 120) || null;
    if (!Object.keys(meta).length) throw new BadRequestException("Nothing to save.");
    await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
      const found = await tx.order.count({ where: { id: { in: cleanIds } } });
      if (found !== cleanIds.length) throw new NotFoundException("One of those orders was not found.");
      for (const id of cleanIds) await this.audit(tx as never, actor.id, "panel.order.meta", "order", id, meta);
    });
    return { ok: true, updated: cleanIds.length };
  }

  async auditSearch(auth: string | undefined, q?: string, action?: string, pageRaw?: string) {
    await this.read(auth);
    const page = clampInt(pageRaw, 1, 1, 10000);
    const take = 50;
    const term = (q ?? "").trim();
    const where: Record<string, unknown> = {};
    if (action) where.action = { contains: action, mode: "insensitive" };
    if (term) where.OR = [{ targetId: { contains: term } }, { action: { contains: term, mode: "insensitive" } },
      { targetType: { contains: term, mode: "insensitive" } },
      { actor: { OR: [{ name: { contains: term, mode: "insensitive" } }, { email: { contains: term, mode: "insensitive" } }] } }];
    const [total, rows, actions] = await Promise.all([
      this.prisma.adminAuditLog.count({ where: where as never }),
      this.prisma.adminAuditLog.findMany({ where: where as never, orderBy: { createdAt: "desc" }, skip: (page - 1) * take, take,
        include: { actor: { select: { name: true, email: true, role: true } } } }),
      this.prisma.adminAuditLog.groupBy({ by: ["action"], _count: true, orderBy: { _count: { action: "desc" } }, take: 20 }),
    ]);
    return { page, total, totalPages: Math.max(1, Math.ceil(total / take)),
      actions: actions.map((a) => ({ action: a.action, count: a._count })),
      items: rows.map((r) => ({ id: r.id, action: r.action, targetType: r.targetType, targetId: r.targetId,
        metadata: r.metadata, createdAt: r.createdAt.toISOString(),
        actor: r.actor ? { name: r.actor.name, email: r.actor.email, role: r.actor.role } : null })) };
  }

  async exportCsv(auth: string | undefined, kind: string): Promise<{ filename: string; csv: string }> {
    const stamp = new Date().toISOString().slice(0, 10);
    if (kind === "orders") {
      await this.catalog(auth);
      const rows = await this.prisma.order.findMany({ orderBy: { createdAt: "desc" }, take: 2000,
        select: { id: true, status: true, paymentMethod: true, paymentStatus: true, totalPaisa: true, createdAt: true,
          user: { select: { name: true, phone: true, email: true } } } });
      return { filename: `anan-orders-${stamp}.csv`, csv: toCsv(
        ["order_id", "status", "payment_method", "payment_status", "total_taka", "customer", "phone", "email", "created_at"],
        rows.map((r) => [r.id, r.status, r.paymentMethod, r.paymentStatus, (Number(r.totalPaisa) / 100).toFixed(2),
          r.user.name ?? "", r.user.phone ?? "", r.user.email ?? "", r.createdAt.toISOString()])) };
    }
    if (kind === "products") {
      await this.catalog(auth);
      const rows = await this.prisma.product.findMany({ orderBy: { updatedAt: "desc" }, take: 2000,
        select: { id: true, productCode: true, nameEn: true, status: true, pricePaisa: true, stockOnHand: true,
          seller: { select: { storeName: true } }, category: { select: { nameEn: true } } } });
      return { filename: `anan-products-${stamp}.csv`, csv: toCsv(
        ["product_id", "code", "name", "status", "price_taka", "stock", "store", "category"],
        rows.map((r) => [r.id, r.productCode, r.nameEn, r.status, (Number(r.pricePaisa) / 100).toFixed(2),
          r.stockOnHand, r.seller.storeName, r.category.nameEn])) };
    }
    if (kind === "customers") {
      await this.catalog(auth);
      const rows = await this.prisma.user.findMany({ where: { role: "CUSTOMER" }, orderBy: { createdAt: "desc" }, take: 2000,
        select: { id: true, name: true, email: true, phone: true, isActive: true, createdAt: true, _count: { select: { orders: true } } } });
      return { filename: `anan-customers-${stamp}.csv`, csv: toCsv(
        ["customer_id", "name", "email", "phone", "active", "orders", "joined_at"],
        rows.map((r) => [r.id, r.name ?? "", r.email ?? "", r.phone ?? "", r.isActive, r._count.orders, r.createdAt.toISOString()])) };
    }
    if (kind === "audit") {
      await this.read(auth);
      const rows = await this.prisma.adminAuditLog.findMany({ orderBy: { createdAt: "desc" }, take: 2000,
        include: { actor: { select: { email: true } } } });
      return { filename: `anan-audit-${stamp}.csv`, csv: toCsv(
        ["id", "action", "target_type", "target_id", "actor_email", "created_at"],
        rows.map((r) => [r.id, r.action, r.targetType, r.targetId, r.actor?.email ?? "", r.createdAt.toISOString()])) };
    }
    if (kind === "settlements" || kind === "cod") {
      await this.access.require(auth, ADMIN_PERMISSIONS.FINANCE_MANAGE);
      if (kind === "settlements") {
        const rows = await this.prisma.sellerPayout.findMany({ orderBy: { requestedAt: "desc" }, take: 2000,
          include: { seller: { select: { storeName: true } } } });
        return { filename: `anan-settlements-${stamp}.csv`, csv: toCsv(
          ["payout_id", "store", "status", "amount_taka", "method", "requested_at", "paid_at"],
          rows.map((r) => [r.id, r.seller.storeName, r.status, (Number(r.amountPaisa) / 100).toFixed(2), r.method,
            r.requestedAt.toISOString(), r.paidAt?.toISOString() ?? ""])) };
      }
      const rows = await this.prisma.codSettlement.findMany({ orderBy: { createdAt: "desc" }, take: 2000,
        include: { seller: { select: { storeName: true } } } });
      return { filename: `anan-cod-${stamp}.csv`, csv: toCsv(
        ["cod_id", "store", "status", "expected_taka", "collected_taka", "remitted_taka", "created_at"],
        rows.map((r) => [r.id, r.seller.storeName, r.status, (Number(r.expectedAmountPaisa) / 100).toFixed(2),
          r.collectedAmountPaisa === null ? "" : (Number(r.collectedAmountPaisa) / 100).toFixed(2),
          r.remittedAmountPaisa === null ? "" : (Number(r.remittedAmountPaisa) / 100).toFixed(2),
          r.createdAt.toISOString()])) };
    }
    throw new BadRequestException("Unknown export.");
  }

  async health(auth?: string) {
    await this.read(auth);
    const started = Date.now();
    let database = "ok";
    try { await this.prisma.$queryRaw`SELECT 1`; } catch { database = "unavailable"; }
    const [unread, failedBookings, openIncidents, pendingPayouts, lowStock] = await Promise.all([
      this.prisma.adminNotification.count({ where: { readAt: null } }),
      this.prisma.courierBookingAttempt.count({ where: { success: false } }).catch(() => 0),
      this.prisma.systemIncident.count({ where: { status: { notIn: ["RESOLVED", "CLOSED"] } } }).catch(() => 0),
      this.prisma.sellerPayout.count({ where: { status: "REQUESTED" } }),
      this.prisma.product.count({ where: { trackInventory: true, status: "APPROVED", stockOnHand: { lte: 0 } } }),
    ]);
    return { status: database === "ok" ? "ready" : "degraded", database,
      dbLatencyMs: Date.now() - started, checkedAt: new Date().toISOString(),
      queues: { unreadNotifications: unread, failedBookings, openIncidents, pendingPayouts, outOfStockLive: lowStock } };
  }

  async analytics(auth: string | undefined, daysRaw?: string) {
    await this.read(auth);
    const days = clampInt(daysRaw, 30, 7, 180);
    const from = new Date(Date.now() - days * 86_400_000);
    const [orders, delivered, cancelled, returns, topStores, topProducts, topCustomers, shipments, reviews] = await Promise.all([
      this.prisma.order.count({ where: { createdAt: { gte: from } } }),
      this.prisma.order.count({ where: { createdAt: { gte: from }, status: "DELIVERED" } }),
      this.prisma.order.count({ where: { createdAt: { gte: from }, status: "CANCELLED" } }),
      this.prisma.returnRequest.count({ where: { createdAt: { gte: from } } }),
      this.prisma.sellerOrder.groupBy({ by: ["sellerId"], where: { createdAt: { gte: from }, status: { notIn: ["CANCELLED", "REJECTED"] } },
        _sum: { subtotalPaisa: true }, _count: true, orderBy: { _sum: { subtotalPaisa: "desc" } }, take: 8 }),
      this.prisma.orderItem.groupBy({ by: ["productId", "productNameEn"], where: { createdAt: { gte: from } },
        _sum: { quantity: true, lineTotalPaisa: true }, orderBy: { _sum: { lineTotalPaisa: "desc" } }, take: 8 }),
      this.prisma.order.groupBy({ by: ["userId"], where: { createdAt: { gte: from }, status: { not: "CANCELLED" } },
        _sum: { totalPaisa: true }, _count: true, orderBy: { _sum: { totalPaisa: "desc" } }, take: 8 }),
      this.prisma.courierShipment.groupBy({ by: ["courierName", "status"], where: { createdAt: { gte: from } }, _count: true }),
      this.prisma.productReview.groupBy({ by: ["rating"], where: { createdAt: { gte: from } }, _count: true }),
    ]);
    const storeNames = await this.prisma.sellerProfile.findMany({ where: { id: { in: topStores.map((s) => s.sellerId) } },
      select: { id: true, storeName: true } });
    const customerNames = await this.prisma.user.findMany({ where: { id: { in: topCustomers.map((c) => c.userId) } },
      select: { id: true, name: true, phone: true } });
    const delivery = new Map<string, { courier: string; total: number; delivered: number; failed: number }>();
    for (const s of shipments) {
      const row = delivery.get(s.courierName) ?? { courier: s.courierName, total: 0, delivered: 0, failed: 0 };
      row.total += s._count;
      if (s.status === "DELIVERED") row.delivered += s._count;
      if (["DELIVERY_FAILED", "RETURNED"].includes(s.status)) row.failed += s._count;
      delivery.set(s.courierName, row);
    }
    return { days,
      funnel: { orders, delivered, cancelled, returns,
        deliveryRatePct: orders ? Math.round((delivered / orders) * 1000) / 10 : 0,
        cancelRatePct: orders ? Math.round((cancelled / orders) * 1000) / 10 : 0,
        returnRatePct: delivered ? Math.round((returns / delivered) * 1000) / 10 : 0 },
      topStores: topStores.map((s) => ({ store: storeNames.find((n) => n.id === s.sellerId)?.storeName ?? s.sellerId,
        orders: s._count, revenuePaisa: String(s._sum.subtotalPaisa ?? 0n) })),
      topProducts: topProducts.map((p) => ({ productId: p.productId, name: p.productNameEn,
        quantity: p._sum.quantity ?? 0, revenuePaisa: String(p._sum.lineTotalPaisa ?? 0n) })),
      topCustomers: topCustomers.map((c) => { const u = customerNames.find((n) => n.id === c.userId);
        return { customer: u?.name ?? u?.phone ?? c.userId, orders: c._count, spendPaisa: String(c._sum.totalPaisa ?? 0n) }; }),
      deliveryPerformance: [...delivery.values()].map((d) => ({ ...d,
        successRatePct: d.total ? Math.round((d.delivered / d.total) * 1000) / 10 : 0 })),
      reviewRatings: reviews.map((r) => ({ rating: r.rating, count: r._count })).sort((a, b) => b.rating - a.rating),
    };
  }

  async notificationsMarkAll(auth?: string) {
    const actor = await this.read(auth);
    const result = await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId);
      return tx.adminNotification.updateMany({ where: { readAt: null }, data: { readAt: new Date() } });
    });
    return { ok: true, marked: result.count };
  }

  async broadcast(auth: string | undefined, body: { title?: string; message?: string; audience?: string }) {
    const actor = await this.catalog(auth);
    const title = (body.title ?? "").trim().slice(0, 140);
    const message = (body.message ?? "").trim().slice(0, 1000);
    if (!title || !message) throw new BadRequestException("Title and message are required.");
    const audience = body.audience === "admin" ? "admin" : "sellers";
    let sent = 0;
    await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
      if (audience === "admin") {
        await tx.adminNotification.create({ data: { type: "BROADCAST", title, message, targetType: "broadcast",
          targetId: actor.id, dedupeKey: `broadcast-${actor.id}-${Date.now()}` } });
        sent = 1;
      } else {
        const sellers = await tx.sellerProfile.findMany({ where: { status: "APPROVED" }, select: { id: true }, take: 2000 });
        if (sellers.length) {
          await tx.sellerNotification.createMany({ data: sellers.map((s) => ({
            sellerProfileId: s.id, type: "ADMIN_BROADCAST", title, message })) });
        }
        sent = sellers.length;
      }
      await this.audit(tx as never, actor.id, "panel.notification.broadcast", "broadcast", audience, { title, sent });
    });
    return { ok: true, audience, sent };
  }

  async reviewsBulk(auth: string | undefined, body: { ids?: string[]; action?: string }) {
    const actor = await this.catalog(auth);
    const ids = [...new Set((body.ids ?? []).filter(Boolean))].slice(0, 100);
    if (!ids.length) throw new BadRequestException("Choose at least one review.");
    const status = body.action === "hide" ? "HIDDEN" : body.action === "publish" ? "PUBLISHED" : null;
    if (!status) throw new BadRequestException("Choose publish or hide.");
    const result = await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
      const updated = await tx.productReview.updateMany({ where: { id: { in: ids } }, data: { status } });
      await this.audit(tx as never, actor.id, `panel.review.${body.action}`, "review", ids.join(","), { count: updated.count });
      return updated;
    });
    return { ok: true, updated: result.count };
  }

  async reviewStats(auth?: string) {
    await this.read(auth);
    const [byStatus, byRating, avg] = await Promise.all([
      this.prisma.productReview.groupBy({ by: ["status"], _count: true }),
      this.prisma.productReview.groupBy({ by: ["rating"], _count: true }),
      this.prisma.productReview.aggregate({ _avg: { rating: true }, _count: true }),
    ]);
    return { total: avg._count, average: avg._avg.rating ? Math.round(avg._avg.rating * 10) / 10 : null,
      byStatus: byStatus.map((s) => ({ status: s.status, count: s._count })),
      byRating: byRating.map((r) => ({ rating: r.rating, count: r._count })).sort((a, b) => b.rating - a.rating) };
  }
}
