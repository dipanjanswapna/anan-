import { Injectable } from "@nestjs/common";
import type { RecoveryJob } from "@prisma/client";

export interface RecoveryHandlerResult {
  note?: string;
}

export type RecoveryHandler = (job: RecoveryJob) => Promise<RecoveryHandlerResult | void>;

/**
 * Maps a recovery job operation to the safe action that executes it.
 * Handlers are registered by the owning feature module so the recovery
 * module does not depend on payment, delivery, or other feature services.
 */
@Injectable()
export class RecoveryHandlerRegistry {
  private readonly handlers = new Map<string, RecoveryHandler>();

  register(operation: string, handler: RecoveryHandler): void {
    this.handlers.set(operation, handler);
  }

  get(operation: string): RecoveryHandler | undefined {
    return this.handlers.get(operation);
  }

  registeredOperations(): string[] {
    return [...this.handlers.keys()];
  }
}