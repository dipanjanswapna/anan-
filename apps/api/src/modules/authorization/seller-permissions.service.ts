import { Injectable } from "@nestjs/common";
import { SELLER_PERMISSIONS, SellerPermission, permissionsForRole } from "./permission-catalog";

@Injectable()
export class SellerPermissionsService {
  /** Effective permissions for a seller. Owner role by default; custom staff perms added later. */
  permissionsForUser(role: string): SellerPermission[] {
    if (role === "SELLER") return permissionsForRole("SELLER_OWNER");
    return [];
  }

  hasPermission(role: string, permission: string): boolean {
    if (!SELLER_PERMISSIONS.includes(permission as SellerPermission)) return false;
    return this.permissionsForUser(role).includes(permission as SellerPermission);
  }
}