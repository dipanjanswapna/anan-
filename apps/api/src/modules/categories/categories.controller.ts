import { Body, Controller, Delete, Get, Headers, Param, Patch, Post } from "@nestjs/common";
import { CategoriesService } from "./categories.service";
import {
  BulkCategoryActionDto,
  CreateCategoryAttributeDto,
  CreateCategoryDto,
  MoveCategoryDto,
  ReorderCategoryDto,
  UpdateCategoryAttributeDto,
  UpdateCategoryDto,
} from "./dto/category.dto";

@Controller("admin/categories")
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get()
  overview(@Headers("authorization") authorization?: string) {
    return this.categories.overview(authorization);
  }

  @Get(":id/impact")
  impact(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.categories.impact(authorization, id);
  }

  @Get(":id/versions")
  versions(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.categories.versions(authorization, id);
  }

  @Post(":id/versions/:version/restore")
  restoreVersion(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Param("version") version: string,
  ) {
    return this.categories.restoreVersion(authorization, id, Number(version));
  }

  @Post("bulk")
  bulk(@Headers("authorization") authorization: string | undefined, @Body() input: BulkCategoryActionDto) {
    return this.categories.bulk(authorization, input);
  }

  @Post()
  create(@Headers("authorization") authorization: string | undefined, @Body() input: CreateCategoryDto) {
    return this.categories.create(authorization, input);
  }

  @Patch("reorder")
  reorder(
    @Headers("authorization") authorization: string | undefined,
    @Body() input: ReorderCategoryDto,
  ) {
    return this.categories.reorder(authorization, input);
  }

  @Patch(":id")
  update(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: UpdateCategoryDto,
  ) {
    return this.categories.update(authorization, id, input);
  }

  @Post(":id/archive")
  archive(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.categories.archive(authorization, id);
  }

  @Post(":id/restore")
  restore(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.categories.restore(authorization, id);
  }

  @Post(":id/move")
  move(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: MoveCategoryDto,
  ) {
    return this.categories.move(authorization, id, input.direction);
  }

  @Delete(":id")
  remove(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.categories.remove(authorization, id);
  }

  @Post(":id/attributes")
  createAttribute(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: CreateCategoryAttributeDto,
  ) {
    return this.categories.createAttribute(authorization, id, input);
  }

  @Patch("attributes/:attributeId")
  updateAttribute(
    @Headers("authorization") authorization: string | undefined,
    @Param("attributeId") attributeId: string,
    @Body() input: UpdateCategoryAttributeDto,
  ) {
    return this.categories.updateAttribute(authorization, attributeId, input);
  }

  @Delete("attributes/:attributeId")
  removeAttribute(@Headers("authorization") authorization: string | undefined, @Param("attributeId") attributeId: string) {
    return this.categories.removeAttribute(authorization, attributeId);
  }
}
