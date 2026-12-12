import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";

export const DISCOUNT_CHANNELS = ["PHYSICAL", "DIGITAL", "ALL"] as const;
export const DISCOUNT_VALUE_TYPES = ["PERCENT", "FIXED", "FIXED_PRICE", "BUY_X_GET_Y"] as const;
export const DISCOUNT_APPLY_BASES = ["ACTUAL", "DISCOUNTED"] as const;
export const COUPON_PAYMENT_METHODS = ["COD", "SSLCOMMERZ", "BKASH", "BKASH_MERCHANT", "NAGAD", "ROCKET", "UPAY"] as const;
export const DISCOUNT_CAMPAIGN_STATUSES = ["DRAFT", "ACTIVE", "PAUSED", "EXPIRED"] as const;
export const DISCOUNT_ELIGIBILITY_KINDS = ["PRODUCT", "CATEGORY", "PLAN", "SELLER", "PRODUCT_TYPE", "DIGITAL_TYPE"] as const;
export const DISCOUNT_ELIGIBILITY_MODES = ["INCLUDE", "EXCLUDE"] as const;
export const DISCOUNT_RULE_TYPES = ["MIN_ORDER", "QUANTITY", "BUNDLE"] as const;
export const LOYALTY_TIERS = ["BRONZE", "SILVER", "GOLD", "PLATINUM"] as const;
export const REDEMPTION_STATUSES = ["RESERVED", "REDEEMED", "RELEASED"] as const;

export class DiscountEligibilityDto {
  @IsIn(DISCOUNT_ELIGIBILITY_KINDS)
  kind!: (typeof DISCOUNT_ELIGIBILITY_KINDS)[number];

  @IsString()
  @Length(1, 64)
  targetId!: string;

  @IsOptional()
  @IsIn(DISCOUNT_ELIGIBILITY_MODES)
  mode?: (typeof DISCOUNT_ELIGIBILITY_MODES)[number];
}

export class DiscountRuleDto {
  @IsIn(DISCOUNT_RULE_TYPES)
  type!: (typeof DISCOUNT_RULE_TYPES)[number];

  @IsInt()
  @Min(0)
  @Max(100_000_000)
  threshold!: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(80, { each: true })
  targets?: string[];
}

export class GeneratePromoCodesDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(500)
  count?: number;

  @IsOptional()
  @IsInt()
  @Min(4)
  @Max(24)
  length?: number;

  /** A single exact code to add instead of a generated batch. */
  @IsOptional()
  @IsString()
  @Length(3, 32)
  @Matches(/^[A-Za-z0-9_-]+$/, { message: "A promo code may contain letters, numbers, hyphen and underscore." })
  code?: string;

  @IsOptional()
  @IsString()
  @Length(0, 12)
  @Matches(/^[A-Za-z0-9]*$/, { message: "A prefix may contain letters and numbers only." })
  prefix?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100_000)
  totalUsageLimit?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  perCustomerLimit?: number;
}

