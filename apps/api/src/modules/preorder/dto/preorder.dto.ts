import { Type } from "class-transformer";
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from "class-validator";

export const PREORDER_ADVANCE_TYPES = ["NONE", "PERCENT", "FIXED"] as const;
export const PREORDER_BALANCE_TIMINGS = ["ON_STOCK_ARRIVAL", "BEFORE_SHIPMENT", "ON_DELIVERY"] as const;
export const PREORDER_PAYMENT_METHODS = ["MANUAL_MFS", "BANK_TRANSFER", "GATEWAY"] as const;

export class PreOrderSettingsDto {
  @IsBoolean()
  enabled!: boolean;

  @IsOptional()
  @IsDateString()
  startAt?: string;

  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== "")
  @IsDateString()
  endAt?: string | null;

  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== "")
  @IsDateString()
  expectedStockArrival?: string | null;

  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== "")
  @IsDateString()
  expectedDeliveryFrom?: string | null;

  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== "")
  @IsDateString()
  expectedDeliveryTo?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000)
  minQuantity?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000)
  maxQuantity?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  targetQuantity?: number | null;

  @IsIn(PREORDER_ADVANCE_TYPES)
  advanceType!: (typeof PREORDER_ADVANCE_TYPES)[number];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  advancePercent?: number | null;

  /** Fixed advance per unit, in paisa. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  advancePaisa?: number | null;

  @IsOptional()
  @IsIn(PREORDER_BALANCE_TIMINGS)
  balanceDueTiming?: (typeof PREORDER_BALANCE_TIMINGS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  terms?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  allocationPolicy?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  cancellationPolicy?: string | null;
}

export class CreateReservationDto {
  @IsString()
  @MaxLength(64)
  productId!: string;

  /** Saved delivery address. The reservation becomes an order, so it needs one. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  addressId?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  quantity!: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class CancelReservationDto {
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

export class ConfirmStockDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  quantity!: number;
}

export class RecordAdvanceDto {
  /** Amount received, in paisa. */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000_000)
  amountPaisa!: number;

  @IsOptional()
  @IsIn(PREORDER_PAYMENT_METHODS)
  method?: (typeof PREORDER_PAYMENT_METHODS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(120)
  reference?: string;
}

export const DATE_CHANGE_ACTIONS = ["APPROVE", "REJECT"] as const;
export const REFUND_ACTIONS = ["APPROVE", "PAID", "REJECT"] as const;

export class DateChangeRequestDto {
  @IsDateString()
  proposedStartAt!: string;

  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== "")
  @IsDateString()
  proposedEndAt?: string | null;

  @IsString()
  @MaxLength(500)
  reason!: string;
}

export class ReviewChangeRequestDto {
  @IsIn(DATE_CHANGE_ACTIONS)
  action!: (typeof DATE_CHANGE_ACTIONS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class ReviewRefundDto {
  @IsIn(REFUND_ACTIONS)
  action!: (typeof REFUND_ACTIONS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(120)
  reference?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}
