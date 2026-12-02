import { IsString, Length, Matches } from "class-validator";

export class InitiatePaymentDto {
  @IsString()
  @Length(1, 64)
  @Matches(/^[A-Za-z0-9_-]+$/, { message: "A valid order reference is required." })
  orderId!: string;
}
