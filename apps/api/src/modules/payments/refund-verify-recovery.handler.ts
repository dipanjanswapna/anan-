import { Injectable, OnModuleInit } from "@nestjs/common";
import type { RecoveryJob } from "@prisma/client";
import { RecoveryHandlerRegistry, type RecoveryHandlerResult } from "../recovery/recovery-handler.registry";
import { GatewayRefundService } from "./gateway-refund.service";

/**
 * Safe verification for a gateway refund recovery job. It only asks the
 * provider for the refund status; it never sends money or retries a refund.
 */
@Injectable()
export class RefundVerifyRecoveryHandler implements OnModuleInit {
  constructor(
    private readonly registry: RecoveryHandlerRegistry,
    private readonly refunds: GatewayRefundService,
  ) {}

  onModuleInit(): void {
    this.registry.register("REFUND_VERIFY", (job) => this.handle(job));
  }

  async handle(job: RecoveryJob): Promise<RecoveryHandlerResult> {
    const refundId = job.relatedEntityId?.trim();
    if (!refundId) throw new Error("REFUND_VERIFY job has no refund id.");
    const before = await this.refunds.statusOf(refundId);
    if (!before) throw new Error("Gateway refund not found.");
    if (before.status === "COMPLETED") return { note: "Refund already completed." };
    if (!["REVIEW_REQUIRED", "VERIFY_FAILED", "INITIATED"].includes(before.status)) {
      return { note: `Refund is ${before.status}; provider verification is not needed.` };
    }
    const outcome = await this.refunds.verifyStuckRefundForAdmin(refundId);
    if (outcome.status === "COMPLETED") return { note: "Provider confirmed the refund is completed." };
    if (outcome.status === "ACCEPTED") return { note: "Provider accepted the refund; still processing." };
    const message = "message" in outcome ? outcome.message : "Provider has not confirmed this refund yet.";
    throw new Error(message);
  }
}