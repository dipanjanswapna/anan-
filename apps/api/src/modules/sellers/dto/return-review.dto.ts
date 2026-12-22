import { IsBoolean, IsIn, IsOptional, IsString, Length, Matches, MaxLength } from "class-validator";

export const MANUAL_REFUND_METHODS = ["BKASH", "NAGAD", "ROCKET", "BANK_TRANSFER", "CASH", "WALLET"] as const;

export class ReviewSellerReturnDto {
  @IsIn(["APPROVED", "REJECTED"])
  decision!: "APPROVED" | "REJECTED";

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export const GATEWAY_REFUND_PROVIDERS = ["SSLCOMMERZ", "BKASH"] as const;

export class ReviewAdminReturnDto {
  @IsIn(["APPROVE", "REJECT", "UNDER_REVIEW", "ITEM_RECEIVED", "SCHEDULE_PICKUP", "MARK_PICKED_UP", "MARK_RETURNED", "INSPECT", "START_REFUND_PROCESSING", "REFUNDED", "GATEWAY_REFUND", "OPEN_DISPUTE", "RESOLVE_DISPUTE"])
  action!: "APPROVE" | "REJECT" | "UNDER_REVIEW" | "ITEM_RECEIVED" | "SCHEDULE_PICKUP" | "MARK_PICKED_UP" | "MARK_RETURNED" | "INSPECT" | "START_REFUND_PROCESSING" | "REFUNDED" | "GATEWAY_REFUND" | "OPEN_DISPUTE" | "RESOLVE_DISPUTE";

  @IsOptional()
  @IsString()
  @MaxLength(1500)
  notes?: string;

  @IsOptional()
  @IsString()
  @Length(4, 100)
  refundReference?: string;

  @IsOptional()
  @IsIn(MANUAL_REFUND_METHODS)
  refundMethod?: (typeof MANUAL_REFUND_METHODS)[number];

  @IsOptional()
  @Matches(/^\d+$/, { message: "Refund amount must be a positive paisa value." })
  @MaxLength(20)
  refundAmountPaisa?: string;

  @IsOptional()
  @IsBoolean()
  confirmManualRefund?: boolean;

  @IsOptional()
  @IsIn(GATEWAY_REFUND_PROVIDERS)
  refundProvider?: (typeof GATEWAY_REFUND_PROVIDERS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  inspectionNote?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  inspectionResult?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  disputeReason?: string;
}
