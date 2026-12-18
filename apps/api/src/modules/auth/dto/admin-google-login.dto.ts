import { IsString, MaxLength, MinLength } from "class-validator";

/** Google ID token (credential JWT) returned by Google Identity Services. */
export class AdminGoogleLoginDto {
  @IsString()
  @MinLength(20)
  @MaxLength(4096)
  credential!: string;
}
