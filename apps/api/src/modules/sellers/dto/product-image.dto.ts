import { IsIn, IsInt, IsOptional, IsString, Length, Max, MaxLength, Min } from "class-validator";

export const PRODUCT_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"] as const;
export const MAX_PRODUCT_IMAGE_BYTES = 10 * 1024 * 1024;

export class PrepareProductImageDto {
  @IsIn(PRODUCT_IMAGE_TYPES)
  contentType!: (typeof PRODUCT_IMAGE_TYPES)[number];

  @IsInt()
  @Min(1)
  @Max(MAX_PRODUCT_IMAGE_BYTES)
  sizeBytes!: number;

  @IsString()
  @Length(1, 180)
  altText!: string;
}

export class CompleteProductImageDto extends PrepareProductImageDto {
  @IsString()
  @Length(1, 400)
  storageKey!: string;
}

/** Local media driver: the browser sends the (already downscaled) image bytes.
 * The 12 MB ceiling leaves room for base64 overhead around a 10 MB file. */
export class DirectProductImageDto {
  @IsIn(PRODUCT_IMAGE_TYPES)
  contentType!: (typeof PRODUCT_IMAGE_TYPES)[number];

  @IsString()
  @Length(1, 180)
  altText!: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  colorName?: string;

  @IsString()
  @Length(16, 16_000_000)
  dataBase64!: string;
}

export class ReviewProductImageDto {
  @IsIn(["APPROVE", "REJECT"])
  action!: "APPROVE" | "REJECT";

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}
