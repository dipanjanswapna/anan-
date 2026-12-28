import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, Length, Matches, Max, Min } from "class-validator";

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

  /** Optional per-order pickup choice. Must be the seller's own active pickup. */
  @IsOptional()
  @IsString()
  @Length(1, 40)
  pickupAddressId?: string;
}

export class UpdateDeliveryRateDto {
  @IsOptional()
  @Matches(/^\d{1,12}$/)
  feePaisa?: string;

  @IsOptional()
  @Matches(/^\d{1,12}$/)
  freeAboveSubtotalPaisa?: string | null;

  @IsOptional()
  @Matches(/^\d{1,12}$/)
  weightFeePerStepPaisa?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(30)
  minDays?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(60)
  maxDays?: number;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export const FREE_RULE_KINDS = ["MIN_ORDER", "PRODUCT"] as const;
export const FREE_RULE_SCOPES = ["WHOLE_SHIPMENT", "ELIGIBLE_SHARE"] as const;
export const FREE_RULE_FUNDINGS = ["PLATFORM", "SELLER", "SHARED"] as const;
export const FREE_RULE_TARGET_KINDS = ["PRODUCT", "VARIANT", "CATEGORY", "SELLER"] as const;

export class FreeRuleTargetDto {
  @IsIn(FREE_RULE_TARGET_KINDS)
  kind!: string;

  @IsString()
  @Length(1, 80)
  targetId!: string;

  @IsOptional()
  @IsIn(["INCLUDE", "EXCLUDE"])
  mode?: string;
}

export class CreateFreeRuleDto {
  @IsString()
  @Length(1, 120)
  name!: string;

  @IsIn(FREE_RULE_KINDS)
  kind!: string;

  @IsOptional()
  @IsIn(FREE_RULE_SCOPES)
  scope?: string;

  @IsOptional()
  @IsIn(FREE_RULE_FUNDINGS)
  funding?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  sellerSharePercent?: number;

  @IsOptional()
  @Matches(/^\d{1,12}$/)
  thresholdPaisa?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(9999)
  minQuantity?: number;

  @IsOptional()
  @Matches(/^\d{1,12}$/)
  minOrderPaisa?: string;

  @IsOptional()
  @Matches(/^\d{1,12}$/)
  maxSubsidyPaisa?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(16)
  @IsString({ each: true })
  divisions?: string[];

  @IsOptional()
  @IsString()
  @Length(1, 80)
  sellerId?: string;

  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @IsOptional()
  @IsDateString()
  endsAt?: string;

  @IsOptional()
  @IsBoolean()
  allowCouponsOnTop?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  targets?: FreeRuleTargetDto[];
}

export class UpdateFreeRuleDto {
  @IsOptional()
  @IsString()
  @Length(1, 120)
  name?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  /** Approval state. Sellers' offers stay PENDING_APPROVAL until Admin approves. */
  @IsOptional()
  @IsIn(["ACTIVE", "PENDING_APPROVAL", "REJECTED", "PAUSED"])
  status?: string;

  @IsOptional()
  @Matches(/^\d{1,12}$/)
  thresholdPaisa?: string;

  @IsOptional()
  @Matches(/^\d{1,12}$/)
  maxSubsidyPaisa?: string | null;

  @IsOptional()
  @IsIn(FREE_RULE_FUNDINGS)
  funding?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  sellerSharePercent?: number | null;

  @IsOptional()
  @IsBoolean()
  allowCouponsOnTop?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  targets?: FreeRuleTargetDto[];
}

export class CancelDeliveryDto {
  @IsOptional()
  @IsString()
  @Length(0, 500)
  reason?: string;
}

export class CreateRiderDto {
  @IsString()
  @Length(2, 120)
  name!: string;

  @IsString()
  @Length(6, 20)
  phone!: string;

  @IsOptional()
  @IsString()
  @Length(0, 60)
  vehicleType?: string;

  @IsOptional()
  @IsString()
  @Length(0, 40)
  vehicleNumber?: string;

  @IsOptional()
  @IsString()
  @Length(0, 120)
  coverageArea?: string;
}

export class UpdateRiderDto {
  @IsOptional()
  @IsIn(["AVAILABLE", "ON_DELIVERY", "OFF_DUTY", "SUSPENDED"])
  status?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  @Length(0, 40)
  vehicleNumber?: string;

  @IsOptional()
  @IsString()
  @Length(0, 120)
  coverageArea?: string;
}

export class AssignRiderDto {
  @IsString()
  @Length(1, 80)
  riderId!: string;

  @IsOptional()
  @IsString()
  @Length(0, 500)
  note?: string;
}

export class UpdateAssignmentDto {
  @IsIn(["PICKED_UP", "OUT_FOR_DELIVERY", "DELIVERED", "FAILED"])
  status!: string;

  @IsOptional()
  @IsString()
  @Length(0, 500)
  failureReason?: string;

  /** COD cash collected from the customer, in paisa (digits only). */
  @IsOptional()
  @Matches(/^\d{1,12}$/)
  codCollectedPaisa?: string;

