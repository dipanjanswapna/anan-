import { IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, MaxLength } from "class-validator";

/** Partner registry payload. Field-level validation lives in
 * delivery-partners.ts so the UI gets per-field fix-it notes; DTO only
 * bounds types/lengths. Credential values are never accepted here —
 * credentialEnvPrefix is an env-var NAME only. */
export class DeliveryPartnerDto {
  @IsOptional() @IsString() @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(20) phone?: string;
  @IsOptional() @IsIn(["BUILTIN", "CUSTOM_MANUAL"]) kind?: string;
  @IsOptional() @IsString() @MaxLength(30) provider?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) coverageZones?: string[];
  @IsOptional() @IsArray() @IsString({ each: true }) coverageDistricts?: string[];
  @IsOptional() @IsString() @MaxLength(12) baseRateInsidePaisa?: string;
  @IsOptional() @IsString() @MaxLength(12) baseRateOutsidePaisa?: string;
  @IsOptional() @IsInt() priority?: number;
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsIn(["sandbox", "production"]) environment?: string;
  @IsOptional() @IsString() @MaxLength(40) credentialEnvPrefix?: string;
  @IsOptional() @IsString() @MaxLength(500) notes?: string;
}

export class AssignManualPartnerDto {
  @IsString() @MaxLength(60) partnerId!: string;
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
}

export class MarkManualStatusDto {
  @IsIn(["PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "RETURNED", "DELIVERY_FAILED"]) status!: string;
  @IsOptional() @IsString() @MaxLength(12) codCollectedPaisa?: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class OverrideRebookDto {
  @IsOptional() @IsString() @MaxLength(30) provider?: string;
  @IsOptional() @IsString() @MaxLength(60) partnerId?: string;
  @IsString() @MaxLength(300) reason!: string;
}

import { IsNumber, IsObject } from "class-validator";
export class FeePreviewDto {
  @IsOptional() @IsIn(["INSIDE_DHAKA", "OUTSIDE_DHAKA"]) zone?: string;
  @IsOptional() @IsNumber() weightGrams?: number;
  @IsOptional() @IsString() @MaxLength(12) orderValuePaisa?: string;
  @IsOptional() @IsIn(["COD", "PREPAID"]) paymentMethod?: string;
  @IsOptional() @IsObject() draftPolicy?: Record<string, unknown>;
  @IsOptional() @IsObject() draftZoneRate?: Record<string, unknown>;
  @IsOptional() @IsObject() draftSellerSetting?: Record<string, unknown>;
}

export class RedxPickupStoreDto {
  @IsOptional() @IsString() @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(20) phone?: string;
  @IsOptional() @IsString() @MaxLength(300) address?: string;
  @IsOptional() @IsInt() areaId?: number;
  @IsOptional() @IsString() @MaxLength(120) areaName?: string;
  @IsOptional() @IsBoolean() setDefault?: boolean;
}

export class RedxParcelUpdateDto {
  @IsIn(["UPDATE", "CANCEL"]) action!: string;
  @IsOptional() @IsString() @MaxLength(12) cashCollectionAmountPaisa?: string;
  @IsOptional() @IsString() @MaxLength(500) customerAddress?: string;
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
}
