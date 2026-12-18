import { IsString, Length } from "class-validator";

export class GoogleOneTapDto {
  /** The ID token (JWT) handed to the browser by Google One Tap. */
  @IsString()
  @Length(100, 6000)
  credential!: string;
}
