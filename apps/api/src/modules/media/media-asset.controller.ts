import { Body, Controller, Delete, Get, Headers, Param, Patch, Post, Query, Req } from "@nestjs/common";
import { Request } from "express";
import { AdminAccessService } from "../auth/admin-access.service";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { MediaAssetService } from "./media-asset.service";

@Controller("media/assets")
export class MediaAssetController {
  constructor(
    private readonly service: MediaAssetService,
    private readonly access: AdminAccessService,
  ) {}

  private async guard(authorization?: string) {
    await this.access.require(authorization, ADMIN_PERMISSIONS.CATALOG_MANAGE);
  }

  @Post("upload")
  async upload(
    @Headers("authorization") authorization: string | undefined,
    @Req() req: Request,
    @Query("ownerType") ownerType?: string,
    @Query("ownerId") ownerId?: string,
  ) {
    await this.guard(authorization);
    return this.service.directUpload(authorization, req, ownerType, ownerId);
  }

  @Post()
  async register(
    @Headers("authorization") authorization: string | undefined,
    @Body() input: {
      storageKey: string;
      contentType: string;
      sizeBytes: number;
      fileName: string;
      altText?: string | null;
      width?: number | null;
      height?: number | null;
      ownerType?: string | null;
      ownerId?: string | null;
    },
  ) {
    await this.guard(authorization);
    return this.service.registerAsset(input);
  }

  @Get()
  async list(
    @Headers("authorization") authorization: string | undefined,
    @Query("status") status?: string,
    @Query("ownerType") ownerType?: string,
    @Query("ownerId") ownerId?: string,
    @Query("search") search?: string,
    @Query("limit") limit?: string,
  ) {
    await this.guard(authorization);
    return this.service.listAssets({
      status,
      ownerType,
      ownerId,
      search,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get(":id/usage")
  async usage(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    await this.guard(authorization);
    return this.service.getUsage(id).then((usages) => ({ usages }));
  }

  @Patch(":id/archive")
  async archive(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    await this.guard(authorization);
    return this.service.archive(id);
  }

  @Patch(":id/restore")
  async restore(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    await this.guard(authorization);
    return this.service.restore(id);
  }

  @Delete(":id")
  async delete(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    await this.guard(authorization);
    return this.service.permanentDelete(id);
  }

  @Post("track-usage")
  async trackUsage(
    @Headers("authorization") authorization: string | undefined,
    @Body() input: { assetId: string; entityType: string; entityId: string; field: string },
  ) {
    await this.guard(authorization);
    return this.service.trackUsage(input.assetId, input.entityType, input.entityId, input.field).then(() => ({ ok: true }));
  }

  @Post("remove-usage")
  async removeUsage(
    @Headers("authorization") authorization: string | undefined,
    @Body() input: { assetId: string; entityType: string; entityId: string; field: string },
  ) {
    await this.guard(authorization);
    return this.service.removeUsage(input.assetId, input.entityType, input.entityId, input.field).then(() => ({ ok: true }));
  }
}