import { Type } from "class-transformer";
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsISO8601,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";

export const STORE_SECTION_KEYS = [
  "products",
  "digital",
  "collections",
  "offers",
  "about",
  "reviews",
  "policies",
  "announcements",
] as const;

export const STORE_POLICY_TYPES = [
  "SHIPPING",
  "RETURN_REFUND",
  "CANCELLATION",
  "WARRANTY",
  "DIGITAL_DELIVERY",
  "SUBSCRIPTION_RENEWAL",
  "SUPPORT",
  "PRIVACY",
] as const;

export const STORE_LAYOUTS = ["GRID", "LIST"] as const;
export const STORE_ANNOUNCEMENT_STATUSES = ["DRAFT", "PUBLISHED", "ARCHIVED"] as const;
export const ADMIN_STORE_STATUSES = ["PENDING", "UNDER_REVIEW", "APPROVED", "REJECTED", "SUSPENDED", "RESTRICTED", "CLOSED"] as const;

const PUBLIC_MEDIA = /^(https?:\/\/[^\s]{1,480}|\/api\/media\/[A-Za-z0-9%._/-]{1,480})$/;

export class UpdateStoreDto {
  @IsOptional()
  @IsString()
  @Length(2, 80)
  storeName?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: "Use lowercase letters, numbers and single hyphens." })
  @Length(3, 50)
  storeSlug?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  tagline?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(3000)
  description?: string | null;

  @IsOptional()
  @IsString()
  @Matches(PUBLIC_MEDIA, { message: "Use an https image URL or upload an image." })
  @MaxLength(500)
  logoUrl?: string | null;

  @IsOptional()
  @IsString()
  @Matches(PUBLIC_MEDIA, { message: "Use an https image URL or upload an image." })
  @MaxLength(500)
  bannerUrl?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  businessCategory?: string | null;

  @IsOptional()
  @IsEmail()
  @MaxLength(160)
  contactEmail?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  contactPhone?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(250)
  address?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  city?: string | null;

  // Bangladesh location select (public/geo JSON IDs). Names are stored next to
  // the IDs so store pages and courier pickup keep working without the JSON.
  @IsOptional()
  @IsString()
  @MaxLength(80)
  division?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  district?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  upazila?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  postalCode?: string | null;

  @IsOptional()
  @IsInt()
  divisionId?: number | null;

  @IsOptional()
  @IsInt()
  districtId?: number | null;

  @IsOptional()
  @IsInt()
  upazilaId?: number | null;

  @IsOptional()
  @IsInt()
  postcodeId?: number | null;

  @IsOptional()
  @IsObject()
  socialLinks?: Record<string, string> | null;

  @IsOptional()
  @IsString()
  @Matches(/^#[0-9a-fA-F]{6}$/, { message: "Use a hex colour such as #7C3AED." })
  themeColor?: string;

  @IsOptional()
  @IsIn(STORE_LAYOUTS)
  productLayout?: (typeof STORE_LAYOUTS)[number];

  @IsOptional()
  @IsArray()
  @IsIn(STORE_SECTION_KEYS, { each: true })
  sections?: (typeof STORE_SECTION_KEYS)[number][];

  @IsOptional()
  @IsBoolean()
  isPublished?: boolean;
}

export class StoreMediaDto {
  @IsIn(["logo", "banner"])
  kind!: "logo" | "banner";

  @IsIn(["image/jpeg", "image/png", "image/webp", "image/avif"])
  contentType!: string;

  @IsString()
  @Length(20, 9_000_000)
  dataBase64!: string;
}

export class StorePolicyInputDto {
  @IsIn(STORE_POLICY_TYPES)
  type!: (typeof STORE_POLICY_TYPES)[number];

  @IsString()
  @MaxLength(5000)
  content!: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class StorePoliciesDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => StorePolicyInputDto)
  policies!: StorePolicyInputDto[];
}

export class StoreVerificationDto {
  @IsString()
  @Length(2, 120)
  businessName!: string;

  @IsString()
  @Length(2, 80)
  businessType!: string;

  @IsOptional()
  @IsString()
  @Matches(PUBLIC_MEDIA, { message: "Use an https document URL or upload a document." })
  @MaxLength(500)
  documentUrl?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(800)
  note?: string | null;
}

export class StoreCollectionDto {
  @IsString()
  @Length(2, 80)
  title!: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: "Use lowercase letters, numbers and single hyphens." })
  @Length(2, 80)
  slug?: string;

  @IsOptional()
  @IsString()
  @MaxLength(400)
  description?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(999)
  sortOrder?: number;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  productIds?: string[];
}

export class StoreAnnouncementDto {
  @IsString()
  @Length(2, 120)
  title!: string;

  @IsString()
  @Length(2, 2000)
  body!: string;

  @IsOptional()
  @IsIn(STORE_ANNOUNCEMENT_STATUSES)
  status?: (typeof STORE_ANNOUNCEMENT_STATUSES)[number];

  @IsOptional()
  @IsISO8601()
  expiresAt?: string | null;
}

export class StoreReplyDto {
  @IsString()
  @Length(1, 1500)
  body!: string;
}

export class AdminStoreQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsIn(ADMIN_STORE_STATUSES)
  status?: (typeof ADMIN_STORE_STATUSES)[number];

  @IsOptional()
  @IsIn(["verified", "pending", "rejected"])
  verification?: "verified" | "pending" | "rejected";

  @IsOptional()
  @IsIn(["true", "false"])
  featured?: "true" | "false";

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit = 20;
}

export class AdminStoreStatusDto {
  @IsIn(["APPROVED", "SUSPENDED", "RESTRICTED", "CLOSED"])
  status!: "APPROVED" | "SUSPENDED" | "RESTRICTED" | "CLOSED";

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class AdminStoreVerificationDto {
  @IsIn(["APPROVED", "REJECTED"])
  decision!: "APPROVED" | "REJECTED";

  @IsOptional()
  @IsString()
  @MaxLength(800)
  note?: string;
}

export class AdminStoreFeatureDto {
  @IsBoolean()
  featured!: boolean;
}

export class AdminStoreCommissionDto {
  @IsInt()
  @Min(0)
  @Max(5000)
  commissionRateBps!: number;
}
