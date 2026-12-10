import { Controller, Get, Headers, HttpCode, HttpStatus, Param, Post, Req } from "@nestjs/common";
import type { Request } from "express";
import { SessionService } from "./session.service";

/**
 * Admin console view of active sessions. Revoking a session signs the device
 * out immediately, which is the recovery path for a lost phone or a token that
 * appears in more than one place.
 */
@Controller("admin/sessions")
export class AdminSessionsController {
  constructor(private readonly sessions: SessionService) {}

  @Get()
  list(@Headers("authorization") authorization: string | undefined, @Req() request: Request) {
    return this.sessions.adminList(authorization, request);
  }

  @Post(":id/revoke")
  @HttpCode(HttpStatus.OK)
  revoke(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.sessions.adminRevoke(authorization, id);
  }
}
