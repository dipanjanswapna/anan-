import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { MediaSweepService } from "./media-sweep.service";
import { MediaSweepWorker } from "./media-sweep.worker";
import { MediaAssetService } from "./media-asset.service";
import { MediaAssetController } from "./media-asset.controller";
import { MediaCleanupWorker } from "./media-cleanup.worker";

@Module({
  imports: [AuthModule],
  controllers: [MediaAssetController],
  providers: [MediaSweepService, MediaSweepWorker, MediaAssetService, MediaCleanupWorker],
  exports: [MediaSweepService, MediaAssetService],
})
export class MediaModule {}