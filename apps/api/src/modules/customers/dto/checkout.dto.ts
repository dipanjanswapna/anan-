import { IsIn, IsOptional, IsString, Length, Matches } from "class-validator";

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

  /**
   * COD (default), SSLCommerz hosted checkout, or a personal mobile money
   * number (bKash, Nagad, Rocket, uPay). The server decides the payable amount
   * from its own cart pricing; this only selects the payment path. A mobile
   * money method must be switched on by an Admin, which is checked server-side.
   */
  @IsOptional()
  @IsIn(["COD", "SSLCOMMERZ", "BKASH", "NAGAD", "ROCKET", "UPAY"], { message: "Choose a supported payment method." })
  paymentMethod?: "COD" | "SSLCOMMERZ" | "BKASH" | "NAGAD" | "ROCKET" | "UPAY";
}

/**
 * Preview request: the same address and promo the shopper selected, priced
 * server-side. It never carries an amount the browser calculated.
 */
export class CheckoutQuoteDto {
  @IsString()
  @Length(1, 64)
  @Matches(/^[A-Za-z0-9_-]+$/)
  addressId!: string;

  @IsOptional()
  @IsString()
  @Length(2, 40)
  @Matches(/^[A-Za-z0-9_-]+$/, { message: "A promo code may contain letters, numbers, hyphen and underscore." })
  promoCode?: string;
}
