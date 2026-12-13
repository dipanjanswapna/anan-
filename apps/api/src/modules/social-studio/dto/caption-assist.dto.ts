import { ArrayMaxSize, IsArray, IsIn, IsOptional, IsString, MaxLength, MinLength } from "class-validator";

export class CaptionAssistDto {
  @IsString() @MinLength(3) @MaxLength(120) topic!: string;
  @IsOptional() @IsIn(["friendly", "short"]) tone?: "friendly" | "short";
  @IsOptional() @IsIn(["en", "bn"]) language?: "en" | "bn";
  @IsOptional() @IsArray() @ArrayMaxSize(3) @IsString({ each: true }) @MaxLength(40, { each: true }) categories?: string[];
}
