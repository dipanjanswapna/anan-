import { Module } from "@nestjs/common";
import { MediaSweepService } from "./media-sweep.service";
import { MediaSweepWorker } from "./media-sweep.worker";

/**
 * Media storage housekeeping. The sweep removes storage objects that no row
 * references any more (KI-060); the worker runs it on a schedule and is off
 * until `MEDIA_SWEEP_ENABLED=true`.
 */
@Module({
  providers: [MediaSweepService, MediaSweepWorker],
  exports: [MediaSweepService],
})
export class MediaModule {}
