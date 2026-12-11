import { Body, Controller, Delete, Get, Headers, Param, Patch, Post } from "@nestjs/common";
import { AdminCommissionDefaultDto, AdminCommissionRateDto } from "./commission.dto";
import { CommissionService } from "./commission.service";

@Controller("admin/commission")
export class CommissionController {
  constructor(private readonly commission: CommissionService) {}

  @Get()
  overview(@Headers("authorization") authorization?: string) {
    return this.commission.overview(authorization);
  }

  @Patch("default")
  setDefault(@Headers("authorization") authorization: string | undefined, @Body() input: AdminCommissionDefaultDto) {
    return this.commission.setDefault(authorization, input);
  }

  @Post("test-email")
  testEmail(@Headers("authorization") authorization: string | undefined, @Body() input: { to?: string }) {
    return this.commission.testEmail(authorization, input?.to);
  }

  @Delete("schedules/:id")
  cancelSchedule(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.commission.cancelSchedule(authorization, id);
  }

  @Patch("stores/:id")
  setStore(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: AdminCommissionRateDto,
  ) {
    return this.commission.setStore(authorization, id, input);
  }
}
