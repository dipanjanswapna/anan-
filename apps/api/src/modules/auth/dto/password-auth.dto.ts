import { IsBoolean, IsIn, IsOptional, IsString, Length, MaxLength, MinLength } from "class-validator";

export class SignupDto {
  @IsOptional()
  @IsString()
  @Length(2, 100)
  name?: string;

  /** Customer sign-up is email-first; the verification link goes here. */
  @IsString()
  @MaxLength(254)
  email!: string;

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

  /** Cleared means a shorter 1-day session; default keeps the device for 30 days. */
  @IsOptional()
  @IsBoolean()
  rememberDevice?: boolean;
}

export class PasswordLoginMfaDto {
  @IsString()
  @Length(20, 200)
  challengeToken!: string;

  @IsString()
  @Length(6, 9)
  code!: string;
}

export class PasswordResetRequestDto {
  /** Registered email address of the account. Reset links go by email only. */
  @IsString()
  @Length(3, 254)
  email!: string;
}

export class PasswordResetDto {
  /** Raw token from the emailed reset link. Only its hash is stored server-side. */
  @IsString()
  @Length(20, 200)
  token!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  newPassword!: string;
}

export class ValidatePasswordResetDto {
  @IsString()
  @Length(20, 200)
  token!: string;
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

export class ChangePasswordDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  currentPassword!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  newPassword!: string;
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

export class SetPasswordDto {
  /** New password for a Google-only account that has no password yet. */
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  newPassword!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  confirmPassword!: string;
}

export class VerifyEmailTokenDto {
  /** Signed token from the emailed link (five dot-separated parts). */
  @IsString()
  @Length(10, 512)
  token!: string;
}

