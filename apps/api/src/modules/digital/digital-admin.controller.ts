import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from "@nestjs/common";
import {
  AddDigitalCodesDto,
  CreateDigitalProductDto,
  CreateDigitalTypeDto,
  DeliverDigitalItemDto,
  DigitalOrderQueryDto,
  DigitalProductQueryDto,
  DigitalRefundDto,
  MarkDigitalPaidDto,
  UpdateDigitalProductDto,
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

  @Post("orders/:id/retry")
  retry(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.admin.retry(authorization, id);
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
