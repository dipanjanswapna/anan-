import { Body, Controller, Delete, Get, Headers, Param, Patch, Post, Query } from "@nestjs/common";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { AdminAccessService } from "../auth/admin-access.service";
import { LocationMappingService, type MappingInput } from "./location-mapping.service";

/**
 * Admin → Delivery → Location mapping. Every route needs PLATFORM_MANAGE.
 * This is the only place an ANAN geo unit is bound to a courier's own IDs,
 * so a booking never borrows another provider's number.
 */
@Controller("admin/delivery/location-mappings")
export class AdminLocationMappingController {
  constructor(
    private readonly mappings: LocationMappingService,
    private readonly access: AdminAccessService,
  ) {}

  private async actor(authorization?: string) {
    const admin = await this.access.require(authorization, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
    return { userId: admin.id, sessionId: admin.sessionId };
  }

  @Get()
  async list(@Headers("authorization") authorization?: string, @Query("provider") provider?: string) {
    await this.actor(authorization);
    return this.mappings.list(provider);
  }

  @Post()
  async create(@Headers("authorization") authorization: string | undefined, @Body() input: MappingInput) {
    const actor = await this.actor(authorization);
    return this.mappings.create(actor, input);
  }

  @Patch(":id")
  async update(@Headers("authorization") authorization: string | undefined, @Param("id") id: string, @Body() input: Partial<MappingInput>) {
    const actor = await this.actor(authorization);
    return this.mappings.update(actor, id, input);
  }

  @Delete(":id")
  async remove(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    const actor = await this.actor(authorization);
    return this.mappings.remove(actor, id);
  }
}
