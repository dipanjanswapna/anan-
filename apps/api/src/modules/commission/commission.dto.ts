import { IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";

/**
 * Commission is always basis points: 1000 = 10.00%. The 50% ceiling matches the
 * store form and stops a typo from taking a seller's whole margin.
 */
export class AdminCommissionRateDto {
  @IsInt()
  @Min(0)
  @Max(5000)
  rateBps!: number;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

export class AdminCommissionDefaultDto extends AdminCommissionRateDto {
  /** Also move every store that still sits on the old default. */
  @IsOptional()
  @IsBoolean()
  applyToStores?: boolean;
}
