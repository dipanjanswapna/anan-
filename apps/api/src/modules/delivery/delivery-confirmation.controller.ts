import { Body, Controller, Get, Headers, Param, Post } from "@nestjs/common";
import { DeliveryConfirmationService } from "./delivery-confirmation.service";
@Controller("delivery-confirmation")
export class DeliveryConfirmationController {
  constructor(private readonly confirmation: DeliveryConfirmationService) {}
  @Get(":sellerOrderId") status(@Headers("authorization") a: string | undefined, @Param("sellerOrderId") id: string) { return this.confirmation.statusFor(a, id); }
  @Post(":sellerOrderId/customer-confirm") customerConfirm(@Headers("authorization") a: string | undefined, @Param("sellerOrderId") id: string) { return this.confirmation.customerConfirm(a, id); }
  @Post(":sellerOrderId/dispute") dispute(@Headers("authorization") a: string | undefined, @Param("sellerOrderId") id: string, @Body() input: { reason: string }) { return this.confirmation.customerDispute(a, id, input); }
  @Post(":sellerOrderId/resend-pin") resend(@Headers("authorization") a: string | undefined, @Param("sellerOrderId") id: string) { return this.confirmation.resendPin(a, id); }
  @Post(":sellerOrderId/verify-pin") verify(@Headers("authorization") a: string | undefined, @Param("sellerOrderId") id: string, @Body() input: { pin: string; photoUrl?: string; codCollectedPaisa?: string }) { return this.confirmation.verifyPin(a, id, input); }
}
@Controller("admin/delivery-confirmation")
export class AdminDeliveryConfirmationController {
  constructor(private readonly confirmation: DeliveryConfirmationService) {}
  @Get("queue") queue(@Headers("authorization") a?: string) { return this.confirmation.adminQueue(a); }
  @Post(":sellerOrderId/manual-confirm") manual(@Headers("authorization") a: string | undefined, @Param("sellerOrderId") id: string, @Body() input: { reason: string }) { return this.confirmation.adminManualConfirm(a, id, input); }
  @Post(":sellerOrderId/issue-pin") issue(@Headers("authorization") a: string | undefined, @Param("sellerOrderId") id: string) { void a; return this.confirmation.issuePin(id); }
}
