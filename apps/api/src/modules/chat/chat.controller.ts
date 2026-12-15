import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { ChatService } from "./chat.service";
import {
  AdminReportQueryDto,
  AdminReviewReportDto,
  BlockConversationDto,
  ConversationQueryDto,
  ReactMessageDto,
  ReportConversationDto,
  SendMessageDto,
  StartConversationDto,
  ThreadQueryDto,
  TypingDto,
  UpdateConversationDto,
  UploadAttachmentDto,
} from "./dto/chat.dto";

function sendFile(
  res: Response,
  file: { buffer: Buffer; fileName: string; mimeType: string; kind: string },
  range?: string,
) {
  res.setHeader("Content-Type", file.mimeType);
  res.setHeader("X-Content-Type-Options", "nosniff");
  // No browser copy: an attachment is re-checked against the conversation on
  // every read, so a reader who loses access must not keep the bytes.
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
  res.setHeader(
    "Content-Disposition",
    `${file.kind === "IMAGE" || file.kind === "VIDEO" ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
  );
  if (range) {
    const match = range.match(/^bytes=(\d*)-(\d*)$/);
    if (match) {
      const start = match[1] ? Number(match[1]) : 0;
      const end = Math.min(match[2] ? Number(match[2]) : file.buffer.length - 1, file.buffer.length - 1);
      if (start <= end && start < file.buffer.length) {
        const slice = file.buffer.subarray(start, end + 1);
        res.status(206);
        res.setHeader("Accept-Ranges", "bytes");
        res.setHeader("Content-Range", `bytes ${start}-${end}/${file.buffer.length}`);
        res.setHeader("Content-Length", String(slice.length));
        res.end(slice);
        return;
      }
    }
  }
  res.setHeader("Content-Length", String(file.buffer.length));
  res.end(file.buffer);
}

@Controller("chat")
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Get("conversations")
  list(@Headers("authorization") authorization: string | undefined, @Query() query: ConversationQueryDto) {
    return this.chat.listConversations(authorization, query);
  }

  @Post("conversations")
  start(@Headers("authorization") authorization: string | undefined, @Body() input: StartConversationDto) {
    return this.chat.startConversation(authorization, input);
  }

  @Get("unread")
  unread(@Headers("authorization") authorization: string | undefined) {
    return this.chat.unreadSummary(authorization);
  }

  @Get("conversations/:id")
  thread(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Query() query: ThreadQueryDto,
  ) {
    return this.chat.getConversation(authorization, id, query);
  }

  @Post("conversations/:id/messages")
  send(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: SendMessageDto,
  ) {
    return this.chat.sendMessage(authorization, id, input);
  }

  @Post("conversations/:id/read")
  @HttpCode(200)
  read(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.chat.markRead(authorization, id);
  }

  @Patch("conversations/:id")
  update(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: UpdateConversationDto,
  ) {
    return this.chat.updateConversation(authorization, id, input);
  }

  @Post("conversations/:id/typing")
  @HttpCode(200)
  typing(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: TypingDto,
  ) {
    return this.chat.setTyping(authorization, id, input.typing !== false);
  }

  @Get("conversations/:id/block")
  blockState(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.chat.blockState(authorization, id);
  }

  @Post("conversations/:id/block")
  @HttpCode(200)
  block(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: BlockConversationDto,
  ) {
    return this.chat.blockConversation(authorization, id, input);
  }

  @Delete("conversations/:id/block")
  unblock(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.chat.unblockConversation(authorization, id);
  }

  @Post("conversations/:id/reports")
  report(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: ReportConversationDto,
  ) {
    return this.chat.reportConversation(authorization, id, input);
  }

  @Post("attachments")
  upload(@Headers("authorization") authorization: string | undefined, @Body() input: UploadAttachmentDto) {
    return this.chat.uploadAttachment(authorization, input);
  }

  @Get("attachments/:id")
  async attachment(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    const file = await this.chat.attachmentForParticipant(authorization, id);
    sendFile(response, file, request.headers.range);
  }

  @Post("messages/:id/reactions")
  @HttpCode(200)
  react(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: ReactMessageDto,
  ) {
    return this.chat.reactToMessage(authorization, id, input);
  }

  /**
   * Lightweight realtime bridge. The Nest API is the only process that sees new
   * messages, so the Next proxy can forward this event stream without adding a
   * separate socket server. Clients also poll the thread, so a dropped stream
   * only degrades latency and never loses a message.
   */
  @Get("stream")
  async stream(
    @Headers("authorization") authorization: string | undefined,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    const actor = await this.chat.streamActor(authorization);
    response.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    response.setHeader("Cache-Control", "no-cache, no-transform");
    response.setHeader("Connection", "keep-alive");
    response.setHeader("X-Accel-Buffering", "no");
    response.flushHeaders();
    response.write("retry: 4000\n\n");

    let closed = false;
    let ticking = false;
    let lastId: string | null = null;
    try {
      const latest = await this.chat.latestIncoming(actor);
      lastId = latest?.id ?? null;
    } catch {
      lastId = null;
    }
    response.write(`event: ready\ndata: ${JSON.stringify({ connectedAt: new Date().toISOString() })}\n\n`);

    const tick = async () => {
      if (closed || ticking) return;
      ticking = true;
      try {
        const incoming = await this.chat.latestIncoming(actor);
        if (closed) return;
        if (incoming && incoming.id !== lastId) {
          lastId = incoming.id;
          response.write(
            `event: message\ndata: ${JSON.stringify({
              conversationId: incoming.conversationId,
              messageId: incoming.id,
              createdAt: incoming.createdAt.toISOString(),
            })}\n\n`,
          );
        } else {
          response.write(": ping\n\n");
        }
      } catch {
        // A transient database error must not tear down the browser's stream.
        if (!closed) response.write(": retry\n\n");
      } finally {
        ticking = false;
      }
    };
    const timer = setInterval(() => void tick(), 2500);
    const close = () => {
      if (closed) return;
      closed = true;
      clearInterval(timer);
      response.end();
    };
    request.on("close", close);
    request.on("aborted", close);
  }
}

@Controller("chat/admin")
export class ChatAdminController {
  constructor(private readonly chat: ChatService) {}

  @Get("stats")
  stats(@Headers("authorization") authorization: string | undefined) {
    return this.chat.adminStats(authorization);
  }

  @Get("reports")
  reports(@Headers("authorization") authorization: string | undefined, @Query() query: AdminReportQueryDto) {
    return this.chat.adminListReports(authorization, query);
  }

  @Get("reports/:id")
  report(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.chat.adminReportDetail(authorization, id);
  }

  @Patch("reports/:id")
  review(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: AdminReviewReportDto,
  ) {
    return this.chat.adminReviewReport(authorization, id, input);
  }

  @Get("attachments/:id")
  async attachment(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    const file = await this.chat.adminAttachment(authorization, id);
    sendFile(response, file, request.headers.range);
  }
}
