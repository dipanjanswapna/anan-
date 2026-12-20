import { IsOptional, IsString, MaxLength } from "class-validator";

export class AdminStepUpBeginDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  password?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  code?: string;
}
