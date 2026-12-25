import { IsInt, IsOptional, IsString, Length, Max, Min } from "class-validator";

export class UpdateSellerIdentifiersDto {
  @IsOptional()
  @IsString()
  @Length(0, 80)
  pathaoStoreId?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100000)
  pathaoCityId?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100000)
  pathaoZoneId?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100000)
  pathaoAreaId?: number;

  @IsOptional()
  @IsString()
  @Length(0, 80)
  redxStoreId?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000000)
  redxPickupAreaId?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000000)
  redxDeliveryAreaId?: number;

  @IsOptional()
  @IsString()
  @Length(0, 80)
  carrybeeStoreId?: string;

  // CarryBee's own city/zone/area IDs (never borrowed from Pathao).
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000000)
  carrybeeCityId?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000000)
  carrybeeZoneId?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000000)
  carrybeeAreaId?: number;

  @IsOptional()
  @IsString()
  @Length(0, 120)
  ecourierCity?: string;

  @IsOptional()
  @IsString()
  @Length(0, 120)
  ecourierThana?: string;

  @IsOptional()
  @IsString()
  @Length(0, 120)
  ecourierArea?: string;

  @IsOptional()
  @IsString()
  @Length(0, 20)
  ecourierZip?: string;

  @IsOptional()
  @IsString()
  @Length(0, 80)
  division?: string;

  @IsOptional()
  @IsString()
  @Length(0, 80)
  district?: string;

  @IsOptional()
  @IsString()
  @Length(0, 80)
  upazila?: string;

  @IsOptional()
  @IsString()
  @Length(0, 120)
  area?: string;

  @IsOptional()
  @IsString()
  @Length(0, 20)
  postalCode?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100000)
  divisionId?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100000)
  districtId?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100000)
  upazilaId?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100000)
  postcodeId?: number;
}

