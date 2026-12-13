import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from "@nestjs/common";
import {
  AddDigitalCodesDto,
  CancelDigitalSubscriptionDto,
  CreateDigitalProductDto,
  CreateDigitalSupplierDto,
  CreateDigitalTypeDto,
  DeliverDigitalItemDto,
  DigitalOrderQueryDto,
  DigitalProductQueryDto,
  DigitalRefundDto,
  DigitalSubscriptionQueryDto,
  MarkDigitalPaidDto,
  RenewDigitalSubscriptionDto,
  UpdateDigitalProductDto,
  UpdateDigitalSupplierDto,
  UpdateDigitalTypeDto,
} from "./dto/digital.dto";
import { DigitalAdminService } from "./digital-admin.service";

@Controller("admin/digital")
export class DigitalAdminController {
  constructor(private readonly admin: DigitalAdminService) {}

  @Get("summary")
  summary(@Headers("authorization") authorization?: string) {
    return this.admin.summary(authorization);
  }

  @Get("types")
  types(@Headers("authorization") authorization?: string) {
    return this.admin.types(authorization);
  }

  @Post("types")
  createType(@Headers("authorization") authorization: string | undefined, @Body() input: CreateDigitalTypeDto) {
    return this.admin.createType(authorization, input);
  }

  @Patch("types/:id")
  updateType(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: UpdateDigitalTypeDto,
  ) {
    return this.admin.updateType(authorization, id, input);
  }

  @Get("products")
  products(@Headers("authorization") authorization: string | undefined, @Query() query: DigitalProductQueryDto) {
    return this.admin.products(authorization, query);
  }

  @Post("products")
  createProduct(@Headers("authorization") authorization: string | undefined, @Body() input: CreateDigitalProductDto) {
    return this.admin.createProduct(authorization, input);
  }

  @Patch("products/:id")
  updateProduct(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: UpdateDigitalProductDto,
  ) {
    return this.admin.updateProduct(authorization, id, input);
  }

  @Get("products/:id/codes")
  codes(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.admin.codes(authorization, id);
  }

  @Post("products/:id/codes")
  addCodes(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: AddDigitalCodesDto,
  ) {
    return this.admin.addCodes(authorization, id, input);
  }

  @Get("suppliers")
  suppliers(@Headers("authorization") authorization?: string) {
    return this.admin.suppliers(authorization);
  }

  @Post("suppliers")
  createSupplier(@Headers("authorization") authorization: string | undefined, @Body() input: CreateDigitalSupplierDto) {
    return this.admin.createSupplier(authorization, input);
  }

  @Patch("suppliers/:id")
  updateSupplier(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: UpdateDigitalSupplierDto,
  ) {
    return this.admin.updateSupplier(authorization, id, input);
  }

  @Get("subscriptions")
  subscriptions(@Headers("authorization") authorization: string | undefined, @Query() query: DigitalSubscriptionQueryDto) {
    return this.admin.subscriptions(authorization, query);
  }

  @Post("subscriptions/:id/renew")
  renewSubscription(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: RenewDigitalSubscriptionDto,
  ) {
    return this.admin.renewSubscription(authorization, id, input);
  }

  @Post("subscriptions/:id/cancel")
  cancelSubscription(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: CancelDigitalSubscriptionDto,
  ) {
    return this.admin.cancelSubscription(authorization, id, input);
  }

  @Get("ledger")
  ledger(@Headers("authorization") authorization?: string) {
    return this.admin.ledger(authorization);
  }

  @Get("orders")
  orders(@Headers("authorization") authorization: string | undefined, @Query() query: DigitalOrderQueryDto) {
    return this.admin.orders(authorization, query);
  }

  @Get("orders/:id")
  order(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.admin.order(authorization, id);
  }

  @Post("orders/:id/mark-paid")
  markPaid(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: MarkDigitalPaidDto,
  ) {
    return this.admin.markPaid(authorization, id, input.reference);
  }

  @Post("orders/:id/items/:itemId/release-claim")
  releaseClaim(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Param("itemId") itemId: string,
  ) {
    return this.admin.releaseClaim(authorization, id, itemId);
  }

  @Post("orders/:id/retry")
  retry(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: { confirmSupplierChecked?: boolean } = {},
  ) {
    return this.admin.retry(authorization, id, { confirmSupplierChecked: input?.confirmSupplierChecked === true });
  }

  @Post("orders/:id/items/:itemId/deliver")
  deliver(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Param("itemId") itemId: string,
    @Body() input: DeliverDigitalItemDto,
  ) {
    return this.admin.deliver(authorization, id, itemId, input.note);
  }

  @Post("orders/:id/refund")
  refund(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: DigitalRefundDto,
  ) {
    return this.admin.refund(authorization, id, input.note);
  }
}
