import { AuthModule } from "../auth/auth.module";
import { Module } from "@nestjs/common";
import { SocialStudioController } from "./social-studio.controller";
import { SocialStudioService } from "./social-studio.service";
import { SocialMediaStorageService } from "./social-media-storage.service";
import { SocialAiClient } from "./social-ai.client";
import { SocialAttributionService } from "./social-attribution.service";

@Module({
  imports: [AuthModule], controllers: [SocialStudioController], providers: [SocialStudioService, SocialMediaStorageService, SocialAiClient, SocialAttributionService],
  exports: [SocialAttributionService],
})
export class SocialStudioModule {}
