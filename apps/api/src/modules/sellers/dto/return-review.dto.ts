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

export class ReviewAdminReturnDto {
  @IsIn(["APPROVE", "REJECT", "ITEM_RECEIVED", "REFUNDED"])
  action!: "APPROVE" | "REJECT" | "ITEM_RECEIVED" | "REFUNDED";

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
}
