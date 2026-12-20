import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { CustomerAccountStatus } from "./customer-permission-catalog";

export const CUSTOMER_STATUS_KEY = "customerStatus";

@Injectable()
export class CustomerStatusGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const allowed = this.reflector.get<CustomerAccountStatus[] | undefined>(
      CUSTOMER_STATUS_KEY,
      context.getHandler(),
    );
    if (!allowed || allowed.length === 0) return true;

    const req = context.switchToHttp().getRequest<{ user?: { accountStatus?: CustomerAccountStatus } }>();
    const status = req.user?.accountStatus;
    if (!status || !allowed.includes(status)) {
      throw new ForbiddenException("Account status does not allow this action.");
    }
    return true;
  }
}