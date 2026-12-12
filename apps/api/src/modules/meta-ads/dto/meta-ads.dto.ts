import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, Min } from "class-validator";

export const META_OBJECTIVES = [
  "OUTCOME_SALES",
  "OUTCOME_TRAFFIC",
  "OUTCOME_ENGAGEMENT",
  "OUTCOME_LEAD_GENERATION",
  "OUTCOME_AWARENESS",
] as const;

export class ConnectMetaAccountDto {
  @Matches(/^act_\d{4,20}$|^(\d{4,20})$/, { message: "Enter the Meta ad account ID, for example act_123456789." })
  adAccountRef!: string;

  @Matches(/^\S{20,}$/, { message: "Enter the full Meta access token." })
  accessToken!: string;

  @IsOptional()
  @IsString()
  @Length(0, 200)
  pageAccessToken?: string;

  @IsOptional()
  @IsString()
  @Length(0, 40)
  pageId?: string;

  @IsOptional()
  @IsString()
  @Length(0, 40)
  instagramAccountId?: string;

  @IsOptional()
  @IsString()
  @Length(0, 80)
  label?: string;

  @IsOptional()
  @IsString()
  @Length(0, 60)
  catalogId?: string;
}

export class UpdateMetaAccountDto {
  @IsOptional()
  @IsString()
  @Length(0, 40)
  pageId?: string;

  @IsOptional()
  @IsString()
  @Length(0, 200)
  pageAccessToken?: string;

  @IsOptional()
  @IsString()
  @Length(0, 80)
  label?: string;

  @IsOptional()
  @IsString()
  @Length(0, 60)
  catalogId?: string;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

export class CreateMetaCampaignDto {
  @IsString()
  @Length(1, 200)
  accountId!: string;

  @IsOptional()
  @IsString()
  @Length(1, 80)
  productId?: string;

  @IsString()
  @Length(1, 200)
  name!: string;

  @IsOptional()
  @IsIn(META_OBJECTIVES as unknown as string[])
  objective?: string;

  @IsOptional()
  @IsInt()
  @Min(100)
  @Max(100000000000)
  dailyBudgetPaisa?: number;

  @IsOptional()
  @IsInt()
  @Min(100)
  @Max(100000000000)
  lifetimeBudgetPaisa?: number;

  // Total spend limit (paisa). Campaign auto-pauses when reported spend
  // reaches it. Omitted = no cap.
  @IsOptional()
  @IsInt()
  @Min(100)
  @Max(1000000000000)
  spendCapPaisa?: number;

  @IsOptional()
  @IsString()
  @Length(1, 10)
  currency?: string;

  @IsOptional()
  @IsString()
  @Length(0, 255)
  headline?: string;

  @IsString()
  @Length(1, 5000)
  primaryText!: string;

  @IsOptional()
  @IsString()
  @Length(0, 1000)
  description?: string;

  @IsOptional()
  @IsString()
  @Length(0, 1000)
  destinationUrl?: string;

  @IsOptional()
  @IsString()
  @Length(0, 1000)
  imageUrl?: string;

  @IsOptional()
  @IsInt()
  @Min(13)
  @Max(65)
  ageMin?: number;
}

export class UpdateMetaCampaignDto {
  @IsOptional()
  @IsString()
  @Length(1, 200)
  name?: string;

  @IsOptional()
  @IsIn(META_OBJECTIVES as unknown as string[])
  objective?: string;

  @IsOptional()
  @IsInt()
  @Min(100)
  @Max(100000000000)
  dailyBudgetPaisa?: number;

  @IsOptional()
  @IsInt()
  @Min(100)
  @Max(100000000000)
  lifetimeBudgetPaisa?: number;

  // Total spend limit (paisa). Pass 0 to remove the cap.
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000000000000)
  spendCapPaisa?: number;

  @IsOptional()
  @IsString()
  @Length(0, 255)
  headline?: string;

  @IsOptional()
  @IsString()
  @Length(1, 5000)
  primaryText?: string;

  @IsOptional()
  @IsString()
  @Length(0, 1000)
  description?: string;

  @IsOptional()
  @IsString()
  @Length(0, 1000)
  destinationUrl?: string;

  @IsOptional()
  @IsString()
  @Length(0, 1000)
  imageUrl?: string;

  @IsOptional()
  @IsInt()
  @Min(13)
  @Max(65)
  ageMin?: number;
}

export class ReviewMetaCampaignDto {
  @IsIn(["APPROVED", "REJECTED"])
  decision!: string;

  @IsOptional()
  @IsString()
  @Length(0, 1000)
  note?: string;
}
