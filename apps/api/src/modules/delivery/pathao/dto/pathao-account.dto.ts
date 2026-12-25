import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Length, Matches, Min } from "class-validator";

/**
 * Admin bodies for the central Pathao account.
 *
 * Credentials are four separate fields, all required on create, and each one is
 * length-bounded. Nothing here is returned by any route.
 */
export class CreatePathaoCentralAccountDto {
  @IsString() @Length(2, 80)
  name!: string;

  @IsOptional() @IsIn(["production", "sandbox"])
  environment?: string;

  @IsOptional() @IsBoolean()
  isDefault?: boolean;

  @IsString() @Length(1, 200)
  PATHAO_API_KEY!: string;

  @IsString() @Length(1, 200)
  PATHAO_API_SECRET!: string;

  @IsString() @Length(1, 200)
  PATHAO_USERNAME!: string;

  @IsString() @Length(1, 200)
  PATHAO_PASSWORD!: string;
}

export class UpdatePathaoCentralAccountDto {
  @IsOptional() @IsString() @Length(2, 80)
  name?: string;

  @IsOptional() @IsIn(["production", "sandbox"])
  environment?: string;

  @IsOptional() @IsBoolean()
  isActive?: boolean;

  @IsOptional() @IsBoolean()
  isDefault?: boolean;
}

/** Store names from the provider are free text; only length is enforced. */
export class CreatePathaoStoreDto {
  @IsString() @Length(3, 50)
  name!: string;

  @IsString() @Length(3, 50)
  contactName!: string;

  @Matches(/^01\d{9}$/, { message: "Enter an 11-digit Bangladeshi mobile number, for example 01700000000." })
  contactNumber!: string;

  @IsOptional() @Matches(/^01\d{9}$/, { message: "Enter an 11-digit Bangladeshi mobile number." })
  secondaryContact?: string;

  @IsOptional() @Matches(/^01\d{9}$/, { message: "Enter an 11-digit Bangladeshi mobile number." })
  otpNumber?: string;

  @IsString() @Length(15, 120)
  address!: string;

  @IsInt() @Min(1)
  cityId!: number;

  @IsInt() @Min(1)
  zoneId!: number;

  @IsInt() @Min(1)
  areaId!: number;

  @IsOptional() @IsBoolean()
  isDefaultStore?: boolean;

  @IsOptional() @IsBoolean()
  syncAfterSubmit?: boolean;
}
