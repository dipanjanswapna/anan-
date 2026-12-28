import { IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, Min } from "class-validator";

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
   * Loyalty points to spend on this order. Optional; the server checks the
   * balance and caps the value at the merchandise subtotal after promo
   * discounts, and never trusts a browser-calculated amount. Value:
   * 100 points = ৳1 (see LoyaltyService).
   */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  loyaltyPoints?: number;

  /**
   * COD (default), SSLCommerz hosted checkout, bKash merchant checkout
   * (BKASH_MERCHANT), or a personal mobile money number (bKash, Nagad,
   * Rocket, uPay). The server decides the payable amount from its own cart
   * pricing; this only selects the payment path. Personal methods must be
   * switched on by an Admin; the merchant method needs its env credentials.
   */
  @IsOptional()
  @IsIn(["COD", "SSLCOMMERZ", "BKASH", "BKASH_MERCHANT", "NAGAD", "ROCKET", "UPAY"], { message: "Choose a supported payment method." })
  paymentMethod?: "COD" | "SSLCOMMERZ" | "BKASH" | "BKASH_MERCHANT" | "NAGAD" | "ROCKET" | "UPAY";

  /**
   * Optional social sale attribution token (KI-042), minted by a
   * tagged-product click. Validated server-side inside the order
   * transaction; an invalid, expired or mismatched token records nothing
   * and never blocks the purchase.
   */
  @IsOptional()
  @IsString()
  @Length(10, 100)
  @Matches(/^[A-Za-z0-9_-]+$/)
  attributionToken?: string;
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

  /** Loyalty points to preview spending; server caps at the payable goods total. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  loyaltyPoints?: number;

  /** Chosen payment method so the COD fee in the quote matches checkout. */
  @IsOptional()
  @IsString()
  @Length(1, 40)
  @Matches(/^[A-Z_]+$/)
  paymentMethod?: string;
}
