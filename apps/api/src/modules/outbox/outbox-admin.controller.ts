import { Controller, Get, Headers, Param, Post, Query } from "@nestjs/common";
import { OutboxAdminService } from "./outbox-admin.service";

@Controller("admin/outbox")
export class OutboxAdminController {
  constructor(private readonly outbox: OutboxAdminService) {}

  @Get()
  list(@Headers("authorization") authorization?: string, @Query("status") status?: string, @Query("page") page?: string) {
    return this.outbox.list(authorization, status, page);
  }

  @Get("stats")
  stats(@Headers("authorization") authorization?: string) {
    return this.outbox.stats(authorization);
  }

  @Post("run")
  dispatchNow(@Headers("authorization") authorization?: string) {
    return this.outbox.dispatchNow(authorization);
  }

  @Post(":id/replay")
  replay(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.outbox.replay(authorization, id);
  }
}
