import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Redirect,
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

/**
 * bKash merchant (tokenized) payment routes.
 *
 * `initiate` is a customer route (bearer session). `callback` is the public
 * redirect target bKash sends the buyer back to with a paymentID; the return
 * itself proves nothing - the service executes and verifies the payment.
 */
@Controller("payments/bkash")
export class BkashPaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  /** Whether the merchant gateway is configured. Contains no credentials. */
  @Get("availability")
  availability() {
    return this.payments.bkashAvailability();
  }

  @Post("initiate")
  initiate(@Headers("authorization") authorization: string | undefined, @Body() input: InitiatePaymentDto) {
    return this.payments.initiateBkash(authorization, input.orderId);
  }

  /**
   * The buyer returns here with a paymentID. The browser can never be trusted
   * with a payment claim, so this route only executes/verifies the payment on
   * the server and then bounces the browser to the web result page. The
   * library takes no callback URL, so bKash must be pointed at this API
   * route from the merchant configuration; its redirect is the only input.
   */
  @Get("callback")
  @Redirect()
  async callback(@Query("paymentID") paymentId: string, @Query("status") status?: string) {
    const outcome = await this.payments.handleBkashCallback(paymentId, status);
    const slug = outcome.status === "PAID" ? "success" : outcome.status === "CANCELLED" ? "cancel" : "fail";
    // Origin comes from the same trusted env the SSLCommerz flow uses; the
    // buyer controls only the order id path segment, never the host.
    const web = (process.env.ANAN_PUBLIC_WEB_URL ?? "http://localhost:3000").replace(/\/$/, "");
    const orderRef = outcome.orderId ? `?order=${encodeURIComponent(outcome.orderId)}` : "";
    return { url: `${web}/checkout/${slug}${orderRef}`, statusCode: 302 };
  }

  @Get("orders/:orderId")
  status(@Headers("authorization") authorization: string | undefined, @Param("orderId") orderId: string) {
    return this.payments.statusForOrder(authorization, orderId);
  }

  /** Customer refund step for own order. */
  @Get("orders/:orderId/refund-status")
  refundStatus(@Headers("authorization") authorization: string | undefined, @Param("orderId") orderId: string) {
    return this.payments.customerRefundStatus(authorization, orderId);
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

  /** Gateway refund rows stuck in review (timeouts, verify failures). */
  @Get("gateway-refunds/review")
  gatewayRefundReview(@Headers("authorization") authorization: string | undefined) {
    return this.payments.listGatewayRefundReview(authorization);
  }

  /** Ask provider about one stuck gateway refund. Sends no money. */
  @Post("gateway-refunds/review/:refundId/verify")
  verifyGatewayRefund(@Headers("authorization") authorization: string | undefined, @Param("refundId") refundId: string) {
    return this.payments.verifyGatewayRefund(authorization, refundId);
  }

  /** Mark completed only after provider proof. */
  @Post("gateway-refunds/review/:refundId/complete")
  completeGatewayRefund(@Headers("authorization") authorization: string | undefined, @Param("refundId") refundId: string, @Body() input: { note?: string }) {
    return this.payments.completeGatewayRefund(authorization, refundId, input ?? {});
  }

  /** Ask the provider about one gateway refund by its reference. */
  @Get("refund/:refundRefId")
  refundStatus(
    @Headers("authorization") authorization: string | undefined,
    @Param("refundRefId") refundRefId: string,
  ) {
    return this.payments.refundStatus(authorization, refundRefId);
  }

  /** Ask bKash about one refund by wallet trx ID and payment ID. */
  @Get("bkash-refund/:trxId/:paymentId")
  bkashRefundStatus(
    @Headers("authorization") authorization: string | undefined,
    @Param("trxId") trxId: string,
    @Param("paymentId") paymentId: string,
  ) {
    return this.payments.bkashRefundStatus(authorization, trxId, paymentId);
  }

  /** Ask bKash for one wallet transaction by its transaction ID. */
  @Get("bkash-transaction/:trxId")
  bkashTransaction(
    @Headers("authorization") authorization: string | undefined,
    @Param("trxId") trxId: string,
  ) {
    return this.payments.bkashSearchTransaction(authorization, trxId);
  }
}
