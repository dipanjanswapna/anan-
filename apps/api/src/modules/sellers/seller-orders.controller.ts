import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from "@nestjs/common";
import { ReviewSellerReturnDto } from "./dto/return-review.dto";
import { ShipmentStatusDto, UpsertShipmentDto } from "./dto/shipment.dto";
import { SellerOrdersService } from "./seller-orders.service";

@Controller("sellers/me")
export class SellerOrdersController {
  constructor(private readonly orders: SellerOrdersService) {}

  @Get("returns")
  listReturnRequests(@Headers("authorization") authorization?: string) { return this.orders.listReturnRequests(authorization); }

  @Patch("returns/:id")
  reviewReturnRequest(@Headers("authorization") authorization: string | undefined, @Param("id") id: string, @Body() input: ReviewSellerReturnDto) { return this.orders.reviewReturnRequest(authorization, id, input); }

  @Get("dashboard")
  dashboard(@Headers("authorization") authorization?: string) {
    return this.orders.dashboard(authorization);
  }

  @Get("orders")
  listOrders(
    @Headers("authorization") authorization?: string,
    @Query("status") status?: string,
    @Query("search") search?: string,
    @Query("page") page?: string,
  ) {
    return this.orders.listOrders(authorization, { status, search, page });
  }

  @Post("orders/:id/cancel")
  cancel(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: { reason?: string; items?: { orderItemId: string; quantity: number }[] },
  ) {
    return this.orders.cancelOrder(authorization, id, input?.reason, input?.items);
  }

  @Get("orders/:id/invoice")
  invoice(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.orders.invoice(authorization, id);
  }

  @Post("orders/:id/shipment")
  upsertShipment(@Headers("authorization") authorization: string | undefined, @Param("id") id: string, @Body() input: UpsertShipmentDto) {
    return this.orders.upsertShipment(authorization, id, input);
  }

  @Patch("orders/:id/shipment/status")
  updateShipmentStatus(@Headers("authorization") authorization: string | undefined, @Param("id") id: string, @Body() input: ShipmentStatusDto) {
    return this.orders.updateShipmentStatus(authorization, id, input);
  }

  @Post("orders/:id/accept")
  accept(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.orders.changeOrderStatus(authorization, id, "accept");
  }

  @Post("orders/:id/reject")
  reject(@Headers("authorization") authorization: string | undefined, @Param("id") id: string, @Body() input: { reason?: string }) {
    return this.orders.changeOrderStatus(authorization, id, "reject", input?.reason);
  }

  @Post("orders/:id/ready")
  ready(@Headers("authorization") authorization: string | undefined, @Param("id") id: string, @Body() input: { weightGrams?: number; lengthCm?: number; widthCm?: number; heightCm?: number; note?: string }) {
    return this.orders.markReadyForPickup(authorization, id, input ?? {});
  }
}
