import { IsEmail, IsOptional, IsPhoneNumber, IsString, Length, MaxLength, MinLength } from "class-validator";

export class CreateSellerApplicationDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  contactName!: string;

  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsPhoneNumber("BD")
  phone!: string;

  /** The 6-digit code sent to `phone`. The number must be verified first. */
  @IsString()
  @Length(6, 6)
  code!: string;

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
  @MaxLength(1000)
  message?: string;
}
