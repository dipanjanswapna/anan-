import { IsOptional, IsString, Length } from "class-validator";

export class GoogleOneTapDto {
  /** The ID token (JWT) handed to the browser by Google One Tap. */
  @IsString()
  @Length(100, 6000)
  credential!: string;

  /** Optional password used to prove ownership when linking Google to an existing password account. */
  @IsOptional()
  @IsString()
  @Length(1, 200)
  password?: string;

  /** Optional nonce sent to Google Identity Services; the backend verifies it matches the JWT claim. */
  @IsOptional()
  @IsString()
  @Length(1, 200)
  nonce?: string;
}
