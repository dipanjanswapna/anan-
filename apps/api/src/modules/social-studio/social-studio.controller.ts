import { Body, Controller, Delete, Get, Headers, HttpCode, HttpStatus, Param, Patch, Post, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import { CreateSocialPostDto } from "./dto/create-social-post.dto";
import { UpsertCreatorProfileDto } from "./dto/upsert-creator-profile.dto";
import { ReviewSocialPostDto } from "./dto/review-social-post.dto";
import { ReportSocialPostDto } from "./dto/report-social-post.dto";
import { ReviewSocialReportDto } from "./dto/review-social-report.dto";
import { CreateSocialCommentDto } from "./dto/create-social-comment.dto";
import { ReviewSocialCommentDto } from "./dto/review-social-comment.dto";
import { PrepareSocialMediaDto, CompleteSocialMediaDto } from "./dto/social-media-upload.dto";
import { UpdateSocialPostProductsDto } from "./dto/update-social-post-products.dto";
import { CaptionAssistDto } from "./dto/caption-assist.dto";
import {
  CollectionItemDto, ComposeSocialPostDto, CreateSocialAppealDto, CreateSocialCollaborationDto, CreateSocialCollectionDto,
  CreateSocialStoryDto, CreateStoryHighlightDto, ReportSocialCommentDto, ReportSocialUserDto, ReviewSocialAppealDto, ReviewSocialUserReportDto,
  SocialPreferenceDto, SuspendSocialUserDto, UpdateSocialPostDto, VerifySocialCreatorDto,
} from "./dto/social-platform.dto";
import { SocialMediaStorageService } from "./social-media-storage.service";
import { SocialStudioService } from "./social-studio.service";
import { SocialAttributionService } from "./social-attribution.service";

@Controller()
export class SocialStudioController {
  constructor(private readonly social: SocialStudioService, private readonly media: SocialMediaStorageService, private readonly attribution: SocialAttributionService) {}

  @Post("creators/:handle/follow")
  followCreator(@Headers("authorization") auth: string | undefined, @Param("handle") handle: string) { return this.social.followCreator(auth, handle); }

  @Patch("creators/:handle/unfollow")
  unfollowCreator(@Headers("authorization") auth: string | undefined, @Param("handle") handle: string) { return this.social.unfollowCreator(auth, handle); }

  @Get("creators/:handle/stats")
  creatorStats(@Param("handle") handle: string, @Headers("authorization") auth?: string) { return this.social.creatorStats(handle, auth); }

  @Get("creators/me/profile")
  myProfile(@Headers("authorization") auth?: string) { return this.social.myProfile(auth); }

  @Post("creators/me/assistant/caption")
  captionSuggestions(@Headers("authorization") auth: string | undefined, @Body() input: CaptionAssistDto) {
    return this.social.captionSuggestions(auth, input);
  }

  @Get("social/preferences")
  socialPreference(@Headers("authorization") auth?: string) { return this.social.getSocialPreference(auth); }

  @Patch("social/preferences")
  updateSocialPreference(@Headers("authorization") auth: string | undefined, @Body() input: SocialPreferenceDto) {
    return this.social.updateSocialPreference(auth, input);
  }

  @Post("creators/me/profile")
  saveProfile(@Headers("authorization") auth: string | undefined, @Body() input: UpsertCreatorProfileDto) {
    return this.social.saveProfile(auth, input);
  }

  @Get("creators/me/analytics")
  myAnalytics(@Headers("authorization") auth?: string) { return this.social.myAnalytics(auth); }

  @Get("creators/:handle")
  publicProfile(@Param("handle") handle: string, @Headers("authorization") auth?: string) { return this.social.publicProfile(handle, auth); }

  @Post("creators/me/posts/:id/preview")
  creatorPostPreview(@Headers("authorization") auth: string | undefined, @Param("id") id: string) {
    return this.social.creatorPostPreview(auth, id);
  }

  @Get("creators/me/posts")
  myPosts(@Headers("authorization") auth?: string) { return this.social.myPosts(auth); }

  @Post("creators/me/posts/upload")
  prepareMedia(@Headers("authorization") auth: string | undefined, @Body() input: PrepareSocialMediaDto) {
    return this.media.prepare(auth, input);
  }

  @Post("creators/me/posts/complete")
  completeMedia(@Headers("authorization") auth: string | undefined, @Body() input: CompleteSocialMediaDto) {
    return this.media.complete(auth, input);
  }

  @Post("creators/me/posts")
  createPost(@Headers("authorization") auth: string | undefined, @Body() input: CreateSocialPostDto) {
    return this.social.createPost(auth, input);
  }

  @Patch("creators/me/posts/:id/products")
  updatePostProducts(@Headers("authorization") auth: string | undefined, @Param("id") id: string, @Body() input: UpdateSocialPostProductsDto) {
    return this.social.updatePostProducts(auth, id, input.productIds);
  }

  @Post("creators/me/posts/:id/submit")
  submitPost(@Headers("authorization") auth: string | undefined, @Param("id") id: string) {
    return this.social.submitPost(auth, id);
  }

  @Get("social/shop/highlights")
  shopHighlights(@Query("limit") limit?: string, @Headers("authorization") auth?: string) { return this.social.shopHighlights(limit, auth); }

  @Post("creators/me/posts/compose")
  composePost(@Headers("authorization") auth: string | undefined, @Body() input: ComposeSocialPostDto) {
    return this.social.composePost(auth, input);
  }

  @Patch("creators/me/posts/:id")
  updatePost(@Headers("authorization") auth: string | undefined, @Param("id") id: string, @Body() input: UpdateSocialPostDto) {
    return this.social.updatePost(auth, id, input);
  }

  @Patch("creators/me/posts/:id/archive")
  archivePost(@Headers("authorization") auth: string | undefined, @Param("id") id: string, @Body() input: { archived?: boolean }) {
    return this.social.archivePost(auth, id, input.archived !== false);
  }

  @Post("creators/me/posts/:id/delete")
  @HttpCode(HttpStatus.OK)
  deletePost(@Headers("authorization") auth: string | undefined, @Param("id") id: string) {
    return this.social.deletePost(auth, id);
  }

  @Post("creators/me/stories")
  createStory(@Headers("authorization") auth: string | undefined, @Body() input: CreateSocialStoryDto) {
    return this.social.createStory(auth, input);
  }

  @Post("social/stories/:id/view")
  @HttpCode(HttpStatus.OK)
  viewStory(@Headers("authorization") auth: string | undefined, @Param("id") id: string) {
    return this.social.recordStoryView(auth, id);
  }

  @Patch("creators/me/stories/:id/remove")
  removeStory(@Headers("authorization") auth: string | undefined, @Param("id") id: string) {
    return this.social.deleteStory(auth, id);
  }

  @Get("creators/me/stories/archive")
  storyArchive(@Headers("authorization") auth?: string) {
    return this.social.storyArchive(auth);
  }

  @Get("creators/me/stories/:id/viewers")
  storyViewers(@Headers("authorization") auth: string | undefined, @Param("id") id: string) {
    return this.social.storyViewers(auth, id);
  }

  @Post("social/stories/:id/react")
  @HttpCode(HttpStatus.OK)
  reactToStory(@Headers("authorization") auth: string | undefined, @Param("id") id: string, @Body() input: { emoji?: string }) {
    return this.social.reactToStory(auth, id, input?.emoji ?? "❤️");
  }

  @Get("social/highlights/:handle")
  publicHighlights(@Param("handle") handle: string) {
    return this.social.publicStoryHighlights(handle);
  }

  @Get("creators/me/highlights")
  myHighlights(@Headers("authorization") auth?: string) {
    return this.social.myStoryHighlights(auth);
  }

  @Post("creators/me/highlights")
  createHighlight(@Headers("authorization") auth: string | undefined, @Body() input: CreateStoryHighlightDto) {
    return this.social.createStoryHighlight(auth, input);
  }

  @Post("creators/me/highlights/:id/stories")
  addHighlightStory(@Headers("authorization") auth: string | undefined, @Param("id") id: string, @Body() input: { storyId?: string }) {
    return this.social.addStoryToHighlight(auth, id, input?.storyId ?? "");
  }

  @Post("creators/me/highlights/:id/stories/:storyId/remove")
  removeHighlightStory(@Headers("authorization") auth: string | undefined, @Param("id") id: string, @Param("storyId") storyId: string) {
    return this.social.removeStoryFromHighlight(auth, id, storyId);
  }

  @Delete("creators/me/highlights/:id")
  deleteHighlight(@Headers("authorization") auth: string | undefined, @Param("id") id: string) {
    return this.social.deleteStoryHighlight(auth, id);
  }

  @Get("social/sellers")
  sellers() { return this.social.listSellers(); }

  @Get("social/stories")
  publicStories(@Headers("authorization") auth?: string) { return this.social.stories(auth); }

  @Get("social/media/:id")
  async serveMedia(@Param("id") id: string, @Res() response: Response) {
    const asset = await this.social.mediaAsset(id);
    if (!asset.buffer) return response.redirect(asset.remoteUrl ?? "");
    response.setHeader("Content-Type", asset.contentType ?? "application/octet-stream");
    response.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    return response.send(asset.buffer);
  }

  @Get("social/search")
  search(@Headers("authorization") auth: string | undefined, @Query("q") q: string, @Query("limit") limit?: string) {
    return this.social.search(auth, q ?? "", limit ? Number(limit) : undefined);
  }

  @Get("social/hashtags/trending")
  trending(@Query("limit") limit?: string) { return this.social.trendingHashtags(limit); }

  @Get("social/posts")
  publicFeed(@Query("limit") limit?: string, @Headers("authorization") auth?: string, @Query("cursor") cursor?: string) { return this.social.publicFeed(limit, auth, cursor); }

  @Get("social/reels")
  reelsFeed(@Query("limit") limit?: string, @Headers("authorization") auth?: string, @Query("cursor") cursor?: string) {
    return this.social.reelsFeed(limit, auth, cursor);
  }

  @Get("social/explore")
  exploreFeed(@Headers("authorization") auth?: string, @Query("limit") limit?: string) {
    return this.social.exploreFeed(auth, limit);
  }

  @Get("social/posts/:id")
  publicPost(@Headers("authorization") auth: string | undefined, @Param("id") id: string) {
    return this.social.publicPost(auth, id);
  }

  @Post("social/posts/:id/view")
  @HttpCode(HttpStatus.OK)
  recordView(@Headers("authorization") auth: string | undefined, @Param("id") id: string) {
    return this.social.recordView(auth, id);
  }

  @Post("social/posts/:id/share")
  @HttpCode(HttpStatus.OK)
  recordShare(@Headers("authorization") auth: string | undefined, @Param("id") id: string) {
    return this.social.recordShare(auth, id);
  }

  @Get("social/feed/following")
  followingFeed(@Headers("authorization") auth: string | undefined, @Query("limit") limit?: string, @Query("cursor") cursor?: string) { return this.social.followingFeed(auth, limit, cursor); }

  @Post("social/posts/:id/like")
  toggleLike(@Headers("authorization") auth: string | undefined, @Param("id") id: string) { return this.social.toggleLike(auth, id); }

  @Get("social/posts/:id/comments")
  publicComments(@Param("id") id: string, @Query("limit") limit?: string) { return this.social.publicComments(id, limit); }

  @Post("social/posts/:id/comments")
  createComment(@Headers("authorization") auth: string | undefined, @Param("id") id: string, @Body() input: CreateSocialCommentDto) { return this.social.createComment(auth, id, input); }

  @Post("social/posts/:id/save")
  toggleSave(@Headers("authorization") auth: string | undefined, @Param("id") id: string) { return this.social.toggleSave(auth, id); }

  @Get("social/saved")
  savedPosts(@Headers("authorization") auth: string | undefined) { return this.social.savedPosts(auth); }

  @Get("social/notifications")
  notifications(@Headers("authorization") auth: string | undefined) { return this.social.notifications(auth); }

  @Patch("social/notifications/:id/read")
  markNotificationRead(@Headers("authorization") auth: string | undefined, @Param("id") id: string) { return this.social.markNotificationRead(auth, id); }

  @Post("social/posts/:id/report")
  reportPost(@Headers("authorization") auth: string | undefined, @Param("id") id: string, @Body() input: ReportSocialPostDto) {
    return this.social.reportPost(auth, id, input);
  }

  @Post("creators/:handle/report")
  reportCreator(@Headers("authorization") auth: string | undefined, @Param("handle") handle: string, @Body() input: ReportSocialUserDto) {
    return this.social.reportCreator(auth, handle, input);
  }

  @Post("creators/:handle/block")
  blockCreator(@Headers("authorization") auth: string | undefined, @Param("handle") handle: string) {
    return this.social.blockCreator(auth, handle);
  }

  @Get("creators/me/blocks")
  myBlockedCreators(@Headers("authorization") auth?: string) { return this.social.myBlockedCreators(auth); }

  @Get("creators/:handle/block-status")
  creatorBlockStatus(@Headers("authorization") auth: string | undefined, @Param("handle") handle: string) {
    return this.social.creatorBlockStatus(auth, handle);
  }

  @Patch("creators/:handle/unblock")
  unblockCreator(@Headers("authorization") auth: string | undefined, @Param("handle") handle: string) {
    return this.social.unblockCreator(auth, handle);
  }

  @Post("social/posts/:id/products/:productId/click")
  @HttpCode(HttpStatus.OK)
  productClick(@Headers("authorization") auth: string | undefined, @Param("id") id: string, @Param("productId") productId: string) {
    return this.social.recordProductClick(auth, id, productId);
  }

  @Post("social/comments/:id/like")
  toggleCommentLike(@Headers("authorization") auth: string | undefined, @Param("id") id: string) {
    return this.social.toggleCommentLike(auth, id);
  }

  @Post("social/comments/:id/report")
  reportComment(@Headers("authorization") auth: string | undefined, @Param("id") id: string, @Body() input: ReportSocialCommentDto) {
    return this.social.reportComment(auth, id, input);
  }

  @Post("social/users/:id/report")
  reportUser(@Headers("authorization") auth: string | undefined, @Param("id") id: string, @Body() input: ReportSocialUserDto) {
    return this.social.reportUser(auth, id, input);
  }

  @Get("social/notifications/unread")
  notificationsUnread(@Headers("authorization") auth: string | undefined) { return this.social.notificationsUnread(auth); }

  @Patch("social/notifications/read-all")
  markAllRead(@Headers("authorization") auth: string | undefined) { return this.social.markAllNotificationsRead(auth); }

  @Get("social/collections")
  myCollections(@Headers("authorization") auth: string | undefined) { return this.social.myCollections(auth); }

  @Post("social/collections")
  createCollection(@Headers("authorization") auth: string | undefined, @Body() input: CreateSocialCollectionDto) {
    return this.social.createCollection(auth, input);
  }

  @Post("social/collections/:id/items")
  addCollectionItem(@Headers("authorization") auth: string | undefined, @Param("id") id: string, @Body() input: CollectionItemDto) {
    return this.social.addCollectionItem(auth, id, input.postId);
  }

  @Post("social/collections/:id/items/:postId/remove")
  @HttpCode(HttpStatus.OK)
  removeCollectionItem(@Headers("authorization") auth: string | undefined, @Param("id") id: string, @Param("postId") postId: string) {
    return this.social.removeCollectionItem(auth, id, postId);
  }

  @Get("social/appeals")
  myAppeals(@Headers("authorization") auth: string | undefined) { return this.social.myAppeals(auth); }

  @Post("social/appeals")
  createAppeal(@Headers("authorization") auth: string | undefined, @Body() input: CreateSocialAppealDto) {
    return this.social.createAppeal(auth, input);
  }

  @Get("social/collaborations")
  myCollaborations(@Headers("authorization") auth: string | undefined) { return this.social.myCollaborations(auth); }

  @Post("social/collaborations")
  createCollaboration(@Headers("authorization") auth: string | undefined, @Body() input: CreateSocialCollaborationDto) {
    return this.social.createCollaboration(auth, input);
  }

  @Patch("social/collaborations/:id/respond")
  respondCollaboration(@Headers("authorization") auth: string | undefined, @Param("id") id: string, @Body() input: { status?: "ACCEPTED" | "DECLINED" }) {
    return this.social.respondCollaboration(auth, id, input.status === "DECLINED" ? "DECLINED" : "ACCEPTED");
  }

  @Get("admin/social/posts")
  moderationQueue(@Headers("authorization") auth: string | undefined, @Query("status") status?: string) {
    return this.social.moderationQueue(auth, status);
  }

  @Get("admin/social/comments")
  adminCommentQueue(@Headers("authorization") auth: string | undefined) { return this.social.adminCommentQueue(auth); }

  @Patch("admin/social/comments/:id/review")
  reviewComment(@Headers("authorization") auth: string | undefined, @Param("id") id: string, @Body() input: ReviewSocialCommentDto) { return this.social.reviewComment(auth, id, input); }

  @Get("admin/social/reports")
  moderationReports(@Headers("authorization") auth: string | undefined, @Query("status") status?: string, @Query("reason") reason?: string) {
    return this.social.moderationReports(auth, status, reason);
  }

  @Patch("admin/social/reports/:id/review")
  reviewReport(@Headers("authorization") auth: string | undefined, @Param("id") id: string, @Body() input: ReviewSocialReportDto) {
    return this.social.reviewReport(auth, id, input);
  }

  @Post("admin/social/posts/:id/process-media")
  processPostMedia(@Headers("authorization") auth: string | undefined, @Param("id") id: string) {
    return this.social.processPostMedia(auth, id);
  }

  @Post("admin/social/posts/:id/moderation-score")
  moderationScore(@Headers("authorization") auth: string | undefined, @Param("id") id: string) {
    return this.social.moderationScore(auth, id);
  }

  @Patch("admin/social/posts/:id/review")
  reviewPost(@Headers("authorization") auth: string | undefined, @Param("id") id: string, @Body() input: ReviewSocialPostDto) {
    return this.social.reviewPost(auth, id, input);
  }

  @Get("admin/social/attributions")
  adminAttributions(@Headers("authorization") auth: string | undefined, @Query("limit") limit?: string) {
    return this.attribution.listForAdmin(auth, limit ? Number(limit) : undefined);
  }

  @Get("admin/social/overview")
  adminOverview(@Headers("authorization") auth: string | undefined) { return this.social.adminOverview(auth); }

  @Get("admin/social/comment-reports")
  adminCommentReports(@Headers("authorization") auth: string | undefined, @Query("status") status?: string, @Query("reason") reason?: string) { return this.social.adminCommentReports(auth, status, reason); }

  @Patch("admin/social/comment-reports/:id/review")
  reviewCommentReport(@Headers("authorization") auth: string | undefined, @Param("id") id: string, @Body() input: { action?: "DISMISS" | "HIDE_COMMENT"; notes?: string }) {
    return this.social.reviewCommentReport(auth, id, { action: input.action === "DISMISS" ? "DISMISS" : "HIDE_COMMENT", notes: input.notes });
  }

  @Get("admin/social/user-reports")
  adminUserReports(@Headers("authorization") auth: string | undefined, @Query("status") status?: string, @Query("reason") reason?: string) { return this.social.adminUserReports(auth, status, reason); }

  @Patch("admin/social/user-reports/:id/review")
  reviewUserReport(@Headers("authorization") auth: string | undefined, @Param("id") id: string, @Body() input: ReviewSocialUserReportDto) {
    return this.social.reviewUserReport(auth, id, input);
  }

  @Get("admin/social/appeals")
  adminAppeals(@Headers("authorization") auth: string | undefined, @Query("status") status?: string) { return this.social.adminAppeals(auth, status); }

  @Patch("admin/social/appeals/:id/review")
  reviewAppeal(@Headers("authorization") auth: string | undefined, @Param("id") id: string, @Body() input: ReviewSocialAppealDto) {
    return this.social.reviewAppeal(auth, id, input);
  }

  @Get("admin/social/creators")
  adminCreators(@Headers("authorization") auth: string | undefined) { return this.social.adminCreators(auth); }

  @Patch("admin/social/creators/:id/verify")
  verifyCreator(@Headers("authorization") auth: string | undefined, @Param("id") id: string, @Body() input: VerifySocialCreatorDto) {
    return this.social.verifyCreator(auth, id, input);
  }

  @Patch("admin/social/users/:id/suspend")
  suspendUser(@Headers("authorization") auth: string | undefined, @Param("id") id: string, @Body() input: SuspendSocialUserDto) {
    return this.social.adminSuspendUser(auth, id, input);
  }
}
