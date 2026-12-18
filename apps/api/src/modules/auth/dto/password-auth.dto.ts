import { IsIn, IsOptional, IsString, Length, MaxLength, MinLength } from "class-validator";

export class SignupDto {
  @IsOptional()
  @IsString()
  @Length(2, 100)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(254)
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  password!: string;
}

export class PasswordLoginDto {
  /** Email address or mobile number. The server decides which one it is. */
  @IsString()
  @Length(3, 254)
  identifier!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  password!: string;

  /** Optional workspace hint. The server still re-checks the role on every request. */
  @IsOptional()
  @IsIn(["CUSTOMER", "SELLER", "ADMIN"])
  workspace?: "CUSTOMER" | "SELLER" | "ADMIN";
}

export class PasswordResetRequestDto {
  /** Email address or mobile number of the account. */
  @IsString()
  @Length(3, 254)
  identifier!: string;
}

export class PasswordResetDto {
  /** The same email address or mobile number used to ask for the code. */
  @IsString()
  @Length(3, 254)
  identifier!: string;

  @IsString()
  @Length(6, 6)
  code!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  newPassword!: string;
}

export class ChangePhoneDto {

  @IsString()
  @Length(5, 30)
  phone!: string;

  /** Required only when the account has a password; Google-only accounts omit it. */
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  password?: string;
}

export class AddEmailDto {
  @IsString()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  password!: string;
}

export class VerifyPhoneDto {
  @IsString()
  @Length(6, 6)
  code!: string;
}

export class VerifyEmailTokenDto {
  /** Signed token from the emailed link (five dot-separated parts). */
  @IsString()
  @Length(10, 512)
  token!: string;
}
