import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from "@nestjs/common";
import { ADMIN_PERMISSIONS } from "../../auth/admin-permissions";
import { AdminAccessService } from "../../auth/admin-access.service";
import { RedxAccountsService } from "./redx-accounts.service";
import { CreateRedxCentralAccountDto, UpdateRedxCentralAccountDto } from "./dto/redx-account.dto";
import { RedxStoresService } from "./redx-stores.service";
import { RedxPickupStoreDto } from "../dto/delivery-system.dto";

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
    private readonly storesService: RedxStoresService,
  ) {}

  private async actor(authorization?: string) {
    const admin = await this.access.require(authorization, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
    return { userId: admin.id, sessionId: admin.sessionId };
  }

  @Get("accounts")
  async list(@Headers("authorization") authorization?: string) {
    await this.actor(authorization);
    return this.accounts.list();
  }

  @Post("accounts")
  async create(@Headers("authorization") authorization: string | undefined, @Body() input: CreateRedxCentralAccountDto) {
    const actor = await this.actor(authorization);
    return this.accounts.create(actor, input as unknown as Record<string, unknown>);
  }

  @Patch("accounts/:id")
  async update(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: UpdateRedxCentralAccountDto,
  ) {
    const actor = await this.actor(authorization);
    return this.accounts.update(actor, id, input);
  }

  @Post("accounts/:id/test")
  async test(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    const actor = await this.actor(authorization);
    return this.accounts.test(actor, id);
  }

  @Post("accounts/:id/stores/sync")
  async syncStores(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    const actor = await this.actor(authorization);
    return this.accounts.syncStores(actor, id);
  }

  @Get("stores")
  async stores(@Headers("authorization") authorization: string | undefined, @Query("accountId") accountId?: string) {
    await this.actor(authorization);
    return this.accounts.stores(accountId ?? "");
  }

  @Get("pickup-stores")
  async pickupStores(@Headers("authorization") authorization?: string) {
    return this.storesService.adminStores(authorization);
  }

  @Post("pickup-stores")
  async createPickupStore(@Headers("authorization") authorization: string | undefined, @Body() input: RedxPickupStoreDto) {
    return this.storesService.adminCreatePlatformStore(authorization, input);
  }

  @Get("areas")
  async areas(@Headers("authorization") authorization: string | undefined, @Query("postCode") postCode?: string, @Query("districtName") districtName?: string) {
    return this.storesService.adminAreas(authorization, { postCode, districtName });
  }

  @Get("health")
  async health(@Headers("authorization") authorization: string | undefined, @Query("accountId") accountId?: string) {
    await this.actor(authorization);
    return this.accounts.health(accountId);
  }
}
