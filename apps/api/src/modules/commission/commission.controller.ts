import { Body, Controller, Get, Headers, Param, Patch } from "@nestjs/common";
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

  @Patch("stores/:id")
  setStore(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: AdminCommissionRateDto,
  ) {
    return this.commission.setStore(authorization, id, input);
  }
}