  /** Delivery proof note the rider writes on delivery (photo stays out of scope). */
  @IsOptional()
  @IsString()
  @Length(0, 500)
  deliveryProofNote?: string;
}

export class ConnectSellerCourierDto {
  @IsIn(COURIER_PROVIDER_ENUM)
  provider!: string;

  @IsOptional()
  @IsString()
  @Length(0, 500)
  label?: string;

  // Credential field values keyed by the provider's env-var names
  // (STEADFAST_API_KEY, PATHAO_USERNAME, ...). Only fields for this
  // provider are kept; they are stored encrypted and never returned.
  @IsOptional()
  credentials?: Record<string, string>;
}

export class TestSellerCourierDto {
  @IsIn(COURIER_PROVIDER_ENUM)
  provider!: string;
}

export class CreatePickupAddressDto {
  @IsOptional() @IsString() @Length(0, 80)
  label?: string;

  @IsOptional() @IsString() @Length(0, 120)
  contactName?: string;

  @IsOptional() @IsString() @Length(0, 30)
  phone?: string;

  @IsString() @Length(1, 500)
  addressLine!: string;

  @IsOptional() @IsString() @Length(0, 120)
  area?: string;

  @IsOptional() @IsString() @Length(0, 120)
  upazila?: string;

  @IsOptional() @IsString() @Length(0, 120)
  district?: string;

  @IsOptional() @IsString() @Length(0, 120)
  division?: string;

  @IsOptional() @IsString() @Length(0, 20)
  postalCode?: string;

  @IsOptional() @IsInt() divisionId?: number;
  @IsOptional() @IsInt() districtId?: number;
  @IsOptional() @IsInt() upazilaId?: number;
  @IsOptional() @IsInt() postcodeId?: number;
  @IsOptional() @IsNumber() latitude?: number;
  @IsOptional() @IsNumber() longitude?: number;
  @IsOptional() @IsString() @Length(0, 500) instructions?: string;
  @IsOptional() @IsString() @Length(0, 40) pickupType?: string;
  @IsOptional() @IsString() @Length(0, 120) businessName?: string;
  @IsOptional() @IsString() @Length(0, 80) designation?: string;
  @IsOptional() @IsString() @Length(0, 30) altPhone?: string;
  @IsOptional() @IsString() @Length(0, 200) landmark?: string;
  @IsOptional() @IsString() @Length(0, 500) mapLink?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(7) @IsString({ each: true }) pickupDays?: string[];
  @IsOptional() @IsString() @Length(0, 5) startTime?: string;
  @IsOptional() @IsString() @Length(0, 5) endTime?: string;
  @IsOptional() @IsString() @Length(0, 80) preferredTime?: string;
  @IsOptional() @IsString() @Length(0, 120) emergencyContactName?: string;
  @IsOptional() @IsString() @Length(0, 30) emergencyContactPhone?: string;
  @IsOptional() @IsString() @Length(0, 500) riderInstructions?: string;

  @IsOptional() @IsBoolean()
  isDefault?: boolean;
}

export class UpdatePickupAddressDto {
  @IsOptional() @IsString() @Length(0, 80)
  label?: string;

  @IsOptional() @IsString() @Length(0, 120)
  contactName?: string;

  @IsOptional() @IsString() @Length(0, 30)
  phone?: string;

  @IsOptional() @IsString() @Length(0, 500)
  addressLine?: string;

  @IsOptional() @IsString() @Length(0, 120)
  area?: string;

  @IsOptional() @IsString() @Length(0, 120)
  upazila?: string;

  @IsOptional() @IsString() @Length(0, 120)
  district?: string;

  @IsOptional() @IsString() @Length(0, 120)
  division?: string;

  @IsOptional() @IsString() @Length(0, 20)
  postalCode?: string;

  @IsOptional() @IsInt() divisionId?: number;
  @IsOptional() @IsInt() districtId?: number;
  @IsOptional() @IsInt() upazilaId?: number;
  @IsOptional() @IsInt() postcodeId?: number;
  @IsOptional() @IsNumber() latitude?: number;
  @IsOptional() @IsNumber() longitude?: number;
  @IsOptional() @IsString() @Length(0, 500) instructions?: string;
  @IsOptional() @IsString() @Length(0, 40) pickupType?: string;
  @IsOptional() @IsString() @Length(0, 120) businessName?: string;
  @IsOptional() @IsString() @Length(0, 80) designation?: string;
  @IsOptional() @IsString() @Length(0, 30) altPhone?: string;
  @IsOptional() @IsString() @Length(0, 200) landmark?: string;
  @IsOptional() @IsString() @Length(0, 500) mapLink?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(7) @IsString({ each: true }) pickupDays?: string[];
  @IsOptional() @IsString() @Length(0, 5) startTime?: string;
  @IsOptional() @IsString() @Length(0, 5) endTime?: string;
  @IsOptional() @IsString() @Length(0, 80) preferredTime?: string;
  @IsOptional() @IsString() @Length(0, 120) emergencyContactName?: string;
  @IsOptional() @IsString() @Length(0, 30) emergencyContactPhone?: string;
  @IsOptional() @IsString() @Length(0, 500) riderInstructions?: string;

