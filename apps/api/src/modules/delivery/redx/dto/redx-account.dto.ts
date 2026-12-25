import { IsBoolean, IsIn, IsOptional, IsString, Length } from "class-validator";

/**
 * Admin bodies for the central RedX account. The API access token is accepted
 * once on create; no route ever returns it.
 */
export class CreateRedxCentralAccountDto {
  @IsString() @Length(2, 80)
  name!: string;

  @IsOptional() @IsIn(["production", "sandbox"])
  environment?: string;

  @IsOptional() @IsBoolean()
  isDefault?: boolean;

  @IsString() @Length(20, 4000)
  REDX_API_KEY!: string;
}

export class UpdateRedxCentralAccountDto {
  @IsOptional() @IsString() @Length(2, 80)
  name?: string;

  @IsOptional() @IsIn(["production", "sandbox"])
  environment?: string;

  @IsOptional() @IsBoolean()
  isActive?: boolean;

  @IsOptional() @IsBoolean()
  isDefault?: boolean;
}
