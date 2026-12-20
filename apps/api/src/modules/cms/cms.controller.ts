import {
  Body, Controller, Delete, Get, Headers, Param, Patch, Post, Query, Res,
} from "@nestjs/common";
import type { Response } from "express";
import { CmsService } from "./cms.service";
import { isActiveContentType } from "../media/media-file-types";

@Controller("cms")
export class CmsController {
  constructor(private readonly cms: CmsService) {}

  // -------------------------------------------------------------------------
  // Public content delivery
  // -------------------------------------------------------------------------

  @Get("public/home")
  home(@Query("locale") locale?: string, @Query("device") device?: string) {
    return this.cms.publicHome(locale === "bn" ? "bn" : "en", device);
  }

  @Get("public/announcement")
  announcement(@Query("locale") locale?: string, @Query("device") device?: string) {
    return this.cms.publicAnnouncement(locale === "bn" ? "bn" : "en", device);
  }

  @Get("public/navigation")
  navigation(@Query("locale") locale?: string) {
    return this.cms.publicNavigation(locale === "bn" ? "bn" : "en");
  }

  @Get("public/sitemap")
  sitemap() {
    return this.cms.publicSitemap();
  }

  @Get("public/blog")
  blog(
    @Query("page") page?: string,
    @Query("limit") limit?: string,
    @Query("category") category?: string,
    @Query("tag") tag?: string,
    @Query("locale") locale?: string,
  ) {
    return this.cms.publicBlogList({ page: Number(page) || 1, limit: Number(limit) || 9, category, tag }, locale === "bn" ? "bn" : "en");
  }

  @Get("public/blog/:slug")
  blogPost(@Param("slug") slug: string, @Query("locale") locale?: string) {
    return this.cms.publicBlogPost(slug, locale === "bn" ? "bn" : "en");
  }

  @Get("public/pages/:slug")
  page(@Param("slug") slug: string, @Query("locale") locale?: string) {
    return this.cms.publicPage(slug, locale === "bn" ? "bn" : "en");
  }

  @Post("public/events")
  recordEvent(@Body() input: { entityType?: string; entityId?: string; event?: string; path?: string }) {
    return this.cms.recordEvent(input?.entityType ?? "", input?.entityId ?? "", input?.event ?? "VIEW", input?.path ?? null);
  }

  @Get("public/media/:id")
  async media(@Param("id") id: string, @Res() response: Response) {
    const { asset, buffer } = await this.cms.readPublicMedia(id);
    const safeName = asset.fileName.replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "file";
    response.setHeader("Content-Type", asset.contentType);
    response.setHeader("Content-Length", String(buffer.length));
    response.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    response.setHeader("X-Content-Type-Options", "nosniff");
    // HTML, SVG, XML, JS and CSS can run script if opened inline: serve those
    // as downloads in a sandbox instead of rendering them on the site origin.
    if (isActiveContentType(asset.contentType)) {
      response.setHeader("Content-Disposition", `attachment; filename="${safeName}"`);
      response.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    } else {
      response.setHeader("Content-Disposition", `inline; filename="${safeName}"`);
    }
    response.send(buffer);
  }

  // -------------------------------------------------------------------------
  // Admin console
  // -------------------------------------------------------------------------

  @Get("admin/overview")
  overview(@Headers("authorization") authorization?: string) {
    return this.cms.adminOverview(authorization);
  }

  @Get("admin/analytics")
  analytics(@Headers("authorization") authorization?: string, @Query("days") days?: string) {
    return this.cms.adminAnalytics(authorization, Number(days) || 30);
  }

  @Get("admin/audit")
  audit(@Headers("authorization") authorization?: string) {
    return this.cms.auditLog(authorization);
  }

  @Get("admin/content/:entity")
  list(
    @Headers("authorization") authorization: string | undefined,
    @Param("entity") entity: string,
    @Query("status") status?: string,
    @Query("q") q?: string,
    @Query("surface") surface?: string,
    @Query("pageId") pageId?: string,
  ) {
    return this.cms.listContent(authorization, entity, { status, q, surface, pageId });
  }

  @Get("admin/content/:entity/:id/revisions")
  revisions(
    @Headers("authorization") authorization: string | undefined,
    @Param("entity") entity: string,
    @Param("id") id: string,
  ) {
    return this.cms.listRevisions(authorization, entity, id);
  }

