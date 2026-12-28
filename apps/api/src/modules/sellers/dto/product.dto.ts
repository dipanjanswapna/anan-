import { Type } from "class-transformer";
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";

export const PRODUCT_STATUSES = ["DRAFT", "PENDING_APPROVAL", "APPROVED", "CHANGES_REQUESTED", "REJECTED", "SUSPENDED", "ARCHIVED"] as const;
export const PRODUCT_TYPES = ["SIMPLE", "VARIABLE", "DIGITAL", "PHYSICAL", "BUNDLE", "GROUPED"] as const;
export const PRODUCT_VISIBILITIES = ["PUBLIC", "HIDDEN"] as const;

export class SellerProductQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsIn(PRODUCT_STATUSES)
  status?: (typeof PRODUCT_STATUSES)[number];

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
  limit = 20;
}

/** One sellable colour × size combination. The SKU/barcode are optional at the
 * API boundary because the server generates them when the seller leaves them
 * blank; supplied values are still validated for uniqueness. */
export class ProductVariantInputDto {
  @IsString()
  @Length(1, 40)
  colorName!: string;

  @IsString()
  @Matches(/^#[0-9a-fA-F]{6}$/, { message: "Use a hex colour such as #1F3A5F." })
  colorHex!: string;

  @IsString()
  @Length(1, 20)
  size!: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  sku?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  barcode?: string;

  @IsOptional()
  @IsInt()
  @Min(100)
  @Max(1_000_000_000)
  pricePaisa?: number | null;

  @IsInt()
  @Min(0)
  @Max(1_000_000)
  stockOnHand!: number;
}

export class ProductAttributeValueInputDto {
  @IsString()
  @Length(1, 64)
  attributeId!: string;

  @IsString()
  @MaxLength(1000)
  value!: string;
}

export class CreateProductDto {
  @IsString()
  @Length(3, 160)
  nameEn!: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  nameBn?: string;

  @IsString()
  @Length(1, 64)
  categoryId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  brand?: string;

  @IsOptional()
  @IsString()
  @MaxLength(400)
  shortDescriptionEn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(400)
  shortDescriptionBn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  descriptionEn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  descriptionBn?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  tags?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(300)
  searchKeywords?: string;

  @IsOptional()
  @IsIn(PRODUCT_TYPES)
  productType?: (typeof PRODUCT_TYPES)[number];

  @IsOptional()
  @IsIn(PRODUCT_VISIBILITIES)
  visibility?: (typeof PRODUCT_VISIBILITIES)[number];

  @IsInt()
  @Min(100)
  @Max(1_000_000_000)
  pricePaisa!: number;

  @IsOptional()
  @IsInt()
  @Min(100)
  @Max(1_000_000_000)
  compareAtPricePaisa?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1_000_000_000)
  costPricePaisa?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  stockOnHand?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100_000)
  lowStockAlert?: number;

  @IsOptional()
  @IsBoolean()
  trackInventory?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  warehouse?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  weightGrams?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100_000)
  lengthMm?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100_000)
  widthMm?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100_000)
  heightMm?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  shippingClass?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  manufacturer?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  countryOfOrigin?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3650)
  warrantyDays?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(90)
  returnDays?: number | null;

  @IsOptional()
  @IsBoolean()
  returnEligible?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  videoUrl?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(70)
  seoTitle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(320)
  seoDescription?: string;

  /// [{ label, value }] specification rows; validated in the service.
  @IsOptional()
  @IsArray()
  attributes?: unknown[] | null;

  /// Admin-defined category fields. Validated against the selected category.
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProductAttributeValueInputDto)
  attributeValues?: ProductAttributeValueInputDto[];

  /// { unit, headers, rows:[{ size, cells }] }; validated in the service.
  @IsOptional()
  @IsObject()
  sizeChart?: Record<string, unknown> | null;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProductVariantInputDto)
  variants?: ProductVariantInputDto[];

  /// Workspace token for pictures uploaded before the draft was saved.
  @IsOptional()
  @IsString()
  @Length(8, 64)
  @Matches(/^[A-Za-z0-9_-]+$/)
  mediaToken?: string;
}

export class UpdateProductDto {
  @IsOptional()
  @IsString()
  @Length(3, 160)
  nameEn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  nameBn?: string;

