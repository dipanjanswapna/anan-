import { Body, Controller, Get, Headers, Param, Patch, Post } from "@nestjs/common";
import { ShopStaffService } from "./shop-staff.service";
@Controller("sellers/me/shop")
export class ShopStaffController {
  constructor(private readonly staff: ShopStaffService) {}
  @Get("staff") list(@Headers("authorization") a?: string) { return this.staff.listStaff(a); }
  @Post("staff/invite") invite(@Headers("authorization") a: string | undefined, @Body() input: { email?: string; phone?: string; rolePreset: string; permissionSet?: Record<string, unknown> }) { return this.staff.invite(a, input); }
  @Patch("staff/:staffId") update(@Headers("authorization") a: string | undefined, @Param("staffId") id: string, @Body() input: { status?: string; rolePreset?: string; permissionSet?: Record<string, unknown> }) { return this.staff.updateStaff(a, id, input); }
  @Post("staff/accept") accept(@Headers("authorization") a: string | undefined, @Body() input: { token: string }) { return this.staff.accept(a, input); }
  @Post("heartbeat")
  heartbeat(@Headers("authorization") a?: string) { return this.staff.heartbeat(a); }

  @Get("my-shops") myShops(@Headers("authorization") a?: string) { return this.staff.myShops(a); }
  @Patch("vacation") vacation(@Headers("authorization") a: string | undefined, @Body() input: { vacationMode: boolean; vacationStartsAt?: string | null; vacationEndsAt?: string | null; vacationMessage?: string | null; chatAutoReply?: string | null }) { return this.staff.setVacation(a, input); }
}
