import { IsOptional, IsString, Length, MaxLength } from "class-validator";

/** Start customer authenticator setup. Password is required when the account has one. */
export class CustomerTotpBeginDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  password?: string;
}

/** Confirm customer authenticator setup or turn 2FA off. */
export class CustomerTotpConfirmDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  password?: string;

  /** 6-digit authenticator code, or XXXX-XXXX recovery code when disabling. */
  @IsString()
  @Length(6, 9)
  code!: string;
}
