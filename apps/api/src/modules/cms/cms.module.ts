import { AuthModule } from "../auth/auth.module";
import { Module } from "@nestjs/common";
import { CatalogModule } from "../catalog/catalog.module";
import { CmsController } from "./cms.controller";
import { CmsMediaStorageService } from "./cms-media-storage.service";
import { CmsService } from "./cms.service";
import { CmsScheduleWorker } from "./cms-schedule.worker";

@Module({
  imports: [AuthModule, CatalogModule],
  controllers: [CmsController],
  providers: [CmsService, CmsMediaStorageService, CmsScheduleWorker],
})
export class CmsModule {}
