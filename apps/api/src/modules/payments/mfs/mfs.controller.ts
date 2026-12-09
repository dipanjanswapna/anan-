import { Body, Controller, Get, Headers, HttpCode, Param, Patch, Post } from "@nestjs/common";
import { MfsDecisionDto, MfsSettingDto, SubmitMfsPaymentDto } from "./dto/mfs.dto";
import { MfsPaymentsService } from "./mfs.service";

/**
 * Buyer-facing mobile money routes.
 *
 * `methods` is public so checkout can show which platforms the Admin has
 * switched on. `submit` needs a customer session. `webhook` is called by the
 * Android SMS forwarder, so it carries a shared secret instead of a session.
 */
@Controller("payments/mfs")
export class MfsPaymentsController {
  constructor(private readonly mfs: MfsPaymentsService) {}

  @Get("methods")
  methods() {
    return this.mfs.publicMethods();
  }

  @Post("submit")
  submit(@Headers("authorization") authorization: string | undefined, @Body() input: SubmitMfsPaymentDto) {
    return this.mfs.submitPayment(authorization, input);
  }

  @Get("orders/:orderId")
  order(@Headers("authorization") authorization: string | undefined, @Param("orderId") orderId: string) {
    return this.mfs.paymentForOrder(authorization, orderId);
  }

  @Post("webhook")
  @HttpCode(200)
  webhook(@Headers("authorization") authorization: string | undefined, @Body() body: Record<string, unknown>) {
    return this.mfs.handleWebhook(authorization, body);
  }
}

/** Admin switchboard for personal-number payments. */
@Controller("admin/mfs")
export class MfsAdminController {
  constructor(private readonly mfs: MfsPaymentsService) {}

  @Get("overview")
  overview(@Headers("authorization") authorization?: string) {
    return this.mfs.adminOverview(authorization);
  }

  @Patch("settings/:platform")
  updateSetting(
    @Headers("authorization") authorization: string | undefined,
    @Param("platform") platform: string,
    @Body() input: MfsSettingDto,
  ) {
    return this.mfs.updateSetting(authorization, platform, input);
  }

  @Post("payments/:id/approve")
  @HttpCode(200)
  approve(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.mfs.decide(authorization, id, "approve");
  }

  @Post("payments/:id/reject")
  @HttpCode(200)
  reject(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: MfsDecisionDto,
  ) {
    return this.mfs.decide(authorization, id, "reject", input.note);
  }
}
