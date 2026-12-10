import { IsIn, IsOptional, IsString, MaxLength } from "class-validator";

export class CodDecisionDto {
  @IsIn(["CONFIRM", "DECLINE"])
  decision!: "CONFIRM" | "DECLINE";

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
