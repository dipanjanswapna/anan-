import { Body, Controller, Get, Headers, HttpCode, HttpStatus, Param, Patch, Post, Query } from "@nestjs/common";
import { CreateSocialPostDto } from "./dto/create-social-post.dto";
import { UpsertCreatorProfileDto } from "./dto/upsert-creator-profile.dto";
import { ReviewSocialPostDto } from "./dto/review-social-post.dto";
import { ReportSocialPostDto } from "./dto/report-social-post.dto";
import { ReviewSocialReportDto } from "./dto/review-social-report.dto";
import { CreateSocialCommentDto } from "./dto/create-social-comment.dto";
import { ReviewSocialCommentDto } from "./dto/review-social-comment.dto";
import { PrepareSocialMediaDto, CompleteSocialMediaDto } from "./dto/social-media-upload.dto";
import { UpdateSocialPostProductsDto } from "./dto/update-social-post-products.dto";
import { SocialMediaStorageService } from "./social-media-storage.service";
import { SocialStudioService } from "./social-studio.service";

@Controller()
export class SocialStudioController {
  constructor(private readonly social: SocialStudioService, private readonly media: SocialMediaStorageService) {}

  @Post("creators/:handle/follow")
  followCreator(@Headers("authorization") auth: string | undefined, @Param("handle") handle: string) { return this.social.followCreator(auth, handle); }

  @Patch("creators/:handle/unfollow")
  unfollowCreator(@Headers("authorization") auth: string | undefined, @Param("handle") handle: string) { return this.social.unfollowCreator(auth, handle); }

  @Get("creators/:handle/stats")
  creatorStats(@Param("handle") handle: string, @Headers("authorization") auth?: string) { return this.social.creatorStats(handle, auth); }

  @Get("creators/me/profile")
  myProfile(@Headers("authorization") auth?: string) { return this.social.myProfile(auth); }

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

  @Get("admin/social/posts")
  moderationQueue(@Headers("authorization") auth: string | undefined, @Query("status") status?: string) {
    return this.social.moderationQueue(auth, status);
  }

  @Get("admin/social/comments")
  adminCommentQueue(@Headers("authorization") auth: string | undefined) { return this.social.adminCommentQueue(auth); }

  @Patch("admin/social/comments/:id/review")
  reviewComment(@Headers("authorization") auth: string | undefined, @Param("id") id: string, @Body() input: ReviewSocialCommentDto) { return this.social.reviewComment(auth, id, input); }

  @Get("admin/social/reports")
  moderationReports(@Headers("authorization") auth: string | undefined, @Query("status") status?: string) {
    return this.social.moderationReports(auth, status);
  }

  @Patch("admin/social/reports/:id/review")
  reviewReport(@Headers("authorization") auth: string | undefined, @Param("id") id: string, @Body() input: ReviewSocialReportDto) {
    return this.social.reviewReport(auth, id, input);
  }

  @Post("admin/social/posts/:id/process-media")
  processPostMedia(@Headers("authorization") auth: string | undefined, @Param("id") id: string) {
    return this.social.processPostMedia(auth, id);
  }

  @Patch("admin/social/posts/:id/review")
  reviewPost(@Headers("authorization") auth: string | undefined, @Param("id") id: string, @Body() input: ReviewSocialPostDto) {
    return this.social.reviewPost(auth, id, input);
  }
}
