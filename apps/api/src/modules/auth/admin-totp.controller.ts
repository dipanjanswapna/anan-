import { Body, Controller, Get, Headers, HttpCode, HttpStatus, Post } from "@nestjs/common";
import { AdminTotpService } from "./admin-totp.service";
import { AdminTotpBeginDto, AdminTotpCodeDto, AdminTotpConfirmDto } from "./dto/admin-totp.dto";

/**
 * Two-step sign-in (TOTP) management for a signed-in ADMIN/STAFF account.
 * Every route needs a live admin session; state changes additionally need
 * the account password, so a stolen session alone cannot turn 2FA off or
 * swap in a new secret.
 */
@Controller("auth/admin/totp")
export class AdminTotpController {
  constructor(private readonly totp: AdminTotpService) {}

  @Get("status")
  status(@Headers("authorization") authorization: string | undefined) {
    return this.totp.status(authorization);
  }

  @Post("begin")
  @HttpCode(HttpStatus.OK)
  begin(@Headers("authorization") authorization: string | undefined, @Body() input: AdminTotpBeginDto) {
    return this.totp.begin(authorization, input.password);
  }

  @Post("confirm")
  @HttpCode(HttpStatus.OK)
  confirm(@Headers("authorization") authorization: string | undefined, @Body() input: AdminTotpConfirmDto) {
    return this.totp.confirm(authorization, input);
  }

  @Post("disable")
  @HttpCode(HttpStatus.OK)
  disable(@Headers("authorization") authorization: string | undefined, @Body() input: AdminTotpCodeDto) {
    return this.totp.disable(authorization, input);
  }

  @Post("recovery-codes/regenerate")
  @HttpCode(HttpStatus.OK)
  regenerate(@Headers("authorization") authorization: string | undefined, @Body() input: AdminTotpConfirmDto) {
    return this.totp.regenerateRecoveryCodes(authorization, input);
  }
}
