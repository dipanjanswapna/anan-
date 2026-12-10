import { Body, Controller, Get, Headers, HttpCode, Param, Patch, Post, Query } from "@nestjs/common";
import { UpdateSellerIdentifiersDto as SellerIdsDto } from "./dto/seller-identifiers.dto";
import { BookDeliveryDto, CancelDeliveryDto, UpdateCourierSettingDto } from "./dto/delivery.dto";
import { DeliveryService } from "./delivery.service";

/**
 * Courier delivery routes.
 *
 * `admin/delivery` is the Admin switchboard (one toggle per courier).
 * `delivery/public` only says which couriers are on. `sellers/me/delivery`
 * books, cancels and refreshes parcels for the signed-in seller. The
 * per-courier webhook routes are called by the couriers themselves, so they
 * carry a shared secret instead of a session.
 */
@Controller("admin/delivery")
export class AdminDeliveryController {
  constructor(private readonly delivery: DeliveryService) {}

  @Get("overview")
  overview(@Headers("authorization") authorization?: string) {
    return this.delivery.adminOverview(authorization);
  }

  @Patch("settings/:provider")
  updateSetting(
    @Headers("authorization") authorization: string | undefined,
    @Param("provider") provider: string,
    @Body() input: UpdateCourierSettingDto,
  ) {
    return this.delivery.updateSetting(authorization, provider, input);
  }
}

@Controller("delivery")
export class DeliveryController {
  constructor(private readonly delivery: DeliveryService) {}

  @Get("public")
  publicCouriers() {
    return this.delivery.publicCouriers();
  }

  @Get("postcode")
  postcodeCheck(@Query("postcode") postcode: string, @Query("division") division?: string, @Query("subtotalPaisa") subtotalPaisa?: string) {
    return this.delivery.postcodeCheck(postcode ?? "", division, subtotalPaisa);
  }

  @Post("webhooks/:provider")
  @HttpCode(200)
  webhook(@Param("provider") provider: string, @Body() body: unknown, @Headers() headers: Record<string, string>) {
    return this.delivery.handleWebhook(provider, body, headers);
  }
}

@Controller("sellers/me/delivery")
export class SellerDeliveryController {
  constructor(private readonly delivery: DeliveryService) {}

  @Get("couriers")
  couriers() {
    return this.delivery.publicCouriers();
  }

  @Get("identifiers")
  identifiers(@Headers("authorization") authorization?: string) {
    return this.delivery.sellerIdentifiers(authorization);
  }

  @Patch("identifiers")
  updateIdentifiers(@Headers("authorization") authorization: string | undefined, @Body() input: SellerIdsDto) {
    return this.delivery.updateSellerIdentifiers(authorization, input);
  }

  @Post("orders/:id/book")
  book(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: BookDeliveryDto,
  ) {
    return this.delivery.bookDelivery(authorization, id, input.provider, input.note);
  }

  @Post("orders/:id/cancel-booking")
  cancelBooking(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: CancelDeliveryDto,
  ) {
    return this.delivery.cancelBooking(authorization, id, input.reason);
  }

  @Post("orders/:id/refresh-status")
  refreshStatus(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.delivery.refreshStatus(authorization, id);
  }
}

@Controller("customers/me/orders")
export class BuyerDeliveryController {
  constructor(private readonly delivery: DeliveryService) {}

  @Get(":orderId/delivery")
  tracking(@Headers("authorization") authorization: string | undefined, @Param("orderId") orderId: string) {
    return this.delivery.buyerTracking(authorization, orderId);
  }
}
