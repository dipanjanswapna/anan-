import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from "@nestjs/common";
import { ADMIN_PERMISSIONS } from "../../auth/admin-permissions";
import { AdminAccessService } from "../../auth/admin-access.service";
import { SteadfastAccountsService } from "./steadfast-accounts.service";
import { CreateSteadfastCentralAccountDto, UpdateSteadfastCentralAccountDto } from "./dto/steadfast-account.dto";

/**
 * Admin → Delivery management → Courier providers → Steadfast (central account).
 * Every route needs the platform permission. Replies carry field names, health
 * words and timestamps only, never a key value.
 */
@Controller("admin/delivery/steadfast")
export class AdminSteadfastController {
  constructor(
    private readonly accounts: SteadfastAccountsService,
    private readonly access: AdminAccessService,
  ) {}

  private async actor(authorization?: string): Promise<string> {
    const admin = await this.access.require(authorization, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
    return admin.id;
  }

  @Get("accounts")
  async list(@Headers("authorization") authorization?: string) {
    await this.actor(authorization);
    return this.accounts.list();
  }

  @Post("accounts")
  async create(@Headers("authorization") authorization: string | undefined, @Body() input: CreateSteadfastCentralAccountDto) {
    const actorUserId = await this.actor(authorization);
    return this.accounts.create(actorUserId, input as unknown as Record<string, unknown>);
  }

  @Patch("accounts/:id")
  async update(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: UpdateSteadfastCentralAccountDto,
  ) {
    const actorUserId = await this.actor(authorization);
    return this.accounts.update(actorUserId, id, input);
  }

  @Post("accounts/:id/test")
  async test(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    const actorUserId = await this.actor(authorization);
    return this.accounts.test(actorUserId, id);
  }

  @Get("health")
  async health(@Headers("authorization") authorization: string | undefined, @Query("accountId") accountId?: string) {
    await this.actor(authorization);
    return this.accounts.health(accountId);
  }
}
