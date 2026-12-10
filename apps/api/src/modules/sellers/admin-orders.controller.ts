import { Controller, Get, Headers, Param, Query } from "@nestjs/common";
import { AdminNotificationsService } from "./admin-notifications.service";
import { AdminOrdersService } from "./admin-orders.service";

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

  @Get(":id/invoice")
  invoice(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.orders.invoice(authorization, id);
  }
}
