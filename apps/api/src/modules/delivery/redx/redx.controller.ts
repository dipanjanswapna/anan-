import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from "@nestjs/common";
import { ADMIN_PERMISSIONS } from "../../auth/admin-permissions";
import { AdminAccessService } from "../../auth/admin-access.service";
import { RedxAccountsService } from "./redx-accounts.service";
import { CreateRedxCentralAccountDto, UpdateRedxCentralAccountDto } from "./dto/redx-account.dto";

/**
 * Admin → Delivery management → Courier providers → RedX (central account).
 * Every route needs an Admin session with the platform permission. The browser
 * never sees the token: replies carry field names, health words, counts and
 * timestamps only.
 */
@Controller("admin/delivery/redx")
export class AdminRedxController {
  constructor(
    private readonly accounts: RedxAccountsService,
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
  async create(@Headers("authorization") authorization: string | undefined, @Body() input: CreateRedxCentralAccountDto) {
    const actorUserId = await this.actor(authorization);
    return this.accounts.create(actorUserId, input as unknown as Record<string, unknown>);
  }

  @Patch("accounts/:id")
  async update(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: UpdateRedxCentralAccountDto,
  ) {
    const actorUserId = await this.actor(authorization);
    return this.accounts.update(actorUserId, id, input);
  }

  @Post("accounts/:id/test")
  async test(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    const actorUserId = await this.actor(authorization);
    return this.accounts.test(actorUserId, id);
  }

  @Post("accounts/:id/stores/sync")
  async syncStores(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    const actorUserId = await this.actor(authorization);
    return this.accounts.syncStores(actorUserId, id);
  }

  @Get("stores")
  async stores(@Headers("authorization") authorization: string | undefined, @Query("accountId") accountId?: string) {
    await this.actor(authorization);
    return this.accounts.stores(accountId ?? "");
  }

  @Get("health")
  async health(@Headers("authorization") authorization: string | undefined, @Query("accountId") accountId?: string) {
    await this.actor(authorization);
    return this.accounts.health(accountId);
  }
}
