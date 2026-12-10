import { ConflictException, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { createHash } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { restoreOrderItemStock } from "../../database/stock-restore";
import { withSerializableRetry } from "../../database/serializable-retry";
import { PromotionsService } from "../promotions/promotions.service";

const SERVER_ACCEPTANCE_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Admin-side order actions. Cash-on-delivery orders are held here until an
 * Admin confirms them, and the same service builds the invoice that Admin and
 * sellers print.
 */
@Injectable()
export class AdminOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly promotions: PromotionsService,
  ) {}

  private async authorize(authorization?: string) {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("An administrator session is required.");
    const tokenHash = createHash("sha256").update(match[1]).digest("hex");
    const session = await this.prisma.customerSession.findFirst({
      where: {
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { isActive: true, role: { in: ["ADMIN", "STAFF"] } },
      },
      select: { id: true, userId: true },
    });
    if (!session) throw new UnauthorizedException("An active administrator session is required.");
    await this.prisma.customerSession.updateMany({
      where: { id: session.id, revokedAt: null },
      data: { lastUsedAt: new Date() },
    });
    return session;
  }

  /**
   * Confirm or decline a cash-on-delivery order. Confirm starts the 24-hour
   * seller acceptance window. Decline cancels the order and returns stock.
   */
  async invoice(authorization: string | undefined, orderId: string) {
    await this.authorize(authorization);
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        user: { select: { id: true, name: true, phone: true, email: true } },
        mfsPayments: { orderBy: { createdAt: "desc" }, select: { platform: true, trxId: true, amountPaisa: true, status: true, verifiedAt: true } },
        sellerOrders: {
          include: {
            seller: { select: { storeName: true, storeSlug: true } },
            items: { orderBy: { id: "asc" } },
          },
        },
      },
    });
    if (!order) throw new NotFoundException("Order not found.");
    return {
      invoice: {
        number: `ANAN-${order.id.slice(-8).toUpperCase()}`,
        issuedAt: new Date().toISOString(),
        order: {
          id: order.id,
          createdAt: order.createdAt.toISOString(),
          status: order.status,
          paymentMethod: order.paymentMethod,
          paymentStatus: order.paymentStatus,
          promoCode: order.promoCode,
        },
        customer: order.user,
        address: order.addressSnapshot,
        payments: order.mfsPayments.map((payment) => ({
          platform: payment.platform,
          trxId: payment.trxId,
          amountPaisa: payment.amountPaisa.toString(),
          status: payment.status,
          verifiedAt: payment.verifiedAt?.toISOString() ?? null,
        })),
        sellerOrders: order.sellerOrders.map((sellerOrder) => ({
          id: sellerOrder.id,
          storeName: sellerOrder.seller.storeName,
          storeSlug: sellerOrder.seller.storeSlug,
          status: sellerOrder.status,
          subtotalPaisa: sellerOrder.subtotalPaisa.toString(),
          deliveryFeePaisa: sellerOrder.deliveryFeePaisa.toString(),
          items: sellerOrder.items.map((line) => ({
            id: line.id,
            productNameEn: line.productNameEn,
            productNameBn: line.productNameBn,
            variantColorName: line.variantColorName,
            variantSize: line.variantSize,
            variantSku: line.variantSku,
            quantity: line.quantity,
            unitPricePaisa: line.unitPricePaisa.toString(),
            lineTotalPaisa: line.lineTotalPaisa.toString(),
          })),
        })),
        subtotalPaisa: order.subtotalPaisa.toString(),
        discountPaisa: order.discountPaisa.toString(),
        deliveryFeePaisa: order.deliveryFeePaisa.toString(),
        totalPaisa: order.totalPaisa.toString(),
      },
    };
  }
}
