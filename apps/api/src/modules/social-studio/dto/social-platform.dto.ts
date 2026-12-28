import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  Min,
  ValidateNested,
} from "class-validator";

const CONTENT_TYPES = ["IMAGE", "VIDEO", "REVIEW", "TUTORIAL", "UNBOXING", "RECOMMENDATION", "ANNOUNCEMENT"];
const AUDIENCES = ["PUBLIC", "FOLLOWERS", "PRIVATE", "UNLISTED"];
const REPORT_REASONS = ["SPAM", "HARASSMENT", "HATE", "VIOLENCE", "SEXUAL_CONTENT", "MISINFORMATION", "COPYRIGHT", "OTHER"];

export class SocialMediaInputDto {
  @IsIn(["IMAGE", "VIDEO"]) mediaType!: "IMAGE" | "VIDEO";
  @IsOptional() @IsString() @MaxLength(300) storageKey?: string;
  /** Browser-compressed data URL. Used by the local development media driver. */
  @IsOptional() @IsString() @MaxLength(15 * 1024 * 1024) dataBase64?: string;
  @IsOptional() @IsString() @MaxLength(500) altText?: string;
}

export class ComposeSocialPostDto {
  @IsIn(CONTENT_TYPES) contentType!: string;
  @IsIn(AUDIENCES) audience!: string;
  @IsOptional() @IsString() @MaxLength(3000) caption?: string;
  @IsOptional() @IsString() @MaxLength(160) location?: string;
  @IsOptional() @IsString() @Matches(/^(en|bn)$/) language?: string;
  @IsOptional() @IsString() @MaxLength(80) clientPostId?: string;
  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(5) @IsString({ each: true }) productIds?: string[];
  @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => SocialMediaInputDto)
  media!: SocialMediaInputDto[];
}

export class UpdateSocialPostDto {
  @IsOptional() @IsIn(CONTENT_TYPES) contentType?: string;
  @IsOptional() @IsIn(AUDIENCES) audience?: string;
  @IsOptional() @IsString() @MaxLength(3000) caption?: string;
  @IsOptional() @IsString() @MaxLength(160) location?: string;
  @IsOptional() @IsString() @Matches(/^(en|bn)$/) language?: string;
  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(5) @IsString({ each: true }) productIds?: string[];
}

export class CreateSocialStoryDto {
  @IsOptional() @IsIn(["IMAGE", "VIDEO"]) mediaType?: "IMAGE" | "VIDEO";
  @IsOptional() @IsString() @MaxLength(15 * 1024 * 1024) dataBase64?: string;
  @IsOptional() @IsString() @MaxLength(300) caption?: string;
  @IsOptional() @IsIn(["MEDIA", "TEXT"]) storyType?: "MEDIA" | "TEXT";
  @IsOptional() @IsString() @MaxLength(600) textContent?: string;
  @IsOptional() @IsString() @MaxLength(20) backgroundColor?: string;
  @IsOptional() @IsString() @MaxLength(60) productId?: string;
}

export class CreateStoryHighlightDto {
  @IsString() @MaxLength(40) title!: string;
  @IsOptional() @IsString() @MaxLength(500) coverUrl?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) storyIds?: string[];
}

export class SocialPreferenceDto {
  @IsIn(["light", "dark", "system", "LIGHT", "DARK", "SYSTEM"])
  theme!: string;
}

export class CreateSocialCollectionDto {
  @IsString() @MaxLength(80) name!: string;
  @IsOptional() @IsString() @MaxLength(300) description?: string;
  @IsOptional() @IsBoolean() isPublic?: boolean;
}

export class CollectionItemDto {
  @IsString() @MaxLength(64) postId!: string;
}

export class ReportSocialCommentDto {
  @IsIn(REPORT_REASONS) reason!: string;
  @IsOptional() @IsString() @MaxLength(1000) details?: string;
}

export class ReportSocialUserDto {
  @IsIn(REPORT_REASONS) reason!: string;
  @IsOptional() @IsString() @MaxLength(1000) details?: string;
}

export class CreateSocialAppealDto {
  @IsIn(["POST", "COMMENT", "ACCOUNT"]) targetType!: string;
  @IsString() @MaxLength(64) targetId!: string;
  @IsString() @MinLength(1) @MaxLength(2000) message!: string;
}

export class CreateSocialCollaborationDto {
  @IsString() @MaxLength(64) sellerId!: string;
  @IsString() @MaxLength(120) title!: string;
  @IsOptional() @IsString() @MaxLength(2000) brief?: string;
}

export class ReviewSocialUserReportDto {
  @IsIn(["DISMISS", "WARN", "SUSPEND"]) action!: "DISMISS" | "WARN" | "SUSPEND";
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
}

export class ReviewSocialAppealDto {
  @IsIn(["APPROVE", "REJECT"]) action!: "APPROVE" | "REJECT";
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
}

export class VerifySocialCreatorDto {
  @IsBoolean() verified!: boolean;
  @IsOptional() @IsString() @MaxLength(500) notes?: string;
}

export class SuspendSocialUserDto {
  @IsBoolean() suspended!: boolean;
  @IsOptional() @IsString() @MaxLength(500) notes?: string;
}

export class SocialSearchQueryDto {
  @IsString() @MaxLength(120) q!: string;
  @IsOptional() @IsInt() @Min(1) limit?: number;
}
