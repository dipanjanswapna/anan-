import { AuthModule } from "../auth/auth.module";
import { Module } from "@nestjs/common";
import { SocialStudioController } from "./social-studio.controller";
import { SocialStudioService } from "./social-studio.service";
import { SocialMediaStorageService } from "./social-media-storage.service";
import { SocialAiClient } from "./social-ai.client";

@Module({
  imports: [AuthModule], controllers: [SocialStudioController], providers: [SocialStudioService, SocialMediaStorageService, SocialAiClient] })
export class SocialStudioModule {}
