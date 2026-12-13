import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from "@nestjs/common";
import { CreateProductReviewDto, ModerateReviewDto } from "../sellers/dto/product.dto";
import { ReviewsService } from "./reviews.service";

@Controller()
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get("products/:productId/reviews")
  list(
    @Param("productId") productId: string,
    @Query("take") take?: string,
    @Query("skip") skip?: string,
    @Query("sort") sort?: string,
  ) {
    const parsedSort = sort === "highest" || sort === "lowest" ? sort : "newest";
    return this.reviews.list(productId, take ? Number(take) : 20, skip ? Number(skip) : 0, parsedSort);
  }

  @Get("products/:productId/reviews/eligibility")
  eligibility(@Headers("authorization") authorization: string | undefined, @Param("productId") productId: string) {
    return this.reviews.eligibility(authorization, productId);
  }

  @Post("products/:productId/reviews")
  create(
    @Headers("authorization") authorization: string | undefined,
    @Param("productId") productId: string,
    @Body() input: CreateProductReviewDto,
  ) {
    return this.reviews.create(authorization, productId, input);
  }

  @Get("admin/product-reviews")
  adminList(@Headers("authorization") authorization?: string, @Query("status") status?: string) {
    return this.reviews.adminList(authorization, status);
  }

  @Patch("admin/product-reviews/:id")
  moderate(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: ModerateReviewDto,
  ) {
    return this.reviews.moderate(authorization, id, input);
  }
}
