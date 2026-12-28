import { Body, Controller, Get, Headers, Param, Patch, Query } from "@nestjs/common";
import { AdminAccessService } from "../auth/admin-access.service";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { IncidentService } from "./incident.service";

@Controller("admin/incidents")
export class IncidentController {
  constructor(
    private readonly incidents: IncidentService,
    private readonly access: AdminAccessService,
  ) {}

  @Get()
  async list(
    @Headers("authorization") authorization?: string,
    @Query("status") status?: string,
    @Query("severity") severity?: string,
    @Query("category") category?: string,
    @Query("search") search?: string,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
  ) {
    await this.access.require(authorization, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
    return this.incidents.list({
      status,
      severity,
      category,
      search,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get(":id")
  async detail(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    await this.access.require(authorization, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
    return this.incidents.detail(id);
  }

  @Patch(":id/escalate")
  async escalate(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() body: { note?: string },
  ) {
    const actor = await this.access.require(authorization, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
    return this.incidents.transition(id, "INVESTIGATING", { actorUserId: actor.id, sessionId: actor.sessionId, note: body?.note });
  }

  @Patch(":id/recover")
  async recover(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() body: { note?: string },
  ) {
    const actor = await this.access.require(authorization, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
    return this.incidents.transition(id, "RECOVERING", { actorUserId: actor.id, sessionId: actor.sessionId, note: body?.note });
  }

  @Patch(":id/resolve")
  async resolve(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() body: { note?: string; evidence?: unknown },
  ) {
    const actor = await this.access.require(authorization, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
    return this.incidents.transition(id, "RESOLVED", {
      actorUserId: actor.id,
      sessionId: actor.sessionId,
      note: body?.note,
      evidence: body?.evidence as any,
    });
  }

  @Patch(":id/close")
  async close(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() body: { note?: string },
  ) {
    const actor = await this.access.require(authorization, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
    return this.incidents.transition(id, "CLOSED", { actorUserId: actor.id, sessionId: actor.sessionId, note: body?.note });
  }
}
