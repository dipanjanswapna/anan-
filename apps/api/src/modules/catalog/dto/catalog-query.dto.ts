import { Type } from "class-transformer";
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";

export const CATALOG_SORTS = ["newest", "popular", "price_asc", "price_desc", "name_asc", "rating"] as const;
export type CatalogSort = (typeof CATALOG_SORTS)[number];

export const CATALOG_AVAILABILITY = ["all", "in_stock", "preorder"] as const;

export class CatalogQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  category?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  brand?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(48)
  limit = 12;

  @IsOptional()
  @IsIn(CATALOG_SORTS)
  sort?: CatalogSort;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  minPrice?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  maxPrice?: number;

  @IsOptional()
  @IsIn(["true", "false"])
  inStock?: "true" | "false";

  @IsOptional()
  @IsIn(["true", "false"])
  onSale?: "true" | "false";

  /** Minimum store rating, 1–5. Rated from published buyer reviews. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  sellerRating?: number;

  /** `preorder` shows only listings that are open for reservation. */
  @IsOptional()
  @IsIn(CATALOG_AVAILABILITY)
  availability?: (typeof CATALOG_AVAILABILITY)[number];

  /** JSON map of category attribute ID to selected values, e.g. {"attrId":["8GB"]}. */
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  attrs?: string;

  /**
   * Keyset page position from `pagination.nextCursor`. Use it instead of `page`
   * so a product added or removed between requests cannot repeat or skip a row.
   */
  @IsOptional()
  @IsString()
  @MaxLength(300)
  cursor?: string;

  /** Curated product IDs for CMS sections, comma separated. */
  @IsOptional()
  @IsString()
  @MaxLength(600)
  ids?: string;
}

export class SearchSuggestionsQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  q?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  limit = 6;
}
