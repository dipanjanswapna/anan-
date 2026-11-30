import { IsIn, IsOptional, IsString, MaxLength } from "class-validator";

export const CUSTOMER_RETURN_REASONS = ["DAMAGED", "WRONG_ITEM", "MISSING_PARTS", "NOT_AS_DESCRIBED", "OTHER"] as const;

export class RequestReturnDto {
  @IsIn(CUSTOMER_RETURN_REASONS)
  reason!: (typeof CUSTOMER_RETURN_REASONS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(1500)
  details?: string;
}
