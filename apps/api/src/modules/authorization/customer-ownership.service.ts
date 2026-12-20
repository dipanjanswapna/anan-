import { ForbiddenException, Injectable } from "@nestjs/common";

@Injectable()
export class CustomerOwnershipService {
  assertOwnResource(ownerId: string | null | undefined, requesterId: string | null | undefined): void {
    if (!ownerId || !requesterId || ownerId !== requesterId) {
      throw new ForbiddenException("You do not have access to this resource.");
    }
  }

  canAccess(ownerId: string | null | undefined, requesterId: string | null | undefined): boolean {
    return Boolean(ownerId && requesterId && ownerId === requesterId);
  }
}