  @Post("admin/content/:entity/:id/revisions/:revision/restore")
  restoreRevision(
    @Headers("authorization") authorization: string | undefined,
    @Param("entity") entity: string,
    @Param("id") id: string,
    @Param("revision") revision: string,
  ) {
    return this.cms.restoreRevision(authorization, entity, id, Number(revision));
  }

  @Get("admin/content/:entity/:id")
  get(
    @Headers("authorization") authorization: string | undefined,
    @Param("entity") entity: string,
    @Param("id") id: string,
  ) {
    return this.cms.getContent(authorization, entity, id);
  }

  @Post("admin/content/:entity")
  create(
    @Headers("authorization") authorization: string | undefined,
    @Param("entity") entity: string,
    @Body() input: Record<string, unknown>,
  ) {
    return this.cms.createContent(authorization, entity, input ?? {});
  }

  @Patch("admin/content/:entity/:id")
  update(
    @Headers("authorization") authorization: string | undefined,
    @Param("entity") entity: string,
    @Param("id") id: string,
    @Body() input: Record<string, unknown>,
  ) {
    return this.cms.updateContent(authorization, entity, id, input ?? {});
  }

  @Delete("admin/content/:entity/:id")
  remove(
    @Headers("authorization") authorization: string | undefined,
    @Param("entity") entity: string,
    @Param("id") id: string,
  ) {
    return this.cms.deleteContent(authorization, entity, id);
  }

  @Post("admin/content/:entity/:id/:action")
  transition(
    @Headers("authorization") authorization: string | undefined,
    @Param("entity") entity: string,
    @Param("id") id: string,
    @Param("action") action: string,
    @Body() input: Record<string, unknown>,
  ) {
    return this.cms.transition(authorization, entity, id, action, input ?? {});
  }

  @Get("admin/media")
  mediaList(
    @Headers("authorization") authorization: string | undefined,
    @Query("q") q?: string,
    @Query("kind") kind?: string,
    @Query("folderId") folderId?: string,
    @Query("approvalStatus") approvalStatus?: string,
  ) {
    return this.cms.listMedia(authorization, { q, kind, folderId, approvalStatus });
  }

  @Post("admin/media/folders")
  createFolder(@Headers("authorization") authorization: string | undefined, @Body() input: Record<string, unknown>) {
    return this.cms.createFolder(authorization, input ?? {});
  }

  @Delete("admin/media/folders/:id")
  deleteFolder(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.cms.deleteFolder(authorization, id);
  }

  @Post("admin/media")
  uploadMedia(@Headers("authorization") authorization: string | undefined, @Body() input: Record<string, unknown>) {
    return this.cms.uploadMedia(authorization, input ?? {});
  }

  @Post("admin/media/:id/replace")
  replaceMedia(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: Record<string, unknown>,
  ) {
    return this.cms.replaceMedia(authorization, id, input ?? {});
  }

  @Patch("admin/media/:id")
  updateMedia(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: Record<string, unknown>,
  ) {
    return this.cms.updateMedia(authorization, id, input ?? {});
  }

  @Post("admin/media/:id/:decision")
  reviewMedia(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Param("decision") decision: string,
    @Body() input: Record<string, unknown>,
  ) {
    return this.cms.reviewMedia(authorization, id, { ...(input ?? {}), decision });
  }

  @Delete("admin/media/:id")
  deleteMedia(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.cms.deleteMedia(authorization, id);
  }

  @Get("admin/categories")
  categories(@Headers("authorization") authorization?: string) {
    return this.cms.listCategoryContent(authorization);
  }

  @Patch("admin/categories/:id")
  updateCategory(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: Record<string, unknown>,
  ) {
    return this.cms.updateCategoryContent(authorization, id, input ?? {});
  }

  @Get("admin/settings")
  settings(@Headers("authorization") authorization?: string) {
    return this.cms.getSettings(authorization);
  }

  @Patch("admin/settings/:key")
  updateSetting(
    @Headers("authorization") authorization: string | undefined,
    @Param("key") key: string,
    @Body() input: { value?: unknown },
  ) {
    return this.cms.updateSetting(authorization, key, input?.value);
  }
}
