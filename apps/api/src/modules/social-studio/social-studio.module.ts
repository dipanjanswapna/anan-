import { Module } from "@nestjs/common";
import { SocialStudioController } from "./social-studio.controller";
import { SocialStudioService } from "./social-studio.service";
import { SocialMediaStorageService } from "./social-media-storage.service";
import { SocialAiClient } from "./social-ai.client";

@Module({ controllers: [SocialStudioController], providers: [SocialStudioService, SocialMediaStorageService, SocialAiClient] })
export class SocialStudioModule {}
