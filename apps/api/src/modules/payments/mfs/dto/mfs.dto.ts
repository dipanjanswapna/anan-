import { IsBoolean, IsIn, IsOptional, IsString, Length, Matches } from "class-validator";

const PLATFORMS = ["BKASH", "NAGAD", "ROCKET", "UPAY"] as const;

export class SubmitMfsPaymentDto {
  @IsString()
  @Length(1, 64)
  @Matches(/^[A-Za-z0-9_-]+$/, { message: "A valid order reference is required." })
  orderId!: string;

  @IsIn(PLATFORMS, { message: "Choose a supported mobile money platform." })
  platform!: string;

  @IsString()
  @Length(11, 20)
  @Matches(/^[0-9+\-\s]+$/, { message: "Enter the number that sent the money." })
  senderNumber!: string;

  @IsString()
  @Length(6, 40)
  @Matches(/^[A-Za-z0-9]+$/, { message: "Transaction IDs contain only letters and numbers." })
  trxId!: string;
}

export class MfsSettingDto {
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsString()
  @Length(0, 20)
  accountNumber?: string;

  @IsOptional()
  @IsString()
  @Length(0, 80)
  accountName?: string;

  @IsOptional()
  @IsString()
  @Length(0, 400)
  instructions?: string;
}

export class MfsDecisionDto {
  @IsOptional()
  @IsString()
  @Length(0, 300)
  note?: string;
}
