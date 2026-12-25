import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Length, Max, Min } from "class-validator";
import { COURIER_PROVIDER_ENUM } from "./delivery.dto";

/**
 * Delivery permission bodies. Every field is optional so a PATCH changes only
 * what it sends. `@IsOptional()` also lets a null through, which clears a
 * seller override back to the global value.
 */

export class UpdateGlobalCourierPermissionDto {
  @IsOptional() @IsBoolean()
  allowSellerOwnCredentials?: boolean;

  @IsOptional() @IsBoolean()
  allowSellerCourierConnection?: boolean;

  @IsOptional() @IsBoolean()
  requireAdminApproval?: boolean;

  @IsOptional() @IsBoolean()
  allowAutoApproval?: boolean;

  @IsOptional() @IsBoolean()
  allowSellerDisconnect?: boolean;

  @IsOptional() @IsBoolean()
  allowSellerSwitching?: boolean;

  @IsOptional() @IsBoolean()
  allowCentralFallback?: boolean;

  @IsOptional() @IsBoolean()
  allowSellerBulkBooking?: boolean;

  @IsOptional() @IsString() @Length(0, 500)
  note?: string | null;
}

export class UpdateProviderCourierPermissionDto {
  @IsBoolean()
  allowSellerOwnCredentials!: boolean;

  @IsOptional() @IsString() @Length(0, 500)
  note?: string | null;
}

export class UpdateSellerCourierPermissionDto {
  @IsOptional() @IsBoolean()
  allowOwnCredentials?: boolean | null;

  @IsOptional() @IsBoolean()
  allowCentralFallback?: boolean | null;

  @IsOptional() @IsArray() @ArrayMaxSize(6) @IsIn(COURIER_PROVIDER_ENUM, { each: true })
  allowedProviders?: string[];

  @IsOptional() @IsInt() @Min(0) @Max(100000)
  dailyShipmentLimit?: number | null;

  @IsOptional() @IsString() @Length(0, 500)
  note?: string | null;
}

export const SELLER_COURIER_REVIEW_ACTIONS = ["APPROVE", "REJECT", "SUSPEND", "REINSTATE", "REQUEST_CORRECTION"] as const;

export class ReviewSellerCourierAccountDto {
  @IsIn(SELLER_COURIER_REVIEW_ACTIONS)
  action!: string;

  /** Required for REJECT, SUSPEND and REQUEST_CORRECTION. */
  @IsOptional() @IsString() @Length(0, 500)
  note?: string;
}
