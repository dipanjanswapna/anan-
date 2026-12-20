import { Body, Controller, Headers, HttpCode, HttpStatus, Post } from "@nestjs/common";
import { AdminStepUpService } from "./admin-step-up.service";
import { AdminStepUpBeginDto } from "./dto/admin-step-up.dto";

@Controller("auth/admin/step-up")
export class AdminStepUpController {
  constructor(private readonly stepUp: AdminStepUpService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  begin(
    @Headers("authorization") authorization: string | undefined,
    @Body() input: AdminStepUpBeginDto,
  ) {
    return this.stepUp.begin(authorization, input ?? {});
  }
}
