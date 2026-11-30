import { IsISO8601, IsIn, IsOptional, IsString, IsUrl, Length, MaxLength, ValidateIf } from "class-validator";

export const SHIPMENT_STATUSES = [
  "PICKED_UP",
  "IN_TRANSIT",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "DELIVERY_FAILED",
  "RETURNED",
] as const;

export class UpsertShipmentDto {
  @IsString()
  @Length(2, 120)
  courierName!: string;

  @IsString()
  @Length(2, 120)
  trackingNumber!: string;

  @IsOptional()
  @ValidateIf((_input, value: unknown) => value !== "")
  @IsUrl({ protocols: ["https"], require_protocol: true })
  @MaxLength(500)
  trackingUrl?: string;

  @IsOptional()
  @ValidateIf((_input, value: unknown) => value !== "")
  @IsISO8601()
  estimatedDeliveryAt?: string;
}

export class ShipmentStatusDto {
  @IsIn(SHIPMENT_STATUSES)
  status!: (typeof SHIPMENT_STATUSES)[number];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;
}
