import { IsIn, IsString, Length } from "class-validator";

export const ADMIN_OVERRIDE_SHIPMENT_STATUSES = [
  "LABEL_CREATED",
  "PICKED_UP",
  "IN_TRANSIT",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "DELIVERY_FAILED",
  "RETURNED",
] as const;

export class AdminOverrideShipmentDto {
  @IsString()
  @Length(1, 64)
  sellerOrderId!: string;

  @IsIn(ADMIN_OVERRIDE_SHIPMENT_STATUSES)
  status!: (typeof ADMIN_OVERRIDE_SHIPMENT_STATUSES)[number];

  /** Required reason; stored in the order timeline and the Admin audit log. */
  @IsString()
  @Length(5, 500)
  reason!: string;
}
