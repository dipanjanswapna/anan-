import { Body, Controller, Delete, Get, Headers, Param, Patch, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { existsSync } from "node:fs";
import * as path from "node:path";
import { CompleteProductImageDto, PrepareProductImageDto, UpdateProductImageDto } from "./dto/product-image.dto";
import { localMediaCacheControl, localMediaRequestAllowed } from "../media/media-access";
import { contentTypeForExtension, isActiveContentType } from "../media/media-file-types";
import { localMediaRoot, ProductImagesService } from "./product-images.service";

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

  /**
   * Streaming direct upload (KI-076): the request body is the raw image
   * bytes. The image content type comes from the Content-Type header and
   * alt text / colour from query parameters.
   */
  @Post("sellers/me/products/:productId/images/direct/stream")
  directUploadStream(
    @Headers("authorization") authorization: string | undefined,
    @Param("productId") productId: string,
    @Req() request: Request,
  ) {
    return this.images.directUploadStream(authorization, productId, request, false);
  }

  @Post("admin/products/:productId/images/direct/stream")
  adminDirectUploadStream(
    @Headers("authorization") authorization: string | undefined,
    @Param("productId") productId: string,
    @Req() request: Request,
  ) {
    return this.images.directUploadStream(authorization, productId, request, true);
  }

  @Patch("sellers/me/products/:productId/images/:imageId")
  setSellerPrimaryImage(
    @Headers("authorization") authorization: string | undefined,
    @Param("productId") productId: string,
    @Param("imageId") imageId: string,
    @Body() _input: UpdateProductImageDto,
  ) {
    return this.images.setPrimaryImage(authorization, productId, imageId, false);
  }

  @Delete("sellers/me/products/:productId/images/:imageId")
  removeSellerImage(
    @Headers("authorization") authorization: string | undefined,
    @Param("productId") productId: string,
    @Param("imageId") imageId: string,
  ) {
    return this.images.removeImage(authorization, productId, imageId, false);
  }

  @Patch("admin/products/:productId/images/:imageId")
  setAdminPrimaryImage(
    @Headers("authorization") authorization: string | undefined,
    @Param("productId") productId: string,
    @Param("imageId") imageId: string,
    @Body() _input: UpdateProductImageDto,
  ) {
    return this.images.setPrimaryImage(authorization, productId, imageId, true);
  }

  @Delete("admin/products/:productId/images/:imageId")
  removeAdminImage(
    @Headers("authorization") authorization: string | undefined,
    @Param("productId") productId: string,
    @Param("imageId") imageId: string,
  ) {
    return this.images.removeImage(authorization, productId, imageId, true);
  }

  @Get("sellers/me/products/:productId/images")
  listSellerImages(
    @Headers("authorization") authorization: string | undefined,
    @Param("productId") productId: string,
  ) {
    return this.images.listSellerImages(authorization, productId);
  }

  /**
   * Serves locally stored media. Only used when no S3 credentials are configured;
   * the storefront proxies this path so preview hostnames work without exposing
   * the API port to the browser.
   *
   * Public keys only (products, CMS, approved social). A private key (chat
   * attachment, quarantined upload) is answered with 404 here, because it is
   * readable only through the route that checks the reader (KI-061).
   */
  @Get("media/*")
  serveLocalMedia(@Req() request: Request, @Res() response: Response) {
    const prefix = request.path.replace(/^\/api\/v1/, "");
    const storageKey = decodeURIComponent(prefix.replace(/^\/media\//, ""));
    if (!localMediaRequestAllowed(storageKey) || path.isAbsolute(storageKey)) {
      response.setHeader("Cache-Control", "private, no-store");
      response.status(404).json({ message: "Media not found." });
      return;
    }
    const root = path.resolve(localMediaRoot());
    const target = path.resolve(root, storageKey);
    if (!target.startsWith(root + path.sep) || !existsSync(target)) {
      response.status(404).json({ message: "Media not found." });
      return;
    }
    const contentType = contentTypeForExtension(path.extname(target).slice(1));
    response.setHeader("Content-Type", contentType);
    response.setHeader("X-Content-Type-Options", "nosniff");
    // HTML/SVG/XML/JS/CSS files may be stored and downloaded, but never open
    // inline in the site origin where they could run script.
    if (isActiveContentType(contentType)) {
      response.setHeader("Content-Disposition", `attachment; filename="${path.basename(target)}"`);
      response.setHeader("Content-Security-Policy", "sandbox");
    } else {
      response.setHeader("Content-Disposition", `inline; filename="${path.basename(target)}"`);
    }
    // Object keys are random UUIDs: a key never changes its bytes, so the
    // browser may keep a public photo forever and skip the round trip.
    response.setHeader("Cache-Control", localMediaCacheControl(storageKey));
    response.sendFile(target);
  }
}
