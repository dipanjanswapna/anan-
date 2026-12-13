import { IsString, Length, MaxLength } from "class-validator";

export class AdminMfaVerifyDto {
  @IsString()
  @Length(20, 200)
  challengeToken!: string;

  // Either a 6-digit TOTP/phone code or a recovery code (XXXX-XXXX).
  @IsString()
  @Length(6, 9)
  code!: string;
}
