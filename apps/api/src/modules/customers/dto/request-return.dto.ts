import { ArrayMinSize, IsArray, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from "class-validator";
import { Type } from "class-transformer";

export const CUSTOMER_RETURN_REASONS = ["DAMAGED", "WRONG_ITEM", "MISSING_PARTS", "NOT_AS_DESCRIBED", "OTHER"] as const;

export class RequestReturnItemDto {
  @IsString()
  @IsNotEmpty()
  orderItemId!: string;

  @IsInt()
  @Min(1)
  @Max(100000)
  quantity!: number;
}

export class RequestReturnDto {
  @IsIn(CUSTOMER_RETURN_REASONS)
  reason!: (typeof CUSTOMER_RETURN_REASONS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(1500)
  details?: string;

  /** Optional item-wise lines. When omitted the whole seller order is returned. */
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => RequestReturnItemDto)
  items?: RequestReturnItemDto[];
}
