import { Module } from "@nestjs/common";
import { CatalogModule } from "../catalog/catalog.module";
import { CmsController } from "./cms.controller";
import { CmsMediaStorageService } from "./cms-media-storage.service";
import { CmsService } from "./cms.service";

@Module({
  imports: [CatalogModule],
  controllers: [CmsController],
  providers: [CmsService, CmsMediaStorageService],
})
export class CmsModule {}
