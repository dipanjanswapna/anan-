import { Body, Controller, Get, Headers, Param, Patch, Post, Put } from "@nestjs/common";
import {
  CancelReservationDto,
  ConfirmStockDto,
  CreateReservationDto,
  DateChangeRequestDto,
  PreOrderSettingsDto,
  RecordAdvanceDto,
  ReviewChangeRequestDto,
  ReviewRefundDto,
} from "./dto/preorder.dto";
import { PreOrderService } from "./preorder.service";

@Controller("sellers/me/preorders")
export class SellerPreOrderController {
  constructor(private readonly preOrders: PreOrderService) {}

  @Get()
  list(@Headers("authorization") authorization?: string) {
    return this.preOrders.sellerCampaigns(authorization);
  }

  @Get("summary")
  summary(@Headers("authorization") authorization?: string) {
    return this.preOrders.sellerSummary(authorization);
  }

  @Get("change-requests")
  changeRequests(@Headers("authorization") authorization?: string) {
    return this.preOrders.sellerChangeRequests(authorization);
  }

  @Get("products/:productId")
  forProduct(@Headers("authorization") authorization: string | undefined, @Param("productId") productId: string) {
    return this.preOrders.sellerCampaignForProduct(authorization, productId);
  }

  @Put("products/:productId")
  save(
    @Headers("authorization") authorization: string | undefined,
    @Param("productId") productId: string,
    @Body() input: PreOrderSettingsDto,
  ) {
    return this.preOrders.saveSettings(authorization, productId, input);
  }

  @Post(":campaignId/close")
  close(@Headers("authorization") authorization: string | undefined, @Param("campaignId") campaignId: string) {
    return this.preOrders.closeCampaign(authorization, campaignId);
  }

  @Post(":campaignId/confirm-stock")
  confirmStock(
    @Headers("authorization") authorization: string | undefined,
    @Param("campaignId") campaignId: string,
    @Body() input: ConfirmStockDto,
  ) {
    return this.preOrders.confirmStockArrival(authorization, campaignId, input.quantity);
  }

  @Post(":campaignId/allocate")
  allocate(@Headers("authorization") authorization: string | undefined, @Param("campaignId") campaignId: string) {
    return this.preOrders.allocate(authorization, campaignId);
  }

  @Post(":campaignId/start-fulfillment")
  startFulfillment(@Headers("authorization") authorization: string | undefined, @Param("campaignId") campaignId: string) {
    return this.preOrders.startFulfillment(authorization, campaignId);
  }

  @Post("reservations/:reservationId/payment")
  recordAdvance(
    @Headers("authorization") authorization: string | undefined,
    @Param("reservationId") reservationId: string,
    @Body() input: RecordAdvanceDto,
  ) {
    return this.preOrders.recordAdvance(authorization, reservationId, input);
  }

  @Post("reservations/:reservationId/cancel")
  cancel(
    @Headers("authorization") authorization: string | undefined,
    @Param("reservationId") reservationId: string,
    @Body() input: CancelReservationDto,
  ) {
    return this.preOrders.cancelReservation(authorization, reservationId, input.reason, "SELLER");
  }

  @Post("reservations/:reservationId/fulfil")
  fulfil(@Headers("authorization") authorization: string | undefined, @Param("reservationId") reservationId: string) {
    return this.preOrders.fulfillReservation(authorization, reservationId);
  }

  @Post(":campaignId/complete")
  complete(@Headers("authorization") authorization: string | undefined, @Param("campaignId") campaignId: string) {
    return this.preOrders.completeCampaign(authorization, campaignId);
  }

  @Post(":campaignId/date-change")
  requestDateChange(
    @Headers("authorization") authorization: string | undefined,
    @Param("campaignId") campaignId: string,
    @Body() input: DateChangeRequestDto,
  ) {
    return this.preOrders.requestDateChange(authorization, campaignId, input);
  }
}

@Controller("customers/me/preorders")
export class CustomerPreOrderController {
  constructor(private readonly preOrders: PreOrderService) {}

  @Get()
  list(@Headers("authorization") authorization?: string) {
    return this.preOrders.customerReservations(authorization);
  }

  @Post()
  create(@Headers("authorization") authorization: string | undefined, @Body() input: CreateReservationDto) {
    return this.preOrders.createReservation(authorization, input.productId, input.quantity, input.note, input.addressId);
  }

  @Post(":reservationId/cancel")
  cancel(
    @Headers("authorization") authorization: string | undefined,
    @Param("reservationId") reservationId: string,
    @Body() input: CancelReservationDto,
  ) {
    return this.preOrders.cancelMyReservation(authorization, reservationId, input.reason);
  }
}

@Controller("admin/preorders")
export class AdminPreOrderController {
  constructor(private readonly preOrders: PreOrderService) {}

  @Get()
  list(@Headers("authorization") authorization?: string) {
    return this.preOrders.adminCampaigns(authorization);
  }

  @Patch(":campaignId/review")
  review(
    @Headers("authorization") authorization: string | undefined,
    @Param("campaignId") campaignId: string,
    @Body() input: { action: "APPROVE" | "SUSPEND" | "REJECT" },
  ) {
    return this.preOrders.adminReview(authorization, campaignId, input.action);
  }

  @Post("reservations/:reservationId/cancel")
  cancelReservation(
    @Headers("authorization") authorization: string | undefined,
    @Param("reservationId") reservationId: string,
    @Body() input: CancelReservationDto,
  ) {
    return this.preOrders.cancelReservation(authorization, reservationId, input.reason, "ADMIN");
  }

  @Get("change-requests")
  changeRequests(@Headers("authorization") authorization?: string) {
    return this.preOrders.adminChangeRequests(authorization);
  }

  @Patch("change-requests/:requestId")
  reviewChangeRequest(
    @Headers("authorization") authorization: string | undefined,
    @Param("requestId") requestId: string,
    @Body() input: ReviewChangeRequestDto,
  ) {
    return this.preOrders.reviewChangeRequest(authorization, requestId, input);
  }

  @Get("refunds")
  refunds(@Headers("authorization") authorization?: string) {
    return this.preOrders.adminRefunds(authorization);
  }

  @Post("refunds/:refundId/gateway-refund")
  gatewayRefund(@Headers("authorization") authorization: string | undefined, @Param("refundId") refundId: string) {
    return this.preOrders.refundThroughGateway(authorization, refundId);
  }

  @Patch("refunds/:refundId")
  reviewRefund(
    @Headers("authorization") authorization: string | undefined,
    @Param("refundId") refundId: string,
    @Body() input: ReviewRefundDto,
  ) {
    return this.preOrders.reviewRefund(authorization, refundId, input);
  }
}