  @IsOptional()
  @IsString()
  @Length(1, 64)
  categoryId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  brand?: string;

  @IsOptional()
  @IsString()
  @MaxLength(400)
  shortDescriptionEn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(400)
  shortDescriptionBn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  descriptionEn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  descriptionBn?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  tags?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(300)
  searchKeywords?: string;

  @IsOptional()
  @IsIn(PRODUCT_TYPES)
  productType?: (typeof PRODUCT_TYPES)[number];

  @IsOptional()
  @IsIn(PRODUCT_VISIBILITIES)
  visibility?: (typeof PRODUCT_VISIBILITIES)[number];

  @IsOptional()
  @IsInt()
  @Min(100)
  @Max(1_000_000_000)
  pricePaisa?: number;

  @IsOptional()
  @IsInt()
  @Min(100)
  @Max(1_000_000_000)
  compareAtPricePaisa?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1_000_000_000)
  costPricePaisa?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  stockOnHand?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100_000)
  lowStockAlert?: number;

  @IsOptional()
  @IsBoolean()
  trackInventory?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  warehouse?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  weightGrams?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100_000)
  lengthMm?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100_000)
  widthMm?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100_000)
  heightMm?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  shippingClass?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  manufacturer?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  countryOfOrigin?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3650)
  warrantyDays?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(90)
  returnDays?: number | null;

  @IsOptional()
  @IsBoolean()
  returnEligible?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  videoUrl?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(70)
  seoTitle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(320)
  seoDescription?: string;

  @IsOptional()
  @IsArray()
  attributes?: unknown[] | null;

  /// Admin-defined category fields. Sending this replaces the saved values.
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProductAttributeValueInputDto)
  attributeValues?: ProductAttributeValueInputDto[];

  @IsOptional()
  @IsObject()
  sizeChart?: Record<string, unknown> | null;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProductVariantInputDto)
  variants?: ProductVariantInputDto[];
}

/** Admin creates a listing on a seller's behalf; it starts as a draft unless the
 * Admin explicitly publishes it after reviewing the media. */
export class AdminCreateProductDto extends CreateProductDto {
  @IsString()
  @Length(1, 64)
  sellerId!: string;

  @IsOptional()
  @IsBoolean()
  publishNow?: boolean;
}

/** Bulk CSV import body. The byte/row bounds and per-row validation live in
 * product-bulk-csv.ts; this only caps the raw string at the API boundary. */
export class BulkImportProductsDto {
  @IsString()
  @Length(1, 300_000)
  csv!: string;
}

export const REVIEW_ACTIONS = ["APPROVE", "REQUEST_CHANGES", "REJECT", "SUSPEND", "RESTORE", "ARCHIVE"] as const;

export class ReviewProductDto {
  @IsIn(REVIEW_ACTIONS)
  action!: (typeof REVIEW_ACTIONS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ReviewProductItemDto)
  reviewItems?: ReviewProductItemDto[];
}

export class AssignReviewerDto {
  @IsString()
  @Length(1, 64)
  reviewerUserId!: string;

  @IsOptional()
  @IsIn(["NORMAL", "HIGH", "URGENT"])
  priority?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(30)
  dueInDays?: number;
}

export class ReviewProductItemDto {
  @IsString()
  @MaxLength(64)
  section!: string;

  @IsString()
  @MaxLength(64)
  field!: string;

  @IsString()
  @MaxLength(500)
  issue!: string;
}

export class AdminProductQueryDto extends SellerProductQueryDto {
  @IsOptional()
  @IsIn(PRODUCT_STATUSES)
  declare status?: (typeof PRODUCT_STATUSES)[number];

  @IsOptional()
  @IsString()
  @MaxLength(64)
  sellerId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  categoryId?: string;

  @IsOptional()
  @IsIn(["latest", "oldest", "price_asc", "price_desc"])
  sortBy?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  minPricePaisa?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  maxPricePaisa?: number;
}

export class CreateProductReviewDto {
  @IsInt()
  @Min(1)
  @Max(5)
  rating!: number;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  body?: string;
}

export const REVIEW_MODERATION_ACTIONS = ["HIDE", "PUBLISH"] as const;

export class ModerateReviewDto {
  @IsIn(REVIEW_MODERATION_ACTIONS)
  action!: (typeof REVIEW_MODERATION_ACTIONS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
