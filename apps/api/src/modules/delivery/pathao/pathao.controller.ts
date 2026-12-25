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
  async create(@Headers("authorization") authorization: string | undefined, @Body() input: CreatePathaoCentralAccountDto) {
    const actorUserId = await this.actor(authorization);
    return this.accounts.create(actorUserId, input as unknown as Record<string, string | boolean | undefined>);
  }

  @Patch("accounts/:id")
  async update(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: UpdatePathaoCentralAccountDto,
  ) {
    const actorUserId = await this.actor(authorization);
    return this.accounts.update(actorUserId, id, input);
  }

  @Post("accounts/:id/test")
  async test(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    const actorUserId = await this.actor(authorization);
    return this.accounts.test(actorUserId, id);
  }

  @Post("accounts/:id/refresh")
  async refresh(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    const actorUserId = await this.actor(authorization);
    return this.accounts.refresh(actorUserId, id);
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
    const actorUserId = await this.actor(authorization);
    return this.accounts.createStore(actorUserId, id, input);
  }

  @Post("accounts/:id/stores/sync")
  async syncStores(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    const actorUserId = await this.actor(authorization);
    return this.accounts.syncStores(actorUserId, id);
  }

  @Get("locations")
  async locations(@Headers("authorization") authorization?: string, @Query("kind") kind?: string, @Query("parentId") parentId?: string) {
    await this.actor(authorization);
    const parent = parentId != null && parentId !== "" ? Number(parentId) : undefined;
    return this.accounts.locations(kind, Number.isFinite(parent) ? parent : undefined);
  }

  @Post("accounts/:id/locations/sync")
  async syncLocations(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    const actorUserId = await this.actor(authorization);
    return this.accounts.syncLocations(actorUserId, id);
  }

  @Get("health")
  async health(@Headers("authorization") authorization: string | undefined, @Query("accountId") accountId?: string) {
    await this.actor(authorization);
    return this.accounts.health(accountId);
  }
}
