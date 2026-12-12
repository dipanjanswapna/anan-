import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  UnsupportedMediaTypeException,
} from "@nestjs/common";
import { InitiatePaymentDto } from "./dto/initiate-payment.dto";
import { PaymentsService } from "./payments.service";

/**
 * Hosted-checkout payment routes.
 *
 * `initiate` is a customer route (bearer session). `ipn` is a public provider
 * callback and deliberately has no session: SSLCommerz calls it server-to-server
 * from its own network, and the payload is only ever treated as a hint until the
 * order-validation API confirms it.
 */
@Controller("payments/sslcommerz")
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  /** Whether the gateway is configured. Contains no credentials. */
  @Get("availability")
  availability() {
    return this.payments.availability();
  }

  @Post("initiate")
  initiate(@Headers("authorization") authorization: string | undefined, @Body() input: InitiatePaymentDto) {
    return this.payments.initiate(authorization, input.orderId);
  }

  /** Collect only the advance of one pre-order reservation. */
  @Post("preorder/:reservationId/initiate")
  preOrderAdvance(
    @Headers("authorization") authorization: string | undefined,
    @Param("reservationId") reservationId: string,
  ) {
    return this.payments.initiatePreOrderAdvance(authorization, reservationId);
  }

  @Post("ipn")
  @HttpCode(200)
  ipn(@Body() body: Record<string, unknown>, @Headers("content-type") contentType?: string) {
    const type = (contentType ?? "").toLowerCase();
    // SSLCommerz posts form-encoded data; JSON is accepted so the flow can be
    // exercised by the test suite. Anything else is refused before parsing.
    if (type && !type.includes("application/x-www-form-urlencoded") && !type.includes("application/json")) {
      throw new UnsupportedMediaTypeException("Unsupported payment notification content type.");
    }
    return this.payments.handleIpn(body);
  }

  @Get("orders/:orderId")
  status(@Headers("authorization") authorization: string | undefined, @Param("orderId") orderId: string) {
    return this.payments.statusForOrder(authorization, orderId);
  }
}

/** Admin review queue for payments the provider flagged (REVIEW_REQUIRED). */
@Controller("admin/payments")
export class AdminPaymentsReviewController {
  constructor(private readonly payments: PaymentsService) {}

  @Get("review")
  listReview(@Headers("authorization") authorization?: string) {
    return this.payments.listReviewQueue(authorization);
  }

  @Patch("review/:attemptId")
  resolveReview(
    @Headers("authorization") authorization: string | undefined,
    @Param("attemptId") attemptId: string,
    @Body() input: { action: "APPROVE_PAID" | "REJECT_RELEASE"; note?: string },
  ) {
    return this.payments.resolveReview(authorization, attemptId, input);
  }

  /** Ask the provider about one attempt (report only; never marks paid). */
  @Post("review/:attemptId/reconcile")
  reconcile(
    @Headers("authorization") authorization: string | undefined,
    @Param("attemptId") attemptId: string,
  ) {
    return this.payments.reconcileAttempt(authorization, attemptId);
  }

  /** Ask the provider about one gateway refund by its reference. */
  @Get("refund/:refundRefId")
  refundStatus(
    @Headers("authorization") authorization: string | undefined,
    @Param("refundRefId") refundRefId: string,
  ) {
    return this.payments.refundStatus(authorization, refundRefId);
  }
}
