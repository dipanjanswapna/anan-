import { Body, Controller, Get, Headers, Param, Post, Query } from "@nestjs/common";
import { CreateDigitalOrderDto, DigitalProductQueryDto } from "./dto/digital.dto";
import { DigitalCatalogService } from "./digital-catalog.service";

@Controller("digital")
export class DigitalController {
  constructor(private readonly catalog: DigitalCatalogService) {}

  @Get("products")
  list(@Query() query: DigitalProductQueryDto) {
    return this.catalog.list(query);
  }

  @Get("types")
  types() {
    return this.catalog.types();
  }

  @Get("products/:slug")
  detail(@Param("slug") slug: string) {
    return this.catalog.detail(slug);
  }

  @Get("subscriptions")
  mySubscriptions(@Headers("authorization") authorization?: string) {
    return this.catalog.mySubscriptions(authorization);
  }

  @Get("orders")
  myOrders(@Headers("authorization") authorization?: string) {
    return this.catalog.myOrders(authorization);
  }

  @Get("orders/:id")
  myOrder(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.catalog.myOrder(authorization, id);
  }

  @Post("orders")
  createOrder(@Headers("authorization") authorization: string | undefined, @Body() input: CreateDigitalOrderDto) {
    return this.catalog.createOrder(authorization, input);
  }
}
