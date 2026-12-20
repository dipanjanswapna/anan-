import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from "@nestjs/common";
import { AdminCreateProductDto, AdminProductQueryDto, ReviewProductDto, UpdateProductDto } from "./dto/product.dto";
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

  /** Possible duplicate names for the seller chosen in the Admin creator. */
  @Get("duplicates")
  duplicates(
    @Headers("authorization") authorization?: string,
    @Query("sellerId") sellerId?: string,
    @Query("name") name?: string,
  ) {
    return this.products.duplicates(authorization, sellerId, name);
  }

  /** Any listing for the Admin editor (full product shape + images). */
  @Get(":productId")
  get(@Headers("authorization") authorization: string | undefined, @Param("productId") productId: string) {
    return this.products.get(authorization, productId);
  }

  /** Admin edit of any listing; the status is changed only through `review`. */
  @Patch(":productId")
  update(
    @Headers("authorization") authorization: string | undefined,
    @Param("productId") productId: string,
    @Body() input: UpdateProductDto,
  ) {
    return this.products.update(authorization, productId, input);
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

  @Get(":productId/versions")
  versions(@Headers("authorization") authorization: string | undefined, @Param("productId") productId: string) {
    return this.products.versions(authorization, productId);
  }

  @Post(":productId/versions/:version/restore")
  restoreVersion(
    @Headers("authorization") authorization: string | undefined,
    @Param("productId") productId: string,
    @Param("version") version: string,
  ) {
    return this.products.restoreVersion(authorization, productId, Number(version));
  }
}
