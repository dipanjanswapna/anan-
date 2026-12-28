import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from "@nestjs/common";
import { ADMIN_PERMISSIONS } from "../../auth/admin-permissions";
import { AdminAccessService } from "../../auth/admin-access.service";
import { PathaoAccountsService } from "./pathao-accounts.service";
import { CreatePathaoCentralAccountDto, CreatePathaoStoreDto, UpdatePathaoCentralAccountDto } from "./dto/pathao-account.dto";

/**
 * Admin → Delivery management → Courier providers → Pathao (central account).
 *
 * Every route needs an Admin session with the platform permission. The browser
 * never sees a credential or a token: the replies carry field names, health
 * words, counts and timestamps only.
 */
@Controller("admin/delivery/pathao")
export class AdminPathaoController {
  constructor(
    private readonly accounts: PathaoAccountsService,
    private readonly access: AdminAccessService,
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
  async create(@Headers("authorization") authorization: string | undefined, @Body() input: CreatePathaoCentralAccountDto) {
    const actor = await this.actor(authorization);
    return this.accounts.create(actor, input as unknown as Record<string, string | boolean | undefined>);
  }

  @Patch("accounts/:id")
  async update(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: UpdatePathaoCentralAccountDto,
  ) {
    const actor = await this.actor(authorization);
    return this.accounts.update(actor, id, input);
  }

  @Post("accounts/:id/test")
  async test(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    const actor = await this.actor(authorization);
    return this.accounts.test(actor, id);
  }

  @Post("accounts/:id/refresh")
  async refresh(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    const actor = await this.actor(authorization);
    return this.accounts.refresh(actor, id);
  }

  @Get("stores")
  async stores(@Headers("authorization") authorization: string | undefined, @Query("accountId") accountId?: string) {
    await this.actor(authorization);
    return this.accounts.stores(accountId ?? "");
  }

  @Post("accounts/:id/stores")
  async createStore(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: CreatePathaoStoreDto,
  ) {
    const actor = await this.actor(authorization);
    return this.accounts.createStore(actor, id, input);
  }

  @Post("accounts/:id/stores/sync")
  async syncStores(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    const actor = await this.actor(authorization);
    return this.accounts.syncStores(actor, id);
  }

  @Get("locations")
  async locations(@Headers("authorization") authorization?: string, @Query("kind") kind?: string, @Query("parentId") parentId?: string) {
    await this.actor(authorization);
    const parent = parentId != null && parentId !== "" ? Number(parentId) : undefined;
    return this.accounts.locations(kind, Number.isFinite(parent) ? parent : undefined);
  }

  @Post("accounts/:id/locations/sync")
  async syncLocations(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    const actor = await this.actor(authorization);
    return this.accounts.syncLocations(actor, id);
  }

  @Get("health")
  async health(@Headers("authorization") authorization: string | undefined, @Query("accountId") accountId?: string) {
    await this.actor(authorization);
    return this.accounts.health(accountId);
  }
}
