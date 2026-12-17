import { IsIn, IsNumber, IsOptional, IsString, Length, Matches, Max, MaxLength, Min } from "class-validator";
import { WEB_VITAL_METRICS, type WebVitalMetric } from "../analytics-input";

/** Storefront path without query, hash, whitespace or protocol-relative form. */
const PATH_PATTERN = /^\/(?!\/)[^\s?#]*$/;

export class CollectPageViewDto {
  @IsString()
  @Length(1, 200)
  @Matches(PATH_PATTERN, { message: "path must be a storefront path without a query string." })
  path!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  referrerHost?: string;
}

export class CollectWebVitalDto {
  @IsString()
  @Length(1, 200)
  @Matches(PATH_PATTERN, { message: "path must be a storefront path without a query string." })
  path!: string;

  @IsIn(WEB_VITAL_METRICS)
  metric!: WebVitalMetric;

  // Milliseconds for LCP/INP/TTFB/FCP, unitless score for CLS. Bounded so a
  // malformed client cannot poison the average.
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(600000)
  value!: number;
}
