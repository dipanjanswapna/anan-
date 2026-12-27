import { Type } from "class-transformer";
import { IsArray, IsIn, IsInt, IsOptional, IsString, MaxLength, Min, ValidateNested } from "class-validator";

export const CUSTOMER_RETURN_REASONS = ["DAMAGED", "WRONG_ITEM", "MISSING_PARTS", "NOT_AS_DESCRIBED", "OTHER"] as const;

export class RequestReturnItemDto {
  @IsString()
  orderItemId!: string;

  @IsInt()
  @Min(1)
  quantity!: number;
}

export class RequestReturnDto {
  @IsIn(CUSTOMER_RETURN_REASONS)
  reason!: (typeof CUSTOMER_RETURN_REASONS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(1500)
  details?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RequestReturnItemDto)
  items?: RequestReturnItemDto[];
}
