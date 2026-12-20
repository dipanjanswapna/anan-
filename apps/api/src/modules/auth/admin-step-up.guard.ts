import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import { AdminStepUpService } from "./admin-step-up.service";

@Injectable()
export class AdminStepUpGuard implements CanActivate {
  constructor(private readonly stepUp: AdminStepUpService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const authorization = request.headers?.authorization as string | undefined;
    const token = request.headers?.["x-admin-step-up"] as string | undefined;
    await this.stepUp.verifyAsync(authorization, token);
    return true;
  }
}
