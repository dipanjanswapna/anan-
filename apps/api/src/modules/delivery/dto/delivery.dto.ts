import { IsBoolean, IsIn, IsOptional, IsString, Length } from "class-validator";

export const COURIER_PROVIDER_ENUM = ["STEADFAST", "PATHAO", "REDX", "CARRYBEE", "PAPERFLY", "ECOURIER"] as const;

export class UpdateCourierSettingDto {
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsIn(["production", "sandbox", "development"])
  environment?: string;

  @IsOptional()
  @IsString()
  @Length(0, 80)
  storeId?: string;

  @IsOptional()
  @IsString()
  @Length(0, 120)
  storeName?: string;

  @IsOptional()
  @IsString()
  @Length(0, 200)
  webhookSecret?: string;
}

export class BookDeliveryDto {
  @IsIn(COURIER_PROVIDER_ENUM)
  provider!: string;

  @IsOptional()
  @IsString()
  @Length(0, 500)
  note?: string;
}

export class CancelDeliveryDto {
  @IsOptional()
  @IsString()
  @Length(0, 500)
  reason?: string;
}
