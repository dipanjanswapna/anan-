import { Body, Controller, Delete, Get, Headers, Param, Patch, Post, Put, Req } from "@nestjs/common";
import type { Request } from "express";
import {
  StoreAnnouncementDto,
  StoreCollectionDto,
  StoreMediaDto,
  StorePoliciesDto,
  StoreReplyDto,
  StoreVerificationDto,
  UpdateStoreDto,
} from "./dto/store.dto";
import { SellerStoreService } from "./seller-store.service";

@Controller("sellers/me/store")
export class SellerStoreController {
  constructor(private readonly store: SellerStoreService) {}

  @Get()
  get(@Headers("authorization") authorization?: string) {
    return this.store.get(authorization);
  }

  @Patch()
  update(@Headers("authorization") authorization: string | undefined, @Body() input: UpdateStoreDto) {
    return this.store.update(authorization, input);
  }

  @Post("media")
  uploadMedia(@Headers("authorization") authorization: string | undefined, @Body() input: StoreMediaDto) {
    return this.store.uploadMedia(authorization, input);
  }

  @Post("upload")
  uploadInline(@Headers("authorization") authorization: string | undefined, @Req() request: Request) {
    return this.store.uploadInline(authorization, request);
  }

  @Get("policies")
  policies(@Headers("authorization") authorization?: string) {
    return this.store.policies(authorization);
  }

  @Put("policies")
  savePolicies(@Headers("authorization") authorization: string | undefined, @Body() input: StorePoliciesDto) {
    return this.store.upsertPolicies(authorization, input);
  }

  @Get("verification")
  verification(@Headers("authorization") authorization?: string) {
    return this.store.verification(authorization);
  }

  @Post("verification")
  submitVerification(@Headers("authorization") authorization: string | undefined, @Body() input: StoreVerificationDto) {
    return this.store.submitVerification(authorization, input);
  }

  @Get("collections")
  collections(@Headers("authorization") authorization?: string) {
    return this.store.collections(authorization);
  }

  @Post("collections")
  createCollection(@Headers("authorization") authorization: string | undefined, @Body() input: StoreCollectionDto) {
    return this.store.createCollection(authorization, input);
  }

  @Patch("collections/:id")
  updateCollection(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: StoreCollectionDto,
  ) {
    return this.store.updateCollection(authorization, id, input);
  }

  @Delete("collections/:id")
  deleteCollection(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.store.deleteCollection(authorization, id);
  }

  @Get("announcements")
  announcements(@Headers("authorization") authorization?: string) {
    return this.store.announcements(authorization);
  }

  @Post("announcements")
  createAnnouncement(@Headers("authorization") authorization: string | undefined, @Body() input: StoreAnnouncementDto) {
    return this.store.createAnnouncement(authorization, input);
  }

  @Patch("announcements/:id")
  updateAnnouncement(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: StoreAnnouncementDto,
  ) {
    return this.store.updateAnnouncement(authorization, id, input);
  }

  @Delete("announcements/:id")
  deleteAnnouncement(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.store.deleteAnnouncement(authorization, id);
  }

  @Get("reviews")
  reviews(@Headers("authorization") authorization?: string) {
    return this.store.reviews(authorization);
  }

  @Post("reviews/:reviewId/reply")
  reply(
    @Headers("authorization") authorization: string | undefined,
    @Param("reviewId") reviewId: string,
    @Body() input: StoreReplyDto,
  ) {
    return this.store.replyToReview(authorization, reviewId, input);
  }

  @Delete("reviews/:reviewId/reply")
  deleteReply(@Headers("authorization") authorization: string | undefined, @Param("reviewId") reviewId: string) {
    return this.store.deleteReply(authorization, reviewId);
  }

  @Get("followers")
  followers(@Headers("authorization") authorization?: string) {
    return this.store.followers(authorization);
  }

  @Get("analytics")
  analytics(@Headers("authorization") authorization?: string) {
    return this.store.analytics(authorization);
  }
}
