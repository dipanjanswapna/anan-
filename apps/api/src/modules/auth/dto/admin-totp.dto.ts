import { IsOptional, IsString, Length, MaxLength, MinLength } from "class-validator";

/** Start (or restart) TOTP enrolment. The password proves it is the owner. */
export class AdminTotpBeginDto {
  /** Not needed for Google-only accounts; required when the account has a password. */
  @IsOptional()
  @IsString()
  @MaxLength(256)
  password?: string;
}

/** Confirm enrolment with the first authenticator code. */
export class AdminTotpConfirmDto {
  @IsOptional()
  @IsString()
  @MaxLength(256)
  password?: string;

  @IsString()
  @Length(6, 6)
  code!: string;
}

/** First-time TOTP setup started from the login screen (no session yet). */
export class AdminTotpSetupBeginDto {
  @IsString()
  @MinLength(20)
  @MaxLength(200)
  setupToken!: string;

  /** Required for password setup; omitted/empty for a Google-verified setup token. */
  @IsOptional()
  @IsString()
  @MaxLength(256)
  password?: string;
}

/** Confirm first-time TOTP setup and receive the first admin session. */
export class AdminTotpSetupConfirmDto {
  @IsString()
  @MinLength(20)
  @MaxLength(200)
  setupToken!: string;

  @IsOptional()
  @IsString()
  @MaxLength(256)
  password?: string;

  @IsString()
  @Length(6, 6)
  code!: string;
}

/** Turn TOTP off, or regenerate recovery codes. Code may be a TOTP code or
 * (for disable) an unused recovery code. */
export class AdminTotpCodeDto {
  @IsOptional()
  @IsString()
  @MaxLength(256)
  password?: string;

  @IsString()
  @Length(6, 9)
  code!: string;
}
