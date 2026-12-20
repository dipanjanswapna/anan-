import { Body, Controller, Get, Headers, HttpCode, HttpStatus, Post } from "@nestjs/common";
import { CustomerTotpService } from "./customer-totp.service";
import { CustomerTotpBeginDto, CustomerTotpConfirmDto } from "./dto/customer-totp.dto";

/** Authenticator-app two-factor authentication for the signed-in customer. */
@Controller("auth/customer/totp")
export class CustomerTotpController {
  constructor(private readonly totp: CustomerTotpService) {}

  @Get("status")
  status(@Headers("authorization") authorization?: string) {
    return this.totp.status(authorization);
  }

  @Post("begin")
  @HttpCode(HttpStatus.OK)
  begin(@Headers("authorization") authorization: string | undefined, @Body() input: CustomerTotpBeginDto) {
    return this.totp.begin(authorization, input.password);
  }

  @Post("confirm")
  @HttpCode(HttpStatus.OK)
  confirm(@Headers("authorization") authorization: string | undefined, @Body() input: CustomerTotpConfirmDto) {
    return this.totp.confirm(authorization, input);
  }

  @Post("disable")
  @HttpCode(HttpStatus.OK)
  disable(@Headers("authorization") authorization: string | undefined, @Body() input: CustomerTotpConfirmDto) {
    return this.totp.disable(authorization, input);
  }

  @Post("recovery-codes/regenerate")
  @HttpCode(HttpStatus.OK)
  regenerate(@Headers("authorization") authorization: string | undefined, @Body() input: CustomerTotpConfirmDto) {
    return this.totp.regenerateRecoveryCodes(authorization, input);
  }
}
