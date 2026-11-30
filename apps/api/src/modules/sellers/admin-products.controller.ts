import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from "@nestjs/common";
import { AdminCreateProductDto, AdminProductQueryDto, ReviewProductDto } from "./dto/product.dto";
import { AdminProductsService } from "./admin-products.service";

@Controller("admin/products")
export class AdminProductsController {
  constructor(private readonly products: AdminProductsService) {}

  @Get()
  list(@Headers("authorization") authorization?: string, @Query() query?: AdminProductQueryDto) {
    return this.products.list(authorization, query ?? new AdminProductQueryDto());
  }

  /** Approved sellers the Admin can create a listing for. */
  @Get("sellers")
  sellers(@Headers("authorization") authorization?: string) {
    return this.products.sellers(authorization);
  }

  @Post()
  create(@Headers("authorization") authorization: string | undefined, @Body() input: AdminCreateProductDto) {
    return this.products.create(authorization, input);
  }

  @Patch(":productId/review")
  review(
    @Headers("authorization") authorization: string | undefined,
    @Param("productId") productId: string,
    @Body() input: ReviewProductDto,
  ) {
    return this.products.review(authorization, productId, input);
  }
}
