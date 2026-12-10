import { Body, Controller, Get, Headers, HttpCode, HttpStatus, Param, Post, Query } from "@nestjs/common";
import { AdminNotificationsService } from "./admin-notifications.service";
import { AdminOrdersService } from "./admin-orders.service";
import { CodDecisionDto } from "./dto/cod-decision.dto";

@Controller("admin/orders")
export class AdminOrdersController {
  constructor(
    private readonly notifications: AdminNotificationsService,
    private readonly orders: AdminOrdersService,
  ) {}

  @Get()
  monitor(@Headers("authorization") authorization?: string, @Query("status") status?: string) {
    return this.notifications.monitorOrders(authorization, status);
  }

  @Post(":id/confirm-cod")
  @HttpCode(HttpStatus.OK)
  decideCod(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: CodDecisionDto,
  ) {
    return this.orders.decideCod(authorization, id, input);
  }

  @Get(":id/invoice")
  invoice(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.orders.invoice(authorization, id);
  }
}
