import { IsOptional, IsString, Length, Matches } from "class-validator";

export class CheckoutDto {
  @IsString()
  @Length(8, 100)
  @Matches(/^[A-Za-z0-9_-]+$/)
  idempotencyKey!: string;

  @IsString()
  @Length(1, 64)
  @Matches(/^[A-Za-z0-9_-]+$/)
  addressId!: string;

  /** Optional promo code; the server prices the cart and never trusts an amount. */
  @IsOptional()
  @IsString()
  @Length(2, 40)
  @Matches(/^[A-Za-z0-9_-]+$/, { message: "A promo code may contain letters, numbers, hyphen and underscore." })
  promoCode?: string;
}
