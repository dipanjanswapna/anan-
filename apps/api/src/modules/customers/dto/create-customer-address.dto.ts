import { IsBoolean, IsIn, IsInt, IsLatitude, IsLongitude, IsOptional, IsPhoneNumber, IsString, MaxLength, MinLength } from "class-validator";

export class CreateCustomerAddressDto {
  @IsOptional()
  @IsString()
  @MaxLength(30)
  label?: string;

  @IsOptional()
  @IsString()
  @IsIn(["HOME", "OFFICE", "BUSINESS", "OTHER"])
  addressType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  altPhone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  deliveryNote?: string;

  @IsString()
  @MinLength(2)
  @MaxLength(100)
  recipientName!: string;

  @IsPhoneNumber("BD")
  phone!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(80)
  division!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(80)
  district!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(80)
  upazila!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  area!: string;

  @IsString()
  @MinLength(5)
  @MaxLength(500)
  addressLine!: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  postalCode?: string;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  @IsOptional()
  @IsInt()
  divisionId?: number;

  @IsOptional()
  @IsInt()
  districtId?: number;

  @IsOptional()
  @IsInt()
  upazilaId?: number;

  @IsOptional()
  @IsInt()
  unionId?: number;

  @IsOptional()
  @IsInt()
  cityCorporationId?: number;

  @IsOptional()
  @IsInt()
  postcodeId?: number;

  @IsOptional()
  @IsLatitude()
  latitude?: number;

  @IsOptional()
  @IsLongitude()
  longitude?: number;
}
