import { Body, Controller, Get, HttpCode, HttpStatus, Post } from "@nestjs/common";
import { SellerOnboardingService } from "./seller-onboarding.service";

@Controller("seller-onboarding")
export class SellerOnboardingController {
  constructor(private readonly onboarding: SellerOnboardingService) {}

  @Get("public-config")
  publicConfig() {
    return this.onboarding.publicConfig();
  }

  @Post("waitlist")
  @HttpCode(HttpStatus.CREATED)
  joinWaitlist(@Body() input: { email: string; phone?: string; interestCategory?: string; notify?: boolean }) {
    return this.onboarding.joinWaitlist(input);
  }
}
