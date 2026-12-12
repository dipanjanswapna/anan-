import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";

export const DIGITAL_DELIVERY_MODES = ["CODE_POOL", "MANUAL", "PROVIDER_API", "INSTANT_DOWNLOAD"] as const;
export const DIGITAL_PRODUCT_STATUSES = ["DRAFT", "APPROVED", "SUSPENDED", "ARCHIVED"] as const;
export const DIGITAL_ORDER_STATUSES = [
  "PENDING_PAYMENT",
  "PAID",
  "QUEUED",
  "PROCESSING",
  "DELIVERED",
  "PARTIALLY_DELIVERED",
  "FAILED",
  "REQUIRES_REVIEW",
  "CANCELLED",
  "REFUND_PENDING",
  "REFUNDED",
] as const;
export const DIGITAL_INPUT_TYPES = ["text", "textarea", "number", "email", "select"] as const;

export class DigitalProductQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  type?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(48)
  limit = 20;
}

export class DigitalOrderQueryDto {
  @IsOptional()
  @IsIn(DIGITAL_ORDER_STATUSES)
  status?: (typeof DIGITAL_ORDER_STATUSES)[number];

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit = 20;
}

export class DigitalInputFieldDto {
  @IsString()
  @Matches(/^[a-zA-Z][a-zA-Z0-9_]{1,39}$/, { message: "Field key must be 2-40 latin characters, numbers or underscore." })
  key!: string;

  @IsString()
  @Length(1, 80)
  label!: string;

  @IsIn(DIGITAL_INPUT_TYPES)
  type!: (typeof DIGITAL_INPUT_TYPES)[number];

  @IsOptional()
  @IsBoolean()
  required?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(40)
  @IsString({ each: true })
  @MaxLength(80, { each: true })
  options?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(120)
  placeholder?: string;

  @IsOptional()
  @IsString()
  @MaxLength(240)
  help?: string;
}

export class CreateDigitalTypeDto {
  @IsString()
  @Matches(/^[A-Z][A-Z0-9_]{2,39}$/, { message: "Type code must be UPPER_SNAKE_CASE." })
  code!: string;

  @IsString()
  @Length(2, 80)
  nameEn!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  nameBn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsIn(DIGITAL_DELIVERY_MODES)
  defaultDeliveryMode!: (typeof DIGITAL_DELIVERY_MODES)[number];

  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => DigitalInputFieldDto)
  inputSchema!: DigitalInputFieldDto[];

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  sortOrder?: number;
}

export class UpdateDigitalTypeDto {
  @IsOptional()
  @IsString()
  @Length(2, 80)
  nameEn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  nameBn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsIn(DIGITAL_DELIVERY_MODES)
  defaultDeliveryMode?: (typeof DIGITAL_DELIVERY_MODES)[number];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => DigitalInputFieldDto)
  inputSchema?: DigitalInputFieldDto[];

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  sortOrder?: number;
}

export class DigitalPlanInputDto {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  id?: string;

  @IsString()
  @Length(1, 60)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  sku?: string;

  @Type(() => Number)
  @IsInt()
  @Min(100)
  pricePaisa!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  costPaisa?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3650)
  durationDays?: number;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  stockLabel?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  sortOrder?: number;
}

export class CreateDigitalProductDto {
  @IsString()
  @Length(1, 40)
  typeId!: string;

  @IsOptional()
  @IsString()
  @Length(1, 40)
  sellerId?: string;

  @IsString()
  @Length(2, 120)
  nameEn!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  nameBn?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9-]{3,90}$/, { message: "Slug must be lowercase letters, numbers and dashes." })
  slug?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  shortDescription?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3000)
  instructions?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3000)
  terms?: string;

  @IsIn(DIGITAL_DELIVERY_MODES)
  deliveryMode!: (typeof DIGITAL_DELIVERY_MODES)[number];

  @IsOptional()
  @IsString()
  @MaxLength(60)
  supplierKey?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  downloadUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  imageUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  region?: string;

  @IsOptional()
  @IsString()
  @MaxLength(70)
  seoTitle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(320)
  seoDescription?: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  pricePaisa!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  compareAtPricePaisa?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  costPaisa?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10080)
  slaMinutes?: number;

  @IsOptional()
  @IsBoolean()
  refundable?: boolean;

  @IsOptional()
  @IsIn(DIGITAL_PRODUCT_STATUSES)
  status?: (typeof DIGITAL_PRODUCT_STATUSES)[number];

  @IsOptional()
  @IsBoolean()
  featured?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  sortOrder?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => DigitalPlanInputDto)
  plans?: DigitalPlanInputDto[];
}