export class CreateCampaignDto {
  @IsString()
  @Length(2, 120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsIn(DISCOUNT_CHANNELS)
  channel?: (typeof DISCOUNT_CHANNELS)[number];

  @IsIn(DISCOUNT_VALUE_TYPES)
  kind!: (typeof DISCOUNT_VALUE_TYPES)[number];

  /** Percent (1–100) for PERCENT; paisa for FIXED and FIXED_PRICE. Ignored for BUY_X_GET_Y. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  value?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  buyQuantity?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  getQuantity?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  getDiscountPercent?: number;

  /** Percent off the delivery fee (0–100). 0 = product discount only. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  shippingDiscountPercent?: number;

  /** Cap on the shipping discount, in paisa. Null/omitted = no cap. */
  @IsOptional()
  @IsInt()
  @Min(0)
  maxShippingDiscountPaisa?: number | null;

  @IsOptional()
  @IsIn(DISCOUNT_APPLY_BASES)
  applyDiscountTo?: (typeof DISCOUNT_APPLY_BASES)[number];

  /** Only these customer emails may use the coupon (empty = everyone). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @MaxLength(254, { each: true })
  eligibleEmails?: string[];
  /** Only these customer phone numbers (with country code) may use it. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @MaxLength(32, { each: true })
  eligiblePhones?: string[];

  /** Only these payment methods may use the coupon (empty = all). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(6)
  @IsIn(COUPON_PAYMENT_METHODS, { each: true })
  paymentMethods?: string[];

  @IsOptional()
  @IsBoolean()
  firstOrderOnly?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  maxDiscountPaisa?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  minOrderPaisa?: number;

  /** Minimum quantity of eligible items required. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  minQuantity?: number;

  @IsOptional()
  @IsInt()
  @Min(-100)
  @Max(100)
  priority?: number;

  @IsOptional()
  @IsBoolean()
  stackable?: boolean;
  @IsOptional()
  @IsBoolean()
  combineWithProductDiscounts?: boolean;

  @IsOptional()
  @IsBoolean()
  combineWithOrderDiscounts?: boolean;

  @IsOptional()
  @IsBoolean()
  combineWithShippingDiscounts?: boolean;

  @IsOptional()
  @IsBoolean()
  autoApply?: boolean;

  @IsOptional()
  @IsBoolean()
  walletVisible?: boolean;

  @IsOptional()
  @IsBoolean()
  newCustomersOnly?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(4)
  @IsIn(LOYALTY_TIERS, { each: true })
  loyaltyTiers?: (typeof LOYALTY_TIERS)[number][];

  @IsOptional()
  @IsIn(DISCOUNT_CAMPAIGN_STATUSES)
  status?: (typeof DISCOUNT_CAMPAIGN_STATUSES)[number];

  @IsOptional()
  @IsString()
  startsAt?: string;

  @IsOptional()
  @IsString()
  endsAt?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  totalUsageLimit?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  perCustomerLimit?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  discountBudgetPaisa?: number;

  @IsOptional()
  @IsBoolean()
  restoreOnRefund?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  terms?: string;

  /** Free-form campaign labels for filtering. No pricing effect. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  tags?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => DiscountEligibilityDto)
  eligibility?: DiscountEligibilityDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => DiscountRuleDto)
  rules?: DiscountRuleDto[];

  /** Optionally create the first batch of codes together with the campaign. */
  @IsOptional()
  @ValidateNested()
  @Type(() => GeneratePromoCodesDto)
  codes?: GeneratePromoCodesDto;
}

export class UpdateCampaignDto {
  @IsOptional()
  @IsString()
  @Length(2, 120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsIn(DISCOUNT_CHANNELS)
  channel?: (typeof DISCOUNT_CHANNELS)[number];

  @IsOptional()
  @IsIn(DISCOUNT_VALUE_TYPES)
  kind?: (typeof DISCOUNT_VALUE_TYPES)[number];

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  value?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  buyQuantity?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  getQuantity?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  getDiscountPercent?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  shippingDiscountPercent?: number;

  /** Cap on the shipping discount, in paisa. Null/omitted = no cap. */
  @IsOptional()
  @IsInt()
  @Min(0)
  maxShippingDiscountPaisa?: number | null;

  @IsOptional()
  @IsIn(DISCOUNT_APPLY_BASES)
  applyDiscountTo?: (typeof DISCOUNT_APPLY_BASES)[number];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @MaxLength(254, { each: true })
  eligibleEmails?: string[];
  /** Only these customer phone numbers (with country code) may use it. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @MaxLength(32, { each: true })
  eligiblePhones?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(6)
  @IsIn(COUPON_PAYMENT_METHODS, { each: true })
  paymentMethods?: string[];

  @IsOptional()
  @IsBoolean()
  firstOrderOnly?: boolean;

  /** `null` clears a cap or budget. */
  @IsOptional()
  maxDiscountPaisa?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  minOrderPaisa?: number;

  /** Minimum quantity of eligible items required. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  minQuantity?: number;

  @IsOptional()
  @IsInt()
  @Min(-100)
  @Max(100)
  priority?: number;

  @IsOptional()
  @IsBoolean()
  stackable?: boolean;
  @IsOptional()
  @IsBoolean()
  combineWithProductDiscounts?: boolean;

  @IsOptional()
  @IsBoolean()
  combineWithOrderDiscounts?: boolean;

  @IsOptional()
  @IsBoolean()
  combineWithShippingDiscounts?: boolean;

  @IsOptional()
  @IsBoolean()
  autoApply?: boolean;

  @IsOptional()
  @IsBoolean()
  walletVisible?: boolean;

  @IsOptional()
  @IsBoolean()
  newCustomersOnly?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(4)
  @IsIn(LOYALTY_TIERS, { each: true })
  loyaltyTiers?: (typeof LOYALTY_TIERS)[number][];

  @IsOptional()
  @IsIn(DISCOUNT_CAMPAIGN_STATUSES)
  status?: (typeof DISCOUNT_CAMPAIGN_STATUSES)[number];

  @IsOptional()
  startsAt?: string | null;

  @IsOptional()
  endsAt?: string | null;

  @IsOptional()
  totalUsageLimit?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  perCustomerLimit?: number;

  @IsOptional()
  discountBudgetPaisa?: number | null;

  @IsOptional()
  @IsBoolean()
  restoreOnRefund?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  terms?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  tags?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => DiscountEligibilityDto)
  eligibility?: DiscountEligibilityDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => DiscountRuleDto)
  rules?: DiscountRuleDto[];
}

export class SellerCouponDto {
  @IsString()
  @Length(2, 120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsIn(["PERCENT", "FIXED", "FIXED_PRICE", "BUY_X_GET_Y"])
  kind!: string;

  /** Percent for PERCENT; paisa for FIXED / FIXED_PRICE. Ignored for BUY_X_GET_Y. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  value?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  buyQuantity?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  getQuantity?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  getDiscountPercent?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  shippingDiscountPercent?: number;

  /** Cap on the shipping discount, in paisa. Null/omitted = no cap. */
  @IsOptional()
  @IsInt()
  @Min(0)
  maxShippingDiscountPaisa?: number | null;

  @IsOptional()
  @IsIn(DISCOUNT_APPLY_BASES)
  applyDiscountTo?: (typeof DISCOUNT_APPLY_BASES)[number];

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  minOrderPaisa?: number;

  /** Minimum quantity of eligible items required. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  minQuantity?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  maxDiscountPaisa?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  totalUsageLimit?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  perCustomerLimit?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @MaxLength(254, { each: true })
  eligibleEmails?: string[];
  /** Only these customer phone numbers (with country code) may use it. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @MaxLength(32, { each: true })
  eligiblePhones?: string[];

  @IsOptional()
  @IsBoolean()
  firstOrderOnly?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  tags?: string[];

  @IsOptional()
  @IsBoolean()
  stackable?: boolean;
  @IsOptional()
  @IsBoolean()
  combineWithProductDiscounts?: boolean;

  @IsOptional()
  @IsBoolean()
  combineWithOrderDiscounts?: boolean;

  @IsOptional()
  @IsBoolean()
  combineWithShippingDiscounts?: boolean;

  @IsOptional()
  @IsBoolean()
  walletVisible?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  startsAt?: string | null;

  @IsOptional()
  endsAt?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @Length(1, 64, { each: true })
  categoryIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @Length(1, 64, { each: true })
  productIds?: string[];

  /** One exact code to create with the coupon, or omit to generate one. */
  @IsOptional()
  @IsString()
  @Length(3, 32)
  @Matches(/^[A-Za-z0-9_-]+$/, { message: "A coupon code may contain letters, numbers, hyphen and underscore." })
  code?: string;

  @IsOptional()
  @IsString()
  @Length(0, 12)
  @Matches(/^[A-Za-z0-9]*$/, { message: "A prefix may contain letters and numbers only." })
  prefix?: string;

  @IsOptional()
  @IsInt()
  @Min(4)
  @Max(24)
  codeLength?: number;
}

export class UpdateSellerCouponDto {
  @IsOptional()
  @IsString()
  @Length(2, 120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsIn(["PERCENT", "FIXED", "FIXED_PRICE", "BUY_X_GET_Y"])
  kind?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  value?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  buyQuantity?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  getQuantity?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  getDiscountPercent?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  shippingDiscountPercent?: number;

  /** Cap on the shipping discount, in paisa. Null/omitted = no cap. */
  @IsOptional()
  @IsInt()
  @Min(0)
  maxShippingDiscountPaisa?: number | null;

  @IsOptional()
  @IsIn(DISCOUNT_APPLY_BASES)
  applyDiscountTo?: (typeof DISCOUNT_APPLY_BASES)[number];

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  minOrderPaisa?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  minQuantity?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  maxDiscountPaisa?: number;

  @IsOptional()
  totalUsageLimit?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  perCustomerLimit?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @MaxLength(254, { each: true })
  eligibleEmails?: string[];
  /** Only these customer phone numbers (with country code) may use it. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @MaxLength(32, { each: true })
  eligiblePhones?: string[];

  @IsOptional()
  @IsBoolean()
  firstOrderOnly?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  tags?: string[];

  @IsOptional()
  @IsBoolean()
  stackable?: boolean;
  @IsOptional()
  @IsBoolean()
  combineWithProductDiscounts?: boolean;

  @IsOptional()
  @IsBoolean()
  combineWithOrderDiscounts?: boolean;

  @IsOptional()
  @IsBoolean()
  combineWithShippingDiscounts?: boolean;

  @IsOptional()
  @IsBoolean()
  walletVisible?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  startsAt?: string | null;

  @IsOptional()
  endsAt?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @Length(1, 64, { each: true })
  categoryIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @Length(1, 64, { each: true })
  productIds?: string[];
}

export class SetCampaignStatusDto {
  @IsIn(DISCOUNT_CAMPAIGN_STATUSES)
  status!: (typeof DISCOUNT_CAMPAIGN_STATUSES)[number];
}

export class QuoteItemDto {
  @IsString()
  @Length(1, 64)
  planId!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10)
  quantity?: number;
}

export class QuoteDto {
  @IsIn(["PHYSICAL", "DIGITAL"])
  channel!: "PHYSICAL" | "DIGITAL";

  @IsOptional()
  @IsString()
  @Length(2, 40)
  promoCode?: string;

  /** Digital quotes name their plans; physical quotes always use the live cart. */
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => QuoteItemDto)
  items?: QuoteItemDto[];
}

export class CollectCouponDto {
  @IsString()
  @Length(2, 40)
  @Matches(/^[A-Za-z0-9_-]+$/)
  code!: string;
}

export class RedemptionQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  campaignId?: string;

  @IsOptional()
  @IsIn(REDEMPTION_STATUSES)
  status?: (typeof REDEMPTION_STATUSES)[number];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;
}
