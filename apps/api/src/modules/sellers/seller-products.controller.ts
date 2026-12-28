import { Body, Controller, Delete, Get, Headers, Param, Patch, Post, Query } from "@nestjs/common";
import { BulkImportProductsDto, CreateProductDto, SellerProductQueryDto, UpdateProductDto } from "./dto/product.dto";
import { SellerProductsService } from "./seller-products.service";

@Controller("sellers/me/products")
export class SellerProductsController {
  constructor(private readonly products: SellerProductsService) {}

  @Get()
  list(@Headers("authorization") authorization?: string, @Query() query?: SellerProductQueryDto) {
    return this.products.list(authorization, query ?? new SellerProductQueryDto());
  }

  @Post()
  create(@Headers("authorization") authorization: string | undefined, @Body() input: CreateProductDto) {
    return this.products.create(authorization, input);
  }

  /** Case-insensitive name check so a seller can avoid a duplicate listing. */
  @Get("duplicates")
  duplicates(
    @Headers("authorization") authorization: string | undefined,
    @Query("name") name?: string,
    @Query("excludeId") excludeId?: string,
  ) {
    return this.products.findDuplicates(authorization, { name, excludeId });
  }

  /** Bulk CSV export of the session seller's own products (bounded). */
  @Get("export")
  exportCsv(@Headers("authorization") authorization?: string) {
    return this.products.exportCsv(authorization);
  }

  /** Bulk CSV import: valid rows become private DRAFTs, never published. */
  @Post("import")
  importCsv(@Headers("authorization") authorization: string | undefined, @Body() input: BulkImportProductsDto) {
    return this.products.importCsv(authorization, input?.csv ?? "");
  }

  @Get(":productId")
  get(@Headers("authorization") authorization: string | undefined, @Param("productId") productId: string) {
    return this.products.get(authorization, productId);
  }

  @Get(":productId/changelog")
  changeLog(@Headers("authorization") authorization: string | undefined, @Param("productId") productId: string) {
    return this.products.changeLog(authorization, productId);
  }

  @Get(":productId/review-items")
  reviewItems(@Headers("authorization") authorization: string | undefined, @Param("productId") productId: string) {
    return this.products.reviewItems(authorization, productId);
  }

  @Post(":productId/suspension-response")
  suspensionResponse(
    @Headers("authorization") authorization: string | undefined,
    @Param("productId") productId: string,
    @Body() input: { message?: string },
  ) {
    return this.products.suspensionResponse(authorization, productId, (input?.message ?? "").trim());
  }

  @Patch(":productId")
  update(
    @Headers("authorization") authorization: string | undefined,
    @Param("productId") productId: string,
    @Body() input: UpdateProductDto,
  ) {
    return this.products.update(authorization, productId, input);
  }

  @Post(":productId/submit")
  submit(@Headers("authorization") authorization: string | undefined, @Param("productId") productId: string) {
    return this.products.submit(authorization, productId);
  }

  @Post(":productId/archive")
  archive(@Headers("authorization") authorization: string | undefined, @Param("productId") productId: string) {
    return this.products.archive(authorization, productId);
  }

  @Post(":productId/restore")
  restore(@Headers("authorization") authorization: string | undefined, @Param("productId") productId: string) {
    return this.products.restore(authorization, productId);
  }

  @Delete(":productId")
  remove(@Headers("authorization") authorization: string | undefined, @Param("productId") productId: string) {
    return this.products.remove(authorization, productId);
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
