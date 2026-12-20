import { IsIn, IsInt, IsOptional, IsString, Length, Max, MaxLength, Min } from "class-validator";

export const PRODUCT_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"] as const;
export const MAX_PRODUCT_IMAGE_BYTES = 10 * 1024 * 1024;
/** A product can hold up to 20 pictures across its main gallery and colour galleries. */
export const MAX_PRODUCT_IMAGES = 20;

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

  @IsOptional()
  @IsString()
  @MaxLength(40)
  colorName?: string;
}

export class ReviewProductImageDto {
  @IsIn(["APPROVE", "REJECT"])
  action!: "APPROVE" | "REJECT";

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

/**
 * Media Studio controls. `primary` makes this the one default picture,
 * `alt` edits SEO alt text, `colour` assigns (or clears) the colour gallery,
 * and `move` swaps the picture with its neighbour.
 */
export class UpdateProductImageDto {
  @IsIn(["primary", "alt", "colour", "move"])
  action!: "primary" | "alt" | "colour" | "move";

  @IsOptional()
  @IsString()
  @Length(1, 180)
  altText?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  colorName?: string | null;

  @IsOptional()
  @IsIn(["up", "down"])
  direction?: "up" | "down";
}
