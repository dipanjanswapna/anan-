import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from "@nestjs/common";
import { ADMIN_PERMISSIONS } from "../../auth/admin-permissions";
import { AdminAccessService } from "../../auth/admin-access.service";
import { PaperflyAccountsService } from "./paperfly-accounts.service";
import { CreatePaperflyCentralAccountDto, UpdatePaperflyCentralAccountDto } from "./dto/paperfly-account.dto";

/**
 * Admin → Delivery management → Courier providers → Paperfly (central account).
 * Every route needs an Admin session with the platform permission. Replies
 * carry field names, health words, counts and timestamps only — never a
 * credential value.
 */
@Controller("admin/delivery/paperfly")
export class AdminPaperflyController {
  constructor(
    private readonly accounts: PaperflyAccountsService,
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
  async create(@Headers("authorization") authorization: string | undefined, @Body() input: CreatePaperflyCentralAccountDto) {
    const actor = await this.actor(authorization);
    return this.accounts.create(actor, input as unknown as Record<string, unknown>);
  }

  @Patch("accounts/:id")
  async update(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: UpdatePaperflyCentralAccountDto,
  ) {
    const actor = await this.actor(authorization);
    return this.accounts.update(actor, id, input);
  }

  @Post("accounts/:id/test")
  async test(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    const actor = await this.actor(authorization);
    return this.accounts.test(actor, id);
  }

  @Get("webhooks")
  async webhooks(@Headers("authorization") authorization?: string) {
    await this.actor(authorization);
    return this.accounts.webhooks();
  }

  @Get("cod")
  async cod(@Headers("authorization") authorization?: string) {
    await this.actor(authorization);
    return this.accounts.cod();
  }

  @Post("cod/remittances")
  async recordRemittance(
    @Headers("authorization") authorization: string | undefined,
    @Body() input: { accountType: string; paymentReference: string; amountPaisa: string | number; paidAt: string; note?: string },
  ) {
    const actor = await this.actor(authorization);
    return this.accounts.recordRemittance(actor, input);
  }

  @Get("health")
  async health(@Headers("authorization") authorization: string | undefined, @Query("accountId") accountId?: string) {
    await this.actor(authorization);
    return this.accounts.health(accountId);
  }
}
