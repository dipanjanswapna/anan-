import { Body, Controller, Get, Headers, Patch } from "@nestjs/common";
import { SellerOnboardingService } from "./seller-onboarding.service";

@Controller("admin/seller-onboarding")
export class AdminSellerOnboardingController {
  constructor(private readonly onboarding: SellerOnboardingService) {}

  @Get("settings")
  getSettings(@Headers("authorization") authorization?: string) {
    return this.onboarding.getAdminSettings(authorization);
  }

  @Patch("settings")
  updateSettings(@Headers("authorization") authorization: string | undefined, @Body() input: Record<string, unknown>) {
    return this.onboarding.updateSettings(authorization, input as never);
  }
}
