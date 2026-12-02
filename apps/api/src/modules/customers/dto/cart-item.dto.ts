import { IsInt, IsOptional, IsString, Length, Max, Min } from "class-validator";

export class CartItemDto {
  @IsInt()
  @Min(1)
  @Max(99)
  quantity!: number;

  /** Selected colour/size variant. Required for a product that has variants. */
  @IsOptional()
  @IsString()
  @Length(1, 40)
  variantId?: string;
}
