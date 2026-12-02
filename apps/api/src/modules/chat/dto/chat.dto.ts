import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
} from "class-validator";

export const CHAT_REPORT_REASONS = [
  "SPAM",
  "HARASSMENT",
  "FRAUD",
  "OFF_PLATFORM",
  "ABUSIVE_CONTENT",
  "OTHER",
] as const;

export const CHAT_REPORT_STATUSES = ["OPEN", "UNDER_REVIEW", "RESOLVED", "DISMISSED"] as const;

export const CHAT_MODERATION_ACTIONS = ["NONE", "WARN", "BLOCK_CHAT", "SUSPEND"] as const;

const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const CLIENT_MESSAGE_PATTERN = /^[A-Za-z0-9_-]{8,100}$/;

export class StartConversationDto {
  @IsString()
  @Matches(ID_PATTERN)
  productId!: string;

  @IsOptional()
  @IsString()
  @Matches(ID_PATTERN)
  orderId?: string;
}

export class ConversationQueryDto {
  @IsOptional()
  @IsIn(["active", "archived", "all"])
  view: "active" | "archived" | "all" = "active";

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 50;
}

export class ThreadQueryDto {
  @IsOptional()
  @IsString()
  @Matches(ID_PATTERN)
  before?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(10)
  @Max(80)
  limit = 40;
}

export class SendMessageDto {
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  body?: string;

  @IsString()
  @Length(8, 100)
  @Matches(CLIENT_MESSAGE_PATTERN, { message: "clientMessageId must be a stable idempotency key." })
  clientMessageId!: string;

  @IsOptional()
  @IsString()
  @Matches(ID_PATTERN)
  replyToId?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsString({ each: true })
  @Matches(ID_PATTERN, { each: true })
  attachmentIds?: string[];

  @IsOptional()
  @IsString()
  @Matches(ID_PATTERN)
  productId?: string;

  @IsOptional()
  @IsString()
  @Matches(ID_PATTERN)
  orderId?: string;
}

export class UpdateConversationDto {
  @IsOptional()
  @IsBoolean()
  archived?: boolean;

  @IsOptional()
  @IsBoolean()
  hidden?: boolean;
}

export class TypingDto {
  @IsOptional()
  @IsBoolean()
  typing?: boolean;
}

export class ReportConversationDto {
  @IsIn(CHAT_REPORT_REASONS)
  reason!: (typeof CHAT_REPORT_REASONS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  details?: string;

  @IsOptional()
  @IsString()
  @Matches(ID_PATTERN)
  messageId?: string;
}

export class BlockConversationDto {
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

export class ReactMessageDto {
  @IsIn(["❤️", "👍", "😊", "🙏"])
  emoji!: string;
}

export class UploadAttachmentDto {
  @IsString()
  @Length(1, 200)
  fileName!: string;

  @IsString()
  @Length(3, 100)
  contentType!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12 * 1024 * 1024)
  sizeBytes!: number;

  @IsString()
  // 12 MB of bytes becomes ~16 MB when base64-encoded; allow the data-URL prefix too.
  @Length(16, 17 * 1024 * 1024)
  dataBase64!: string;
}

export class AdminReportQueryDto {
  @IsOptional()
  @IsIn(["ALL", ...CHAT_REPORT_STATUSES])
  status: "ALL" | (typeof CHAT_REPORT_STATUSES)[number] = "OPEN";

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 50;
}

export class AdminReviewReportDto {
  @IsIn(CHAT_REPORT_STATUSES)
  status!: (typeof CHAT_REPORT_STATUSES)[number];

  @IsOptional()
  @IsIn(CHAT_MODERATION_ACTIONS)
  action: (typeof CHAT_MODERATION_ACTIONS)[number] = "NONE";

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}
