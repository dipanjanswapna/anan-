import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from "@nestjs/common";
import { SundarbanService } from "./sundarban.service";
import { DeliveryService } from "../delivery.service";

@Controller("sellers/me/delivery/sundarban")
export class SellerSundarbanController {
  constructor(private readonly sundarban: SundarbanService, private readonly delivery: DeliveryService) {}

  @Post("batches")
  createBatch(@Headers("authorization") authorization: string | undefined, @Body() body: { sellerOrderIds: string[]; branchId?: string; note?: string }) {
    return this.delivery.sellerContext(authorization).then(({ seller }) => this.sundarban.createBatch(seller.id, body));
  }

  @Get("batches")
  listBatches(@Headers("authorization") authorization: string | undefined) {
    return this.delivery.sellerContext(authorization).then(({ seller }) => this.sundarban.listBatches(seller.id));
  }

  @Get("batches/:id")
  getBatch(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.delivery.sellerContext(authorization).then(({ seller }) => this.sundarban.getBatch(seller.id, id));
  }

  @Post("batches/:id/export")
  exportBatch(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.delivery.sellerContext(authorization).then(async ({ seller }) => {
      const batch = await this.sundarban.getBatch(seller.id, id);
      await this.sundarban.markExported(seller.id, id);
      return { filename: `sundarban-batch-${id}.csv`, csv: this.sundarban.exportCsv(batch) };
    });
  }

  @Post("batches/:id/handover")
  handover(@Headers("authorization") authorization: string | undefined, @Param("id") id: string, @Body() body: { branchId?: string; parcelCount: number; note?: string; handedOverAt?: string }) {
    return this.delivery.sellerContext(authorization).then(({ seller }) => this.sundarban.recordHandover(seller.id, id, body));
  }

  @Post("batches/:id/import-cn")
  importCn(@Headers("authorization") authorization: string | undefined, @Param("id") id: string, @Body() body: { rows: { invoiceNo: string; cnNumber: string }[] }) {
    return this.delivery.sellerContext(authorization).then(({ seller }) => this.sundarban.importCn(seller.id, id, body.rows ?? []));
  }

  @Post("tracking")
  tracking(@Headers("authorization") authorization: string | undefined, @Body() body: { cnNumber: string; status: string; note?: string }) {
    return this.delivery.sellerContext(authorization).then(({ seller }) => this.sundarban.updateTracking(seller.id, body.cnNumber, body.status, body.note));
  }
}

@Controller("admin/delivery/sundarban")
export class AdminSundarbanController {
  constructor(private readonly sundarban: SundarbanService, private readonly delivery: DeliveryService) {}

  @Get("branches")
  listBranches(@Headers("authorization") authorization: string | undefined) {
    return this.delivery.adminOverview(authorization).then(() => this.sundarban.listBranches());
  }

  @Post("branches")
  createBranch(@Headers("authorization") authorization: string | undefined, @Body() body: any) {
    return this.delivery.adminOverview(authorization).then(() => this.sundarban.createBranch(body));
  }

  @Patch("branches/:id")
  updateBranch(@Headers("authorization") authorization: string | undefined, @Param("id") id: string, @Body() body: any) {
    return this.delivery.adminOverview(authorization).then(() => this.sundarban.updateBranch(id, body));
  }
}
