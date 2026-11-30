import { Body, Controller, Get, Headers, Param, Patch, Post, Query, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { existsSync } from "node:fs";
import * as path from "node:path";
import { CompleteProductImageDto, DirectProductImageDto, PrepareProductImageDto, ReviewProductImageDto } from "./dto/product-image.dto";
import { localMediaRoot, ProductImagesService } from "./product-images.service";

const CONTENT_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".avif": "image/avif",
};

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

  @Post("sellers/me/products/:productId/images/direct")
  directUpload(
    @Headers("authorization") authorization: string | undefined,
    @Param("productId") productId: string,
    @Body() input: DirectProductImageDto,
  ) {
    return this.images.directUpload(authorization, productId, input);
  }

  @Post("admin/products/:productId/images/direct")
  adminDirectUpload(
    @Headers("authorization") authorization: string | undefined,
    @Param("productId") productId: string,
    @Body() input: DirectProductImageDto,
  ) {
    return this.images.directUpload(authorization, productId, input, true);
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

  /**
   * Serves locally stored media. Only used when no S3 credentials are configured;
   * the storefront proxies this path so preview hostnames work without exposing
   * the API port to the browser.
   */
  @Get("media/*")
  serveLocalMedia(@Req() request: Request, @Res() response: Response) {
    const prefix = request.path.replace(/^\/api\/v1/, "");
    const storageKey = decodeURIComponent(prefix.replace(/^\/media\//, ""));
    if (!storageKey || storageKey.includes("..") || path.isAbsolute(storageKey)) {
      response.status(404).json({ message: "Media not found." });
      return;
    }
    const root = path.resolve(localMediaRoot());
    const target = path.resolve(root, storageKey);
    if (!target.startsWith(root + path.sep) || !existsSync(target)) {
      response.status(404).json({ message: "Media not found." });
      return;
    }
    response.setHeader("Content-Type", CONTENT_TYPES[path.extname(target).toLowerCase()] ?? "application/octet-stream");
    response.setHeader("Cache-Control", "public, max-age=86400");
    response.sendFile(target);
  }
}
