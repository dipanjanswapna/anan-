import { IsBoolean, IsOptional, IsString, Length } from "class-validator";

/** Admin bodies for the central Steadfast account. Key values are never returned. */
export class CreateSteadfastCentralAccountDto {
  @IsString() @Length(2, 80)
  name!: string;

  @IsOptional() @IsBoolean()
  isDefault?: boolean;

  @IsString() @Length(1, 200)
  STEADFAST_API_KEY!: string;

  @IsString() @Length(1, 200)
  STEADFAST_API_SECRET!: string;
}

export class UpdateSteadfastCentralAccountDto {
  @IsOptional() @IsString() @Length(2, 80)
  name?: string;

  @IsOptional() @IsBoolean()
  isActive?: boolean;

  @IsOptional() @IsBoolean()
  isDefault?: boolean;

  @IsOptional() @IsString() @Length(1, 200)
  STEADFAST_API_KEY?: string;

  @IsOptional() @IsString() @Length(1, 200)
  STEADFAST_API_SECRET?: string;
}
