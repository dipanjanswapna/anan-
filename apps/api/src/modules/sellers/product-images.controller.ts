import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from "@nestjs/common";
import { CompleteProductImageDto, PrepareProductImageDto, ReviewProductImageDto } from "./dto/product-image.dto";
import { ProductImagesService } from "./product-images.service";

@Controller()
export class ProductImagesController {
  constructor(private readonly images: ProductImagesService) {}

  @Post("sellers/me/products/:productId/images/upload")
  createUpload(
    @Headers("authorization") authorization: string | undefined,
    @Param("productId") productId: string,
    @Body() input: PrepareProductImageDto,
  ) {
    return this.images.createUpload(authorization, productId, input);
  }

  @Post("sellers/me/products/:productId/images/complete")
  completeUpload(
    @Headers("authorization") authorization: string | undefined,
    @Param("productId") productId: string,
    @Body() input: CompleteProductImageDto,
  ) {
    return this.images.completeUpload(authorization, productId, input);
  }

  @Get("sellers/me/products/:productId/images")
  listSellerImages(
    @Headers("authorization") authorization: string | undefined,
    @Param("productId") productId: string,
  ) {
    return this.images.listSellerImages(authorization, productId);
  }

  @Get("admin/product-images")
  listForReview(@Headers("authorization") authorization?: string, @Query("status") status?: string) {
    return this.images.listForReview(authorization, status);
  }

  @Patch("admin/product-images/:id/review")
  review(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: ReviewProductImageDto,
  ) {
    return this.images.review(authorization, id, input);
  }
}
