import { IsString, Length, MaxLength } from "class-validator";

export class AdminMfaVerifyDto {
  @IsString()
  @Length(20, 200)
  challengeToken!: string;

  @IsString()
  @Length(6, 6)
  code!: string;
}