export class UpdateDigitalProductDto {
  @IsOptional()
  @IsString()
  @Length(1, 40)
  typeId?: string;

  @IsOptional()
  @IsString()
  @Length(1, 40)
  sellerId?: string;

  @IsOptional()
  @IsString()
  @Length(2, 120)
  nameEn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  nameBn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  shortDescription?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3000)
  instructions?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3000)
  terms?: string;

  @IsOptional()
  @IsIn(DIGITAL_DELIVERY_MODES)
  deliveryMode?: (typeof DIGITAL_DELIVERY_MODES)[number];

  @IsOptional()
  @IsString()
  @MaxLength(60)
  supplierKey?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  downloadUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  imageUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  region?: string;

  @IsOptional()
  @IsString()
  @MaxLength(70)
  seoTitle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(320)
  seoDescription?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  pricePaisa?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  compareAtPricePaisa?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  costPaisa?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10080)
  slaMinutes?: number;

  @IsOptional()
  @IsBoolean()
  refundable?: boolean;

  @IsOptional()
  @IsIn(DIGITAL_PRODUCT_STATUSES)
  status?: (typeof DIGITAL_PRODUCT_STATUSES)[number];

  @IsOptional()
  @IsBoolean()
  featured?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  sortOrder?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => DigitalPlanInputDto)
  plans?: DigitalPlanInputDto[];
}

export class DigitalOrderItemInputDto {
  @IsString()
  @Length(1, 40)
  planId!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10)
  quantity?: number;

  @IsOptional()
  @IsObject()
  input?: Record<string, unknown>;
}

export class CreateDigitalOrderDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => DigitalOrderItemInputDto)
  items!: DigitalOrderItemInputDto[];

  @IsString()
  @Length(8, 100)
  idempotencyKey!: string;

  @IsOptional()
  @IsIn(["MANUAL", "BKASH", "NAGAD", "SSLCOMMERZ", "WALLET"])
  paymentMethod?: "MANUAL" | "BKASH" | "NAGAD" | "SSLCOMMERZ" | "WALLET";

  /** Optional promo code. The server re-prices the cart; no amount is trusted. */
  @IsOptional()
  @IsString()
  @Length(2, 40)
  @Matches(/^[A-Za-z0-9_-]+$/, { message: "A promo code may contain letters, numbers, hyphen and underscore." })
  promoCode?: string;

  @IsOptional()
  @IsBoolean()
  autoRenew?: boolean;

  /** Explicit customer consent is required before a renewal can be charged. */
  @IsOptional()
  @IsBoolean()
  autoRenewConsent?: boolean;
}

export class DigitalSubscriptionQueryDto {
  @IsOptional()
  @IsIn(["ACTIVE", "EXPIRING", "CANCELLED", "EXPIRED"])
  status?: "ACTIVE" | "EXPIRING" | "CANCELLED" | "EXPIRED";
}

export class RenewDigitalSubscriptionDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  paymentReference?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class CancelDigitalSubscriptionDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class CreateDigitalSupplierDto {
  @IsString()
  @Matches(/^[a-zA-Z0-9_-]{2,40}$/)
  key!: string;

  @IsString()
  @Length(1, 100)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  kind?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  contactNote?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateDigitalSupplierDto {
  @IsOptional()
  @IsString()
  @Length(1, 100)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  kind?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  contactNote?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class MarkDigitalPaidDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  reference?: string;
}

export class DeliverDigitalItemDto {
  @IsString()
  @Length(1, 1000)
  note!: string;
}

export class DigitalRefundDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class AddDigitalCodesDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsString({ each: true })
  @Length(3, 300, { each: true })
  codes!: string[];

  @IsOptional()
  @IsString()
  @Length(1, 40)
  planId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  label?: string;
}
