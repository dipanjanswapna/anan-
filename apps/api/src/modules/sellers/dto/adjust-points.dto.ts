import { IsInt, IsString, Max, MaxLength, Min, MinLength } from "class-validator";

export class AdjustPointsDto {
  /** Positive credits points, negative deducts them. Zero is refused. */
  @IsInt()
  @Min(-1_000_000)
  @Max(1_000_000)
  points!: number;

  @IsString()
  @MinLength(3)
  @MaxLength(200)
  reason!: string;
}
