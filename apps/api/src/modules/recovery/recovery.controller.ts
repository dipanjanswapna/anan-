import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from "@nestjs/common";
import { AdminAccessService } from "../auth/admin-access.service";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { RecoveryService } from "./recovery.service";

@Controller("admin/recovery-jobs")
export class RecoveryController {
  constructor(
    private readonly recovery: RecoveryService,
    private readonly access: AdminAccessService,
  ) {}

  @Get()
  async list(
    @Headers("authorization") authorization?: string,
    @Query("status") status?: string,
    @Query("operation") operation?: string,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
  ) {
    await this.access.require(authorization, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
    return this.recovery.list({
      status,
      operation,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get(":id")
  async detail(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    await this.access.require(authorization, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
    return this.recovery.detail(id);
  }

  @Patch(":id/retry")
  async retry(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    const actor = await this.access.require(authorization, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
    return this.recovery.retry(id, actor.sessionId);
  }
}