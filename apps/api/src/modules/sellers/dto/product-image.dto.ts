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

export class ReviewProductImageDto {
  @IsIn(["APPROVE", "REJECT"])
  action!: "APPROVE" | "REJECT";

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

/** Changes the default (primary) picture of a product. */
export class UpdateProductImageDto {
  @IsIn(["primary"])
  action!: "primary";
}
