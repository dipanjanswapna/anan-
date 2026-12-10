import { Body, Controller, Get, Headers, Param, Patch, Post, Put } from "@nestjs/common";
import {
  CancelReservationDto,
  ConfirmStockDto,
  CreateReservationDto,
  PreOrderSettingsDto,
  RecordAdvanceDto,
} from "./dto/preorder.dto";
import { PreOrderService } from "./preorder.service";

@Controller("sellers/me/preorders")
export class SellerPreOrderController {
  constructor(private readonly preOrders: PreOrderService) {}

  @Get()
  list(@Headers("authorization") authorization?: string) {
    return this.preOrders.sellerCampaigns(authorization);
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
    return this.preOrders.createReservation(authorization, input.productId, input.quantity, input.note);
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
}
