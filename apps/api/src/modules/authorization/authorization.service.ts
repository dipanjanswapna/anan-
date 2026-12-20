import { ForbiddenException, Injectable } from "@nestjs/common";

@Injectable()
export class AuthorizationService {
  assertStoreOwnership(actorStoreId: string | null | undefined, resourceStoreId: string | null | undefined): void {
    if (!actorStoreId || !resourceStoreId || actorStoreId !== resourceStoreId) {
      throw new ForbiddenException("You do not have access to this resource.");
    }
  }

  canAccessStore(actorStoreId: string | null | undefined, resourceStoreId: string | null | undefined): boolean {
    return Boolean(actorStoreId && resourceStoreId && actorStoreId === resourceStoreId);
  }
}