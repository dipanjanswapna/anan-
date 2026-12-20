import { Type } from "class-transformer";
import {
  IsArray,
  ArrayMinSize,
  ArrayMaxSize,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";

export const CATEGORY_ATTRIBUTE_TYPES = [
  "TEXT",
  "NUMBER",
  "DROPDOWN",
  "MULTI_SELECT",
  "BOOLEAN",
  "COLOR",
  "SIZE",
  "DATE",
] as const;

export class CreateCategoryDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  parentId?: string | null;

  @IsString()
  @Length(2, 80)
  nameEn!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  nameBn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: "A slug may use lowercase letters, numbers and single hyphens." })
  slug?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  descriptionEn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  descriptionBn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  imageUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  icon?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100000)
  sortOrder?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(70)
  seoTitle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(320)
  seoDescription?: string;
}

export class UpdateCategoryDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  parentId?: string | null;

  @IsOptional()
  @IsString()
  @Length(2, 80)
  nameEn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  nameBn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: "A slug may use lowercase letters, numbers and single hyphens." })
  slug?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  descriptionEn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  descriptionBn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  imageUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  icon?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100000)
  sortOrder?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(70)
  seoTitle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(320)
  seoDescription?: string;
}

export class MoveCategoryDto {
  @IsIn(["UP", "DOWN"])
  direction!: "UP" | "DOWN";
}

export class BulkCategoryActionDto {
  @IsIn(["activate", "deactivate", "archive"])
  action!: "activate" | "deactivate" | "archive";

  @IsArray()
  @IsString({ each: true })
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  ids!: string[];
}

export class ReorderCategoryDto {
  @IsArray()
  @IsString({ each: true })
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  ids!: string[];
}

export class CategoryAttributeOptionDto {
  @IsString()
  @Length(1, 80)
  value!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  labelEn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  labelBn?: string;
}

export class CreateCategoryAttributeDto {
  @IsString()
  @Length(1, 60)
  labelEn!: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  labelBn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: "An attribute key may use lowercase letters, numbers and single hyphens." })
  key?: string;

  @IsIn(CATEGORY_ATTRIBUTE_TYPES)
  type!: (typeof CATEGORY_ATTRIBUTE_TYPES)[number];

  @IsOptional()
  @IsBoolean()
  isRequired?: boolean;

  @IsOptional()
  @IsBoolean()
  isFilterable?: boolean;

  @IsOptional()
  @IsBoolean()
  isVisible?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100000)
  sortOrder?: number;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CategoryAttributeOptionDto)
  options?: CategoryAttributeOptionDto[];
}

export class UpdateCategoryAttributeDto {
  @IsOptional()
  @IsString()
  @Length(1, 60)
  labelEn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  labelBn?: string;

  @IsOptional()
  @IsIn(CATEGORY_ATTRIBUTE_TYPES)
  type?: (typeof CATEGORY_ATTRIBUTE_TYPES)[number];

  @IsOptional()
  @IsBoolean()
  isRequired?: boolean;

  @IsOptional()
  @IsBoolean()
  isFilterable?: boolean;

  @IsOptional()
  @IsBoolean()
  isVisible?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100000)
  sortOrder?: number;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CategoryAttributeOptionDto)
  options?: CategoryAttributeOptionDto[];
}
