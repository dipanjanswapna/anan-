import { IsEmail, IsOptional, IsPhoneNumber, IsString, Length, MaxLength, MinLength } from "class-validator";

export class CreateSellerApplicationDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  contactName!: string;

  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsOptional()
  @IsPhoneNumber("BD")
  phone?: string;

  /** The 6-digit code sent to `phone`. Required only when SMS OTP verification is enabled. */
  @IsOptional()
  @IsString()
  @Length(6, 6)
  code?: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  storeName!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(80)
  businessType!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  businessCategorySlug?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  message?: string;

  /** Password the seller will use to sign in after ANAN approves the application. */
  @IsString()
  @Length(12, 200)
  password!: string;
}
