import { Body, Controller, Get, Headers, Param, Patch, Post, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import { AdminPanelService } from "./admin-panel.service";
import { SellerPanelService } from "./seller-panel.service";

function sendCsv(res: Response, file: { filename: string; csv: string }) {
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${file.filename}"`);
  res.send(file.csv);
}

@Controller("admin/panel")
export class AdminPanelController {
  constructor(private readonly panel: AdminPanelService) {}

  @Get("badges") badges(@Headers("authorization") a?: string) { return this.panel.badges(a); }
  @Get("dashboard") dashboard(@Headers("authorization") a?: string, @Query("days") days?: string) {
    return this.panel.dashboard(a, days);
  }
  @Get("search") search(@Headers("authorization") a?: string, @Query("q") q?: string) { return this.panel.search(a, q); }
  @Get("customers") customers(@Headers("authorization") a?: string, @Query("q") q?: string,
    @Query("page") page?: string, @Query("filter") filter?: string) { return this.panel.customers(a, q, page, filter); }
  @Get("customers/:id") customer(@Headers("authorization") a: string | undefined, @Param("id") id: string) {
    return this.panel.customerDetail(a, id);
  }
  @Post("customers/:id/meta") customerMeta(@Headers("authorization") a: string | undefined,
    @Param("id") id: string, @Body() body: { note?: string; tags?: unknown }) { return this.panel.customerMeta(a, id, body ?? {}); }
  @Post("customers/:id/block") customerBlock(@Headers("authorization") a: string | undefined,
    @Param("id") id: string, @Body() body: { blocked?: boolean; reason?: string }) { return this.panel.customerBlock(a, id, body ?? {}); }
  @Get("staff") staff(@Headers("authorization") a?: string) { return this.panel.staff(a); }
  @Post("staff/:id/permissions") staffPermissions(@Headers("authorization") a: string | undefined,
    @Param("id") id: string, @Body() body: { permissions?: unknown }) { return this.panel.staffPermissions(a, id, body ?? {}); }
  @Post("staff/:id/active") staffActive(@Headers("authorization") a: string | undefined,
    @Param("id") id: string, @Body() body: { active?: boolean }) { return this.panel.staffActive(a, id, body ?? {}); }
  @Get("inventory") inventory(@Headers("authorization") a?: string, @Query("q") q?: string, @Query("filter") filter?: string) {
    return this.panel.inventory(a, q, filter);
  }
  @Post("inventory/adjust") inventoryAdjust(@Headers("authorization") a: string | undefined,
    @Body() body: { items?: Array<{ productId?: string; delta?: number; setTo?: number; reason?: string }> }) {
    return this.panel.inventoryAdjust(a, body ?? {});
  }
  @Get("orders") orders(@Headers("authorization") a?: string, @Query("q") q?: string, @Query("status") status?: string,
    @Query("payment") payment?: string, @Query("page") page?: string) { return this.panel.orders(a, q, status, payment, page); }
  @Get("orders/:id") order(@Headers("authorization") a: string | undefined, @Param("id") id: string) {
    return this.panel.orderDetail(a, id);
  }
  @Post("orders/meta") ordersMeta(@Headers("authorization") a: string | undefined,
    @Body() body: { ids?: string[]; note?: string; tags?: unknown; priority?: string; assignee?: string }) {
    return this.panel.orderMeta(a, body?.ids ?? [], body ?? {});
  }
  @Get("audit") audit(@Headers("authorization") a?: string, @Query("q") q?: string,
    @Query("action") action?: string, @Query("page") page?: string) { return this.panel.auditSearch(a, q, action, page); }
  @Get("export/:kind") async exportCsv(@Headers("authorization") a: string | undefined,
    @Param("kind") kind: string, @Res() res: Response) { sendCsv(res, await this.panel.exportCsv(a, kind)); }
  @Get("health") health(@Headers("authorization") a?: string) { return this.panel.health(a); }
  @Get("analytics") analytics(@Headers("authorization") a?: string, @Query("days") days?: string) {
    return this.panel.analytics(a, days);
  }
  @Post("notifications/mark-all") markAll(@Headers("authorization") a?: string) { return this.panel.notificationsMarkAll(a); }
  @Post("notifications/broadcast") broadcast(@Headers("authorization") a: string | undefined,
    @Body() body: { title?: string; message?: string; audience?: string }) { return this.panel.broadcast(a, body ?? {}); }
  @Post("reviews/bulk") reviewsBulk(@Headers("authorization") a: string | undefined,
    @Body() body: { ids?: string[]; action?: string }) { return this.panel.reviewsBulk(a, body ?? {}); }
  @Get("reviews/stats") reviewStats(@Headers("authorization") a?: string) { return this.panel.reviewStats(a); }
}

@Controller("sellers/me/panel")
export class SellerPanelController {
  constructor(private readonly panel: SellerPanelService) {}

  @Get("badges") badges(@Headers("authorization") a?: string) { return this.panel.badges(a); }
  @Get("dashboard") dashboard(@Headers("authorization") a?: string, @Query("days") days?: string) {
    return this.panel.dashboard(a, days);
  }
  @Get("search") search(@Headers("authorization") a?: string, @Query("q") q?: string) { return this.panel.search(a, q); }
  @Get("products") products(@Headers("authorization") a?: string) { return this.panel.products(a); }
  @Post("products/bulk") productsBulk(@Headers("authorization") a: string | undefined,
    @Body() body: { ids?: string[]; priceAdjustPct?: number; stockSet?: number; lowStockAlert?: number; visibility?: string }) {
    return this.panel.productsBulk(a, body ?? {});
  }
  @Post("products/:id/duplicate") duplicate(@Headers("authorization") a: string | undefined, @Param("id") id: string) {
    return this.panel.duplicate(a, id);
  }
  @Patch("products/:id/images/order") reorder(@Headers("authorization") a: string | undefined,
    @Param("id") id: string, @Body() body: { imageIds?: string[] }) { return this.panel.reorderImages(a, id, body ?? {}); }
  @Get("payout-calendar") payoutCalendar(@Headers("authorization") a?: string) { return this.panel.payoutCalendar(a); }
  @Get("checklist") checklist(@Headers("authorization") a?: string) { return this.panel.checklist(a); }
  @Get("store-share") storeShare(@Headers("authorization") a?: string) { return this.panel.storeShare(a); }
  @Get("canned-replies") canned(@Headers("authorization") a?: string) { return this.panel.cannedReplies(a); }
  @Post("canned-replies") saveCanned(@Headers("authorization") a: string | undefined, @Body() body: { replies?: unknown }) {
    return this.panel.saveCannedReplies(a, body ?? {});
  }
  @Get("notifications") notifications(@Headers("authorization") a?: string) { return this.panel.notifications(a); }
  @Post("notifications/mark-all") markAll(@Headers("authorization") a?: string) { return this.panel.notificationsMarkAll(a); }
  @Get("export/:kind") async exportCsv(@Headers("authorization") a: string | undefined,
    @Param("kind") kind: string, @Res() res: Response) { sendCsv(res, await this.panel.exportCsv(a, kind)); }
}