  @IsOptional() @IsBoolean()
  isDefault?: boolean;
}

export const DELIVERY_FAILURE_REASONS = ["CUSTOMER_UNAVAILABLE", "WRONG_ADDRESS", "CUSTOMER_REFUSED", "PARCEL_DAMAGED", "PARCEL_LOST", "DELAYED", "COURIER_ERROR", "OTHER"] as const;

export class RecordDeliveryFailureDto {
  @IsIn(DELIVERY_FAILURE_REASONS)
  reason!: string;

  @IsOptional()
  @IsString()
  @Length(0, 500)
  note?: string;
}

export const COD_RECONCILE_ACTIONS = ["MARK_COLLECTED", "MARK_REMITTED", "SETTLE", "FLAG_DISPUTE", "FLAG_RETURN", "RESOLVE"] as const;

export class ReconcileCodDto {
  @IsIn(COD_RECONCILE_ACTIONS)
  action!: string;

  @IsOptional()
  @Matches(/^\d{1,12}$/)
  remittedAmountPaisa?: string;

  @IsOptional()
  @Matches(/^\d{1,12}$/)
  adjustmentPaisa?: string;

  @IsOptional()
  @IsString()
  @Length(0, 500)
  note?: string;
}

export class UpdateReturnShipmentDto {
  @IsIn(["PICKUP_SCHEDULED", "PICKED_UP", "IN_TRANSIT", "DELIVERED_TO_SELLER", "REJECTED", "CANCELLED"])
  status!: string;

  @IsOptional()
  @IsString()
  @Length(0, 120)
  trackingNumber?: string;

  @IsOptional()
  @IsString()
  @Length(0, 120)
  courierName?: string;

  @IsOptional()
  @IsString()
  @Length(0, 500)
  note?: string;
}

export class UpdateCourierPreferencesDto {
  @IsOptional() @IsIn(COURIER_PROVIDER_ENUM)
  defaultProvider?: string;

  @IsOptional() @IsString() @Length(0, 64)
  defaultCourierAccountId?: string | null;

  @IsOptional() @IsString() @Length(0, 64)
  defaultPickupAddressId?: string | null;

  @IsOptional() @IsIn(["MANUAL", "AUTOMATIC"])
  bookingMode?: string;

  @IsOptional() @IsString() @Length(0, 40)
  serviceType?: string;

  @IsOptional() @IsBoolean()
  codEnabled?: boolean;
}

/** RedX charge quote (delivery + COD fee) for two area IDs. */
export class RedxChargeDto {
  @IsInt() @Min(1)
  deliveryAreaId!: number;

  @IsInt() @Min(1)
  pickupAreaId!: number;

  /** COD amount in paisa (integer, never taka text from the browser). */
  @IsInt() @Min(0)
  codAmountPaisa!: number;

  @IsOptional() @IsInt() @Min(0) @Max(1000000)
  weightGrams?: number;
}

/** Create one pickup store on the seller's own RedX account. */
export class CreateRedxPickupStoreDto {
  @IsString() @Length(1, 120)
  name!: string;

  @IsString() @Length(6, 20)
  phone!: string;

  @IsString() @Length(1, 500)
  address!: string;

  @IsInt() @Min(1)
  areaId!: number;
}

export class UpdateDeliveryChargePolicyDto {
  @IsOptional() @IsBoolean() sellerOverrideAllowed?: boolean;
  @IsOptional() @Matches(/^\d{1,12}$/) sellerMinFeePaisa?: string;
  @IsOptional() @Matches(/^\d{1,12}$/) sellerMaxFeePaisa?: string;
  @IsOptional() @Matches(/^\d{1,12}$/) maxDeliveryFeePaisa?: string | null;
  @IsOptional() @Matches(/^\d{1,12}$/) codFeePaisa?: string;
  @IsOptional() @Matches(/^\d{1,12}$/) freeAboveSubtotalPaisa?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(100000) includedWeightGrams?: number;
  @IsOptional() @IsInt() @Min(1) @Max(100000) defaultWeightGrams?: number;
  @IsOptional() @IsIn(["SELLER", "CUSTOMER", "PLATFORM"]) returnSellerFaultPayer?: string;
  @IsOptional() @IsIn(["SELLER", "CUSTOMER", "PLATFORM"]) returnChangeOfMindPayer?: string;
}

export class UpdateSellerDeliverySettingDto {
  @IsIn(["PLATFORM", "OWN_FLAT", "FREE", "FREE_ABOVE"]) mode!: string;
  @IsOptional() @Matches(/^\d{1,12}$/) insideDhakaFeePaisa?: string | null;
  @IsOptional() @Matches(/^\d{1,12}$/) outsideDhakaFeePaisa?: string | null;
  @IsOptional() @Matches(/^\d{1,12}$/) freeAbovePaisa?: string | null;
}
