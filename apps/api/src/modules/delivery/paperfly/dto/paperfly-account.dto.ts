import { IsBoolean, IsOptional, IsString, Length } from "class-validator";

/**
 * Admin bodies for the central Paperfly account. Credentials are accepted on
 * create and on credential rotation; no route ever returns them.
 */
export class CreatePaperflyCentralAccountDto {
  @IsString() @Length(2, 80)
  name!: string;

  @IsOptional() @IsBoolean()
  isDefault?: boolean;

  @IsString() @Length(2, 200)
  PAPERFLY_USERNAME!: string;

  @IsString() @Length(4, 400)
  PAPERFLY_PASSWORD!: string;

  @IsString() @Length(8, 400)
  PAPERFLY_API_KEY!: string;
}

export class UpdatePaperflyCentralAccountDto {
  @IsOptional() @IsString() @Length(2, 80)
  name?: string;

  @IsOptional() @IsBoolean()
  isActive?: boolean;

  @IsOptional() @IsBoolean()
  isDefault?: boolean;

  /** All three together rotate the stored credentials (audited). */
  @IsOptional() @IsString() @Length(2, 200)
  PAPERFLY_USERNAME?: string;

  @IsOptional() @IsString() @Length(4, 400)
  PAPERFLY_PASSWORD?: string;

  @IsOptional() @IsString() @Length(8, 400)
  PAPERFLY_API_KEY?: string;
}
