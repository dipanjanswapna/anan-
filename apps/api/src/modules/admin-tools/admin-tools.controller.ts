import { Body, Controller, Get, Headers, Post } from "@nestjs/common";
import { AdminAccessService } from "../auth/admin-access.service";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { AdminToolsService } from "./admin-tools.service";

@Controller("admin/tools")
export class AdminToolsController {
  constructor(
    private readonly tools: AdminToolsService,
    private readonly access: AdminAccessService,
  ) {}

  private async ctx(authorization?: string) {
    return this.access.require(authorization, ADMIN_PERMISSIONS.CATALOG_MANAGE);
  }

  @Post("quality")
  async quality(@Headers("authorization") authorization: string | undefined, @Body() body: { product: unknown }) {
    await this.ctx(authorization);
    return this.tools.quality(body?.product);
  }

  @Post("duplicate")
  async duplicate(@Headers("authorization") authorization: string | undefined, @Body() body: { product: unknown; candidates?: unknown[] }) {
    await this.ctx(authorization);
    return this.tools.duplicate(body?.product, body?.candidates ?? []);
  }

  @Post("price")
  async price(@Headers("authorization") authorization: string | undefined, @Body() body: { product: unknown }) {
    await this.ctx(authorization);
    return this.tools.price(body?.product);
  }

  @Post("seo")
  async seo(@Headers("authorization") authorization: string | undefined, @Body() body: { product: unknown }) {
    await this.ctx(authorization);
    return this.tools.seo(body?.product);
  }

  @Post("bulk-validate")
  async bulkValidate(@Headers("authorization") authorization: string | undefined, @Body() body: { rows: unknown[]; categories?: unknown[] }) {
    await this.ctx(authorization);
    return this.tools.bulkValidate(body?.rows ?? [], body?.categories ?? []);
  }

  @Post("inspect-image")
  async inspectImage(@Headers("authorization") authorization: string | undefined, @Body() body: { imageUrl?: string; imageBase64?: string }) {
    await this.ctx(authorization);
    return this.tools.inspectImage(body?.imageUrl, body?.imageBase64);
  }
}