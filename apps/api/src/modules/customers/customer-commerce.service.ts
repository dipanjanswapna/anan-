import { BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { Prisma, type OrderStatus } from "@prisma/client";
import { createHash } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { OutboxService } from "../../database/outbox.service";
import { restoreOrderItemStock } from "../../database/stock-restore";
import { syncParentOrderStatus } from "../../database/order-lifecycle";
import { computeItemCancelLine, computePartialCancelTotals, computeReturnLineRefund, reduceSellerOrderMoney } from "./order-money";
import { reserveCartStock } from "../../database/cart-stock";
import { PromotionsService } from "../promotions/promotions.service";
import { withSerializableRetry } from "../../database/serializable-retry";
import { CartItemDto } from "./dto/cart-item.dto";
import { assertPhoneVerified, lockSessionForWrite } from "./customer-session";
import { CheckoutDto, CheckoutQuoteDto } from "./dto/checkout.dto";
import { resolveDeliveryRate } from "./delivery-pricing";
import { parseWeightGrams, quotePublicDelivery } from "../delivery/public-delivery-quote";
import { assertNotPreOrder } from "../preorder/preorder-policy";
import {
  priceShipmentDelivery,
  type DeliverySubsidy as EngineSubsidy,
  type MinOrderRuleInput,
  type ProductDeliveryRuleInput,
  type ShipmentLineForDelivery,
} from "./free-delivery-engine";
import { serializePrice } from "../promotions/pricing-engine";
import { LoyaltyService, PAISA_PER_POINT_VALUE } from "./loyalty.service";
import { platformFundedShare } from "./platform-funding";
import { readProofs } from "../finance/payment-journal";
import { effectiveCommissionRate } from "../finance/commission-rate";
import { BkashClient } from "../payments/bkash.client";
import {
  buildOrderHistory,
  buildOrderHistoryCounts,
  orderHistoryOrderBy,
  orderHistoryWhere,
  parseOrderHistoryQuery,
} from "./order-history";

@Injectable()
export class CustomerCommerceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService,
    private readonly promotions: PromotionsService,
    private readonly loyalty: LoyaltyService = new LoyaltyService(),
  ) {}

  private imageUrl(storageKey: string) {
    const bucket = process.env.AWS_S3_BUCKET;
    const region = process.env.AWS_REGION;
    const base = (
      process.env.MEDIA_PUBLIC_BASE_URL ||
      (bucket && region ? `https://${bucket}.s3.${region}.amazonaws.com` : "")
    ).replace(/\/$/, "");
    return base ? `${base}/${storageKey.split("/").map(encodeURIComponent).join("/")}` : null;
  }

  private primaryImage(images: Array<{ storageKey: string; altText: string }>) {
    const image = images[0];
    return image ? { url: this.imageUrl(image.storageKey), altText: image.altText } : null;
  }

  private async customerSession(authorization?: string): Promise<{ id: string; userId: string }> {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("A valid customer session is required.");
    const tokenHash = createHash("sha256").update(match[1]).digest("hex");
    const session = await this.prisma.customerSession.findFirst({
      where: { tokenHash, revokedAt: null, expiresAt: { gt: new Date() }, user: { role: "CUSTOMER", isActive: true } },
      select: { id: true, userId: true },
    });
    if (!session) throw new UnauthorizedException("Your session has expired. Please sign in again.");
    await this.prisma.customerSession.updateMany({ where: { id: session.id, revokedAt: null }, data: { lastUsedAt: new Date() } });
    return session;
  }

  private async customerId(authorization?: string): Promise<string> {
    return (await this.customerSession(authorization)).userId;
  }

  private async eligibleProduct(productId: string) {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, status: "APPROVED", seller: { status: "APPROVED" }, category: { isActive: true } },
      select: { id: true, nameEn: true, nameBn: true, slug: true, pricePaisa: true, stockOnHand: true, seller: { select: { storeName: true, storeSlug: true } } },
    });
    if (!product) throw new NotFoundException("This product is not available.");
    return product;
  }

  /**
   * Resolve the colour/size line a cart request is referring to.
   *
   * A product with variants must be added with an explicit variant, and an
   * invalid or foreign variant is rejected rather than guessed: silently
   * picking a variant would ship the wrong SKU. A product without variants
   * must not receive one either.
   */
  private async resolveVariant(
    tx: Prisma.TransactionClient,
    productId: string,
    variantCount: number,
    variantId?: string,
  ) {
    if (!variantId) {
      if (variantCount > 0) throw new BadRequestException("Choose a colour and size before adding this product.");
      return null;
    }
    if (variantCount === 0) throw new BadRequestException("This product does not have colour or size options.");
    const variant = await tx.productVariant.findFirst({
      where: { id: variantId, productId },
      select: { id: true, colorName: true, size: true, sku: true, stockOnHand: true },
    });
    if (!variant) throw new BadRequestException("That colour and size is not available for this product.");
    return variant;
  }

  async getCart(authorization?: string) {
    const userId = await this.customerId(authorization);
    const items = await this.prisma.cartItem.findMany({
      where: { userId },
      orderBy: { updatedAt: "desc" },
      include: {
        variant: { select: { id: true, colorName: true, size: true, sku: true, stockOnHand: true, pricePaisa: true } },
        product: {
          select: {
            id: true, nameEn: true, nameBn: true, slug: true, pricePaisa: true, compareAtPricePaisa: true, stockOnHand: true, status: true,
            seller: { select: { id: true, status: true, storeName: true, storeSlug: true } },
            category: { select: { isActive: true } },
            images: { where: { status: "APPROVED" }, orderBy: { sortOrder: "asc" }, take: 1, select: { storageKey: true, altText: true } },
          },
        },
      },
    });
    const available = items.filter((item) => item.product.status === "APPROVED" && item.product.seller.status === "APPROVED" && item.product.category.isActive);
    // Product-rule targets that actually waive delivery at checkout, so the
    // cart badge is never a free-floating label.
    const now = new Date();
    const activeProductRules = await this.prisma.deliveryFreeRule.findMany({
      where: {
        kind: "PRODUCT",
        isActive: true,
        // Only approved rules price at checkout; a pending seller offer must
        // not show a FREE DELIVERY badge the order will not honour.
        status: "ACTIVE",
        AND: [
          { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
          { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
        ],
      },
      include: { targets: { where: { mode: "INCLUDE" } } },
    });
    const freeDeliveryKeys = new Set<string>();
    for (const rule of activeProductRules) {
      for (const target of rule.targets) {
        if (target.kind === "PRODUCT") freeDeliveryKeys.add(`${rule.sellerId ?? "*"}:${target.targetId}`);
      }
    }
    const hasFreeDeliveryRule = (product: { id: string; seller: { id: string } }) =>
      freeDeliveryKeys.has(`*:${product.id}`) || freeDeliveryKeys.has(`${product.seller.id}:${product.id}`);
    const stockFor = (item: (typeof available)[number]) => (item.variant ? item.variant.stockOnHand : item.product.stockOnHand);
    // The exact colour/size row can override the product price; the checkout
    // charges the same effective price (pricedCheckout), so cart and order agree.
    const priceFor = (item: (typeof available)[number]) => item.variant?.pricePaisa ?? item.product.pricePaisa;
    const subtotalPaisa = available.reduce((sum, item) => sum + priceFor(item) * BigInt(item.quantity), 0n);
    return {
      items: available.map((item) => {
        const { product, variant, ...line } = item;
        const stock = stockFor(item);
        const price = priceFor(item);
        return {
          ...line,
          unitPricePaisa: price.toString(),
          variant: variant
            ? { id: variant.id, colorName: variant.colorName, size: variant.size, sku: variant.sku }
            : null,
          product: {
            id: product.id,
            nameEn: product.nameEn,
            nameBn: product.nameBn,
            slug: product.slug,
            // The effective unit price is variant-aware; the cart UI multiplies it.
            pricePaisa: price.toString(),
            compareAtPricePaisa: product.compareAtPricePaisa?.toString() ?? null,
            stockOnHand: stock,
            image: this.primaryImage(product.images),
            freeDelivery: hasFreeDeliveryRule(product),
            seller: { storeName: product.seller.storeName, storeSlug: product.seller.storeSlug },
          },
          available: stock >= item.quantity,
          maxQuantity: stock,
        };
      }),
      subtotalPaisa: subtotalPaisa.toString(),
      itemCount: available.reduce((sum, item) => sum + item.quantity, 0),
    };
  }

  async addCartItem(authorization: string | undefined, productId: string, input: CartItemDto) {
    const userId = await this.customerId(authorization);
    const result = await withSerializableRetry(this.prisma, async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: productId, status: "APPROVED", seller: { status: "APPROVED" }, category: { isActive: true } },
        select: { stockOnHand: true, _count: { select: { variants: true } }, preOrderCampaign: { select: { status: true } } },
      });
      if (!product) throw new NotFoundException("This product is not available.");
      assertNotPreOrder(product.preOrderCampaign?.status);
      const variant = await this.resolveVariant(tx, productId, product._count.variants, input.variantId);
      const stock = variant ? variant.stockOnHand : product.stockOnHand;
      const variantId = variant?.id ?? null;
      const existing = await tx.cartItem.findFirst({ where: { userId, productId, variantId } });
      const quantity = (existing?.quantity ?? 0) + input.quantity;
      if (stock < quantity) {
        throw new BadRequestException(
          variant
            ? `Only ${stock} left in ${variant.colorName}, size ${variant.size}.`
            : "Requested quantity exceeds available stock.",
        );
      }
      try {
        return existing
          ? tx.cartItem.update({ where: { id: existing.id }, data: { quantity } })
          : tx.cartItem.create({ data: { userId, productId, variantId, quantity: input.quantity } });
      } catch (error) {
        // A concurrent insert can win the partial unique index race; fold the
        // two lines together instead of surfacing a raw constraint violation.
        if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
          const again = await tx.cartItem.findFirst({ where: { userId, productId, variantId } });
          if (again) {
            const mergedQuantity = again.quantity + input.quantity;
            if (stock < mergedQuantity) {
              throw new BadRequestException(
                variant
                  ? `Only ${stock} left in ${variant.colorName}, size ${variant.size}.`
                  : "Requested quantity exceeds available stock.",
              );
            }
            return tx.cartItem.update({ where: { id: again.id }, data: { quantity: mergedQuantity } });
          }
        }
        throw error;
      }
    });
    return { item: result, message: "Added to your cart." };
  }

  async updateCartItem(authorization: string | undefined, productId: string, input: CartItemDto) {
    const userId = await this.customerId(authorization);
    const item = await withSerializableRetry(this.prisma, async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: productId, status: "APPROVED", seller: { status: "APPROVED" }, category: { isActive: true } },
        select: { stockOnHand: true, _count: { select: { variants: true } }, preOrderCampaign: { select: { status: true } } },
      });
      if (!product) throw new NotFoundException("This product is not available.");
      assertNotPreOrder(product.preOrderCampaign?.status);
      const variant = await this.resolveVariant(tx, productId, product._count.variants, input.variantId);
      const stock = variant ? variant.stockOnHand : product.stockOnHand;
      if (input.quantity > stock) {
        throw new BadRequestException(
          variant
            ? `Only ${stock} left in ${variant.colorName}, size ${variant.size}.`
            : "Requested quantity exceeds available stock.",
        );
      }
      const existing = await tx.cartItem.findFirst({ where: { userId, productId, variantId: variant?.id ?? null } });
      if (!existing) throw new NotFoundException("Cart item not found.");
      return tx.cartItem.update({ where: { id: existing.id }, data: { quantity: input.quantity } });
    });
    return { item, message: "Cart quantity updated." };
  }

  async removeCartItem(authorization: string | undefined, productId: string, variantId?: string) {
    const userId = await this.customerId(authorization);
    // With a variantId exactly one line is removed. Without one, every line of
    // that product goes (the legacy single-line behaviour, and an explicit
    // "remove product" action).
    const result = await this.prisma.cartItem.deleteMany({
      where: { userId, productId, ...(variantId ? { variantId } : {}) },
    });
    return { removed: result.count > 0, message: "Cart item removed." };
  }

  async getWishlist(authorization?: string) {
    const userId = await this.customerId(authorization);
    const items = await this.prisma.wishlistItem.findMany({
      where: { userId, product: { status: "APPROVED", seller: { status: "APPROVED" }, category: { isActive: true } } },
      orderBy: { createdAt: "desc" },
      include: { product: { select: { id: true, nameEn: true, nameBn: true, slug: true, pricePaisa: true, compareAtPricePaisa: true, stockOnHand: true, seller: { select: { storeName: true, storeSlug: true } }, images: { where: { status: "APPROVED" }, orderBy: { sortOrder: "asc" }, take: 1, select: { storageKey: true, altText: true } } } } },
    });
    return { items: items.map(({ product, ...item }) => ({ ...item, product: { id: product.id, nameEn: product.nameEn, nameBn: product.nameBn, slug: product.slug, pricePaisa: product.pricePaisa.toString(), compareAtPricePaisa: product.compareAtPricePaisa?.toString() ?? null, stockOnHand: product.stockOnHand, image: this.primaryImage(product.images), seller: { storeName: product.seller.storeName, storeSlug: product.seller.storeSlug } } })) };
  }

  async addWishlistItem(authorization: string | undefined, productId: string) {
    const userId = await this.customerId(authorization);
    await this.eligibleProduct(productId);
    await this.prisma.wishlistItem.upsert({
      where: { userId_productId: { userId, productId } },
      create: { userId, productId }, update: {},
    });
    return { saved: true, message: "Added to your wishlist." };
  }

  async removeWishlistItem(authorization: string | undefined, productId: string) {
    const userId = await this.customerId(authorization);
    const result = await this.prisma.wishlistItem.deleteMany({ where: { userId, productId } });
    return { removed: result.count === 1, message: "Removed from your wishlist." };
  }

  /**
   * Public product-page check for one postcode: the real delivery fee and
   * window for a destination division, priced by the same engine the checkout
   * uses (zone fee + weight steps + free-delivery rules). It reveals nothing
   * private — only a public price for a public destination the caller typed.
   */
  async postcodeCheck(
    postcode: string,
    division: string | null | undefined,
    subtotalPaisa?: string,
    weightGrams?: string,
    productId?: string,
    variantId?: string,
    categoryId?: string,
    sellerId?: string,
  ) {
    const code = (postcode ?? "").trim();
    if (!/^\d{4}$/.test(code)) throw new BadRequestException("Enter a 4-digit Bangladeshi postcode.");
    const subtotal = subtotalPaisa && /^\d{1,18}$/.test(subtotalPaisa) ? BigInt(subtotalPaisa) : 0n;
    const rates = await this.prisma.deliveryRate.findMany({
      where: { active: true },
      select: { division: true, feePaisa: true, freeAboveSubtotalPaisa: true, weightFeePerStepPaisa: true, minDays: true, maxDays: true },
    });
    const rate = resolveDeliveryRate(rates, division);
    if (!rate) {
      return {
        postcode: code,
        division: division?.trim() || null,
        feePaisa: null,
        feePaisaBase: null,
        weightFeePaisa: null,
        feeBeforeDiscountPaisa: null,
        freeAboveSubtotalPaisa: null,
        freeShippingApplied: false,
        billableWeightGrams: null,
        subsidy: null,
        minDays: null,
        maxDays: null,
      };
    }
    const now = new Date();
    const rules = await this.prisma.deliveryFreeRule.findMany({
      where: {
        isActive: true,
        status: "ACTIVE",
        AND: [
          { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
          { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
        ],
      },
      include: { targets: true },
    });
    const clamp = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim().slice(0, 80) : null);
    const estimate = quotePublicDelivery({
      rate,
      subtotalPaisa: subtotal,
      weightGrams: parseWeightGrams(weightGrams),
      product: { productId: clamp(productId), variantId: clamp(variantId), categoryId: clamp(categoryId), sellerId: clamp(sellerId) },
      minOrderRules: rules,
      productRules: rules,
    });
    return {
      postcode: code,
      division: division?.trim() || null,
      feePaisa: estimate.feePaisa.toString(),
      feePaisaBase: estimate.baseFeePaisa.toString(),
      weightFeePaisa: estimate.weightFeePaisa.toString(),
      feeBeforeDiscountPaisa: estimate.feeBeforeDiscountPaisa.toString(),
      freeAboveSubtotalPaisa: rate.freeAboveSubtotalPaisa?.toString() ?? null,
      freeShippingApplied: estimate.freeShippingApplied,
      billableWeightGrams: estimate.billableWeightGrams,
      subsidy: estimate.subsidy
        ? { source: estimate.subsidy.source, ruleId: estimate.subsidy.ruleId, amountPaisa: estimate.subsidy.amountPaisa.toString(), funding: estimate.subsidy.funding }
        : null,
      minDays: estimate.minDays,
      maxDays: estimate.maxDays,
    };
  }

  /** Active delivery rate for an address division, read from the delivery table. */
  private async deliveryRateFor(tx: Prisma.TransactionClient, division: string) {
    const rates = await tx.deliveryRate.findMany({
      where: { active: true },
      // The weight step fee must be selected here: the delivery engine charges
      // it per started 500 g, and the Admin pricing screen configures it.
      select: { division: true, feePaisa: true, freeAboveSubtotalPaisa: true, weightFeePerStepPaisa: true, minDays: true, maxDays: true },
    });
    const rate = resolveDeliveryRate(rates, division);
    if (!rate) {
      // Fail closed: a missing rate must not silently ship for free.
      throw new ServiceUnavailableException("Delivery charges are not configured for this address yet.");
    }
    return rate;
  }

  /**
   * Price a cart for a delivery address without writing anything.
   *
   * Availability, variant price, promotions and per-seller delivery are all
   * resolved here. `checkout` and `quoteCheckout` share this function, so the
   * amount shown on the checkout page and the amount stored on the order can
   * never drift apart.
   */
  private async pricedCheckout(
    tx: Prisma.TransactionClient,
    userId: string,
    input: { addressId: string; promoCode?: string; paymentMethod?: string | null; loyaltyPoints?: number },
  ) {
    const address = await tx.customerAddress.findFirst({ where: { id: input.addressId, userId } });
    if (!address) throw new NotFoundException("Please select one of your saved delivery addresses.");

    const cart = await tx.cartItem.findMany({
      where: { userId },
      include: {
        // Purchase-price and stock authority is the exact colour/size row.
        variant: { select: { id: true, productId: true, colorName: true, size: true, sku: true, stockOnHand: true, pricePaisa: true } },
        product: {
          include: {
            seller: true,
            category: true,
            _count: { select: { variants: true } },
            preOrderCampaign: { select: { status: true } },
          },
        },
      },
      orderBy: { createdAt: "asc" },
    });
    if (!cart.length) throw new BadRequestException("Your cart is empty.");
    // Backend rule: a listing that is running a pre-order cannot be bought
    // through the normal cart, even if it was added before the campaign opened.
    for (const item of cart) {
      assertNotPreOrder(item.product.preOrderCampaign?.status);
    }

    const deliveryRate = await this.deliveryRateFor(tx, address.division);
    // Commission snapshot: a store rate of 0 means "not set", so the store
    // follows the platform default. Snapshotting the effective rate keeps past
    // orders immune to later rate changes and stops a zero-rate store from
    // shipping orders with no commission.
    // Ensure the policy row exists so a store that follows the platform
    // default always has a real default to follow, even on a fresh database.
    const commissionPolicy = await tx.commissionPolicy.upsert({
      where: { id: "platform" },
      create: { id: "platform" },
      update: {},
      select: { defaultRateBps: true },
    });
    const effectiveRate = (storeRateBps: number) => effectiveCommissionRate(storeRateBps, commissionPolicy?.defaultRateBps ?? 0);
    const unitPriceOf = (item: (typeof cart)[number]) => item.variant?.pricePaisa ?? item.product.pricePaisa;

    let subtotalPaisa = 0n;
    type PricedLine = {
      productId: string;
      variantId: string | null;
      variantColorName: string | null;
      variantSize: string | null;
      variantSku: string | null;
      productNameEn: string;
      productNameBn: string | null;
      quantity: number;
      unitPricePaisa: bigint;
      lineTotalPaisa: bigint;
      discountPaisa: bigint;
      lineKey: string;
    };
    type PricedGroup = {
      sellerId: string;
      storeName: string;
      commissionRateBps: number;
      subtotalPaisa: bigint;
      /// Discount paid by ANAN (platform campaigns, loyalty points).
      platformFundedDiscountPaisa: bigint;
      deliveryFeePaisa: bigint;
      baseFeePaisa: bigint;
      shippingDiscountPaisa: bigint;
      couponShippingDiscountPaisa: bigint;
      subsidy: EngineSubsidy | null;
      billableWeightGrams: number;
      freeShippingApplied: boolean;
      minDays: number;
      maxDays: number;
      lines: PricedLine[];
    };
    const groups = new Map<string, PricedGroup>();
    for (const item of cart) {
      const product = item.product;
      if (product.status !== "APPROVED" || product.seller.status !== "APPROVED" || !product.category.isActive) {
        throw new BadRequestException(`"${product.nameEn}" is no longer available. Remove it from your cart and try again.`);
      }
      // A line added before variant-aware checkout cannot be mapped to a
      // colour/size safely, so it is sent back for an explicit choice
      // instead of being assigned an arbitrary variant.
      if (product._count.variants > 0 && !item.variant) {
        throw new BadRequestException(
          `Choose a colour and size for "${product.nameEn}". Remove it from your cart and add it again.`,
        );
      }
      if (item.variant && item.variant.productId !== product.id) {
        throw new BadRequestException(`The selected colour and size for "${product.nameEn}" is no longer available.`);
      }
      const stockOnHand = item.variant ? item.variant.stockOnHand : product.stockOnHand;
      if (stockOnHand < item.quantity) {
        throw new BadRequestException(
          item.variant
            ? `Only ${stockOnHand} left in ${item.variant.colorName}, size ${item.variant.size}. Please update your cart.`
            : `Insufficient stock for "${product.nameEn}". Please update your cart.`,
        );
      }
      const unitPricePaisa = unitPriceOf(item);
      const lineTotalPaisa = unitPricePaisa * BigInt(item.quantity);
      subtotalPaisa += lineTotalPaisa;
      // Two variants of the same product are two distinct promotion lines.
      const lineKey = `${product.id}:${item.variant?.id ?? "base"}`;
      const existing = groups.get(product.sellerId);
      const line: PricedLine = {
        productId: product.id,
        variantId: item.variant?.id ?? null,
        variantColorName: item.variant?.colorName ?? null,
        variantSize: item.variant?.size ?? null,
        variantSku: item.variant?.sku ?? null,
        productNameEn: product.nameEn,
        productNameBn: product.nameBn,
        quantity: item.quantity,
        unitPricePaisa,
        lineTotalPaisa,
        discountPaisa: 0n,
        lineKey,
      };
      groups.set(product.sellerId, {
        sellerId: product.sellerId,
        storeName: product.seller.storeName,
        commissionRateBps: effectiveRate(product.seller.commissionRateBps),
        subtotalPaisa: 0n,
        platformFundedDiscountPaisa: 0n,
        deliveryFeePaisa: 0n,
        baseFeePaisa: deliveryRate.feePaisa,
        shippingDiscountPaisa: 0n,
        couponShippingDiscountPaisa: 0n,
        subsidy: null,
        billableWeightGrams: 0,
        freeShippingApplied: false,
        minDays: deliveryRate.minDays,
        maxDays: deliveryRate.maxDays,
        lines: existing ? existing.lines.concat(line) : [line],
      });
    }

    // Price the whole cart through the shared engine. Product, campaign,
    // promo and loyalty discounts are all resolved here, inside the same
    // transaction that creates the order.
    const quote = await this.promotions.quote(tx, {
      userId,
      channel: "PHYSICAL",
      promoCode: input.promoCode,
      paymentMethod: input.paymentMethod ?? null,
      lines: cart.map((item) => ({
        key: `${item.productId}:${item.variant?.id ?? "base"}`,
        channel: "PHYSICAL" as const,
        productId: item.product.id,
        categoryId: item.product.categoryId,
        sellerId: item.product.sellerId,
        name: item.product.nameEn,
        unitPricePaisa: unitPriceOf(item),
        quantity: item.quantity,
      })),
    });
    const priced = new Map(quote.price.lines.map((line) => [line.key, line]));
    let deliveryFeePaisa = 0n;
    const pricedGroups: PricedGroup[] = [];
    for (const group of groups.values()) {
      group.subtotalPaisa = 0n;
      for (const line of group.lines) {
        const discountPaisa = priced.get(line.lineKey)?.discountPaisa ?? 0n;
        line.discountPaisa = discountPaisa;
        // Seller payouts follow the discounted line value, never the gross.
        group.subtotalPaisa += line.lineTotalPaisa - discountPaisa;
      }
      // A platform-owned campaign is funded by ANAN, so the seller still
      // earns it. The share is snapshotted on the seller order and added back
      // to the commission base at delivery; seller coupons are not included.
      group.platformFundedDiscountPaisa = platformFundedShare(
        quote.price.applications.map((application) => ({
          campaignId: application.campaignId,
          amountPaisa: application.amountPaisa,
          lineKeys: application.lineKeys,
        })),
        new Set(quote.platformFundedCampaignIds),
        group.lines.map((line) => ({
          key: line.lineKey,
          lineTotalPaisa: line.lineTotalPaisa,
          discountPaisa: line.discountPaisa,
        })),
      );
      // Each seller ships separately, so delivery is priced per seller
      // shipment: division base fee, weight steps, then the free-delivery
      // engine picks the single highest eligible benefit (minimum order,
      // product offer, or coupon shipping percent). The legacy per-zone
      // threshold still works through a synthetic rule below.
      const now = new Date();
      const freeRules = await tx.deliveryFreeRule.findMany({
        where: {
          isActive: true,
          status: "ACTIVE",
          OR: [{ sellerId: null }, { sellerId: group.sellerId }],
          AND: [
            { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
            { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
          ],
        },
        include: { targets: true },
      });
      const toMinOrderRule = (rule: (typeof freeRules)[number]): MinOrderRuleInput => ({
        id: rule.id,
        thresholdPaisa: rule.thresholdPaisa ?? 0n,
        divisions: rule.divisions,
        sellerIds: rule.targets.filter((t) => t.kind === "SELLER" && t.mode === "INCLUDE").map((t) => t.targetId),
        categoryIds: rule.targets.filter((t) => t.kind === "CATEGORY" && t.mode === "INCLUDE").map((t) => t.targetId),
        maxSubsidyPaisa: rule.maxSubsidyPaisa,
        eligibility: rule.targets.map((t) => ({ kind: t.kind, targetId: t.targetId, mode: t.mode })),
        allowCouponsOnTop: (rule as { allowCouponsOnTop?: boolean }).allowCouponsOnTop ?? true,
        funding: rule.funding === "SELLER" ? "SELLER" : "PLATFORM",
      });
      const toProductRule = (rule: (typeof freeRules)[number]): ProductDeliveryRuleInput => ({
        id: rule.id,
        scope: rule.scope === "WHOLE_SHIPMENT" ? "WHOLE_SHIPMENT" : "ELIGIBLE_SHARE",
        funding: rule.funding,
        sellerSharePercent: rule.sellerSharePercent,
        minQuantity: rule.minQuantity,
        minOrderPaisa: rule.minOrderPaisa,
        maxSubsidyPaisa: rule.maxSubsidyPaisa,
        divisions: rule.divisions,
        productIds: rule.targets.filter((t) => t.kind === "PRODUCT" && t.mode === "INCLUDE").map((t) => t.targetId),
        variantIds: rule.targets.filter((t) => t.kind === "VARIANT" && t.mode === "INCLUDE").map((t) => t.targetId),
        categoryIds: rule.targets.filter((t) => t.kind === "CATEGORY" && t.mode === "INCLUDE").map((t) => t.targetId),
        sellerIds: rule.targets.filter((t) => t.kind === "SELLER" && t.mode === "INCLUDE").map((t) => t.targetId),
        eligibility: rule.targets.map((t) => ({ kind: t.kind, targetId: t.targetId, mode: t.mode })),
        allowCouponsOnTop: (rule as { allowCouponsOnTop?: boolean }).allowCouponsOnTop ?? true,
      });
      const division = address.division;
      const weightFeePerStep = deliveryRate.weightFeePerStepPaisa ?? 0n;
      // Legacy zone threshold becomes a synthetic minimum-order rule so the
      // old behaviour keeps working without a second code path.
      const legacyRule: MinOrderRuleInput | null = deliveryRate.freeAboveSubtotalPaisa !== null
        ? {
            id: `legacy:${deliveryRate.division}`,
            thresholdPaisa: deliveryRate.freeAboveSubtotalPaisa,
            divisions: [],
            sellerIds: [],
            categoryIds: [],
            maxSubsidyPaisa: null,
            eligibility: [],
            funding: "PLATFORM",
          }
        : null;
      const minOrderRules = [
        ...(legacyRule ? [legacyRule] : []),
        ...freeRules.filter((r) => r.kind === "MIN_ORDER").map(toMinOrderRule),
      ];
      const productRules = freeRules.filter((r) => r.kind === "PRODUCT").map(toProductRule);
      const campaignId = (quote as { campaignId?: string }).campaignId ?? (quote.shippingDiscountPercent ? "coupon" : null);
      const engineLines: ShipmentLineForDelivery[] = group.lines.map((line) => {
        const cartItem = cart.find((item) => item.productId === line.productId && (item.variant?.id ?? null) === line.variantId);
        return {
          productId: line.productId,
          variantId: line.variantId,
          categoryId: cartItem?.product.categoryId ?? "",
          sellerId: group.sellerId,
          quantity: line.quantity,
          netPaisa: line.lineTotalPaisa - line.discountPaisa,
          weightGrams: cartItem?.product.weightGrams ?? null,
          lengthMm: cartItem?.product.lengthMm ?? null,
          widthMm: cartItem?.product.widthMm ?? null,
          heightMm: cartItem?.product.heightMm ?? null,
        };
      });
      const couponSellerScoped = (() => {
        type CampaignSellerScope = { sellerProfileId?: string | null };
        const campaign = (quote as { campaign?: CampaignSellerScope }).campaign;
        return campaign?.sellerProfileId ? "SELLER" : "PLATFORM";
      })() as "PLATFORM" | "SELLER";
      const pricedDelivery = priceShipmentDelivery({
        lines: engineLines,
        division,
        feePaisa: deliveryRate.feePaisa,
        minOrderRules,
        productRules,
        couponShippingPercent: quote.shippingDiscountPercent ?? 0,
        couponCampaignId: campaignId,
        couponFunding: couponSellerScoped,
        couponMaxShippingDiscountPaisa: quote.maxShippingDiscountPaisa ?? null,
        couponCombineWithShippingDiscounts: quote.combineWithShippingDiscounts ?? true,
        couponCampaigns: (quote.autoShippingCampaigns ?? [])
          .filter((campaign) => !campaign.sellerProfileId || campaign.sellerProfileId === group.sellerId)
          .map((campaign) => ({
            campaignId: campaign.campaignId,
            shippingDiscountPercent: campaign.shippingDiscountPercent,
            maxShippingDiscountPaisa: campaign.maxShippingDiscountPaisa,
            funding: (campaign.sellerProfileId ? "SELLER" : "PLATFORM") as "PLATFORM" | "SELLER",
            combineWithShippingDiscounts: campaign.combineWithShippingDiscounts ?? true,
          })),
        weightFeePerStepPaisa: weightFeePerStep,
      });
      group.baseFeePaisa = pricedDelivery.baseFeePaisa;
      group.deliveryFeePaisa = pricedDelivery.finalFeePaisa;
      group.shippingDiscountPaisa = pricedDelivery.totalSubsidyPaisa;
      group.couponShippingDiscountPaisa = pricedDelivery.subsidy?.source === "COUPON" ? pricedDelivery.totalSubsidyPaisa : 0n;
      group.subsidy = pricedDelivery.subsidy;
      group.billableWeightGrams = pricedDelivery.billableWeightGrams;
      group.freeShippingApplied = pricedDelivery.freeShippingApplied;
      deliveryFeePaisa += pricedDelivery.finalFeePaisa;
      pricedGroups.push(group);
    }

    // Loyalty points: the shopper chooses how many to spend, the server
    // checks the balance and caps the value at the goods total after promo
    // discounts so points can never make the merchandise negative. The
    // actual debit happens in checkout() with the order transaction; here
    // we only price it so quote and order agree.
    const loyaltyRequested = Number.isInteger(input.loyaltyPoints) && (input.loyaltyPoints ?? 0) > 0 ? (input.loyaltyPoints as number) : 0;
    let loyaltyPointsApplied = 0;
    let loyaltyDiscountPaisa = 0n;
    let loyaltyBalancePaisa = 0n;
    if (loyaltyRequested > 0) {
      const account = await tx.loyaltyAccount.findUnique({ where: { userId }, select: { pointsBalance: true } });
      loyaltyBalancePaisa = BigInt(account?.pointsBalance ?? 0) * PAISA_PER_POINT_VALUE;
      const goodsAfterPromo = quote.price.totalPaisa;
      const maxPointsByGoods = Number(goodsAfterPromo / PAISA_PER_POINT_VALUE);
      loyaltyPointsApplied = Math.min(loyaltyRequested, account?.pointsBalance ?? 0, maxPointsByGoods);
      loyaltyDiscountPaisa = goodsAfterPromo > 0n ? BigInt(loyaltyPointsApplied) * PAISA_PER_POINT_VALUE : 0n;
      if (loyaltyDiscountPaisa > goodsAfterPromo) loyaltyDiscountPaisa = goodsAfterPromo;
      if (loyaltyPointsApplied > 0 && loyaltyDiscountPaisa === 0n) loyaltyPointsApplied = 0;
      // Loyalty points are paid by ANAN, like a platform campaign: split the
      // redemption across sellers so each one still earns the full item value.
      const goodsTotal = pricedGroups.reduce((sum, group) => sum + group.subtotalPaisa, 0n);
      if (loyaltyDiscountPaisa > 0n && goodsTotal > 0n) {
        let assigned = 0n;
        pricedGroups.forEach((group, index) => {
          const part = index === pricedGroups.length - 1
            ? loyaltyDiscountPaisa - assigned
            : (loyaltyDiscountPaisa * group.subtotalPaisa) / goodsTotal;
          group.platformFundedDiscountPaisa += part > group.subtotalPaisa ? group.subtotalPaisa : part;
          assigned += part;
        });
      }
    }

    const totalPaisa = quote.price.totalPaisa + deliveryFeePaisa - loyaltyDiscountPaisa;
    // The last invariant before any money moves: the payable total must be
    // the sum of its parts (goods after every discount, plus delivery, plus
    // delivery fee) and never below zero. If a future pricing rule ever
    // breaks this, checkout fails loudly instead of charging a wrong total.
    const goodsAfterDiscounts = quote.price.totalPaisa - loyaltyDiscountPaisa;
    if (goodsAfterDiscounts < 0n || totalPaisa !== goodsAfterDiscounts + deliveryFeePaisa) {
      throw new BadRequestException("Order total could not be verified. Please review your cart.");
    }

    return {
      address,
      cart,
      groups: pricedGroups,
      quote,
      subtotalPaisa,
      deliveryFeePaisa,
      totalPaisa,
      loyaltyPointsApplied,
      loyaltyDiscountPaisa,
      loyaltyBalancePaisa,
      itemCount: cart.reduce((sum, item) => sum + item.quantity, 0),
    };
  }

  /** Server-authoritative total preview for the checkout page. */
  async quoteCheckout(authorization: string | undefined, input: CheckoutQuoteDto) {
    const userId = await this.customerId(authorization);
    return withSerializableRetry(this.prisma, async (tx) => {
      const priced = await this.pricedCheckout(tx, userId, input);
      const price = serializePrice(priced.quote.price);
      const minDays = Math.min(...priced.groups.map((group) => group.minDays));
      const maxDays = Math.max(...priced.groups.map((group) => group.maxDays));
      return {
        quote: {
          ...price,
          // `totalPaisa` is what the shopper pays: goods after discounts plus delivery.
          totalPaisa: priced.totalPaisa.toString(),
          subtotalPaisa: priced.subtotalPaisa.toString(),
          promoCode: priced.quote.promoCode,
          shippingDiscountPercent: priced.quote.shippingDiscountPercent ?? 0,
          loyaltyPointsApplied: priced.loyaltyPointsApplied,
          loyaltyDiscountPaisa: priced.loyaltyDiscountPaisa.toString(),
          loyaltyBalancePaisa: priced.loyaltyBalancePaisa.toString(),
        },
        delivery: {
          totalPaisa: priced.deliveryFeePaisa.toString(),
          grossFeePaisa: priced.groups.reduce((sum, group) => sum + group.deliveryFeePaisa + group.shippingDiscountPaisa, BigInt(0)).toString(),
          shippingDiscountPaisa: priced.groups.reduce((sum, group) => sum + group.shippingDiscountPaisa, BigInt(0)).toString(),
          minDays,
          maxDays,
          sellers: priced.groups.map((group) => ({
            sellerId: group.sellerId,
            storeName: group.storeName,
            subtotalPaisa: group.subtotalPaisa.toString(),
            deliveryFeePaisa: group.deliveryFeePaisa.toString(),
            grossFeePaisa: (group.deliveryFeePaisa + group.shippingDiscountPaisa).toString(),
            baseFeePaisa: group.baseFeePaisa.toString(),
            shippingDiscountPaisa: group.shippingDiscountPaisa.toString(),
            subsidy: group.subsidy
              ? {
                  source: group.subsidy.source,
                  amountPaisa: group.subsidy.amountPaisa.toString(),
                  funding: group.subsidy.funding,
                  sellerSharePaisa: group.subsidy.sellerSharePaisa.toString(),
                  platformSharePaisa: group.subsidy.platformSharePaisa.toString(),
                }
              : null,
            billableWeightGrams: group.billableWeightGrams,
            freeShippingApplied: group.freeShippingApplied,
            minDays: group.minDays,
            maxDays: group.maxDays,
          })),
        },
        itemCount: priced.itemCount,
      };
    });
  }

  async checkout(authorization: string | undefined, input: CheckoutDto) {
    const { id: sessionId, userId } = await this.customerSession(authorization);
    // Server-side gate: no payable order without a verified number, in both
    // verification policies. It runs before the idempotent replay lookup, so a
    // replayed request can never slip past a revoked verification.
    await assertPhoneVerified(this.prisma, userId);
    const existing = await this.prisma.order.findUnique({
      where: { userId_idempotencyKey: { userId, idempotencyKey: input.idempotencyKey } },
      include: { sellerOrders: { include: { items: true } } },
    });
    if (existing) return { order: this.serializeOrder(existing), replayed: true };

    // Only the payment path is selectable; the amount is always priced here.
    // A personal mobile money method must be switched on by an Admin right now,
    // so turning a platform off in the admin panel also closes checkout.
    const requested = input.paymentMethod ?? "COD";
    const MFS_METHODS = ["BKASH", "NAGAD", "ROCKET", "UPAY"] as const;
    const isMfs = (MFS_METHODS as readonly string[]).includes(requested);
    const isBkashMerchant = requested === "BKASH_MERCHANT";
    if (isBkashMerchant) {
      // Merchant bKash is a hosted API payment, not the personal-number MFS
      // setting. It is offered only when the merchant credentials are set;
      // configuration problems surface here instead of stranding an order.
      try {
        new BkashClient().publicConfig();
      } catch (error) {
        throw new ServiceUnavailableException(error instanceof Error ? error.message : "bKash merchant payment is not available right now.");
      }
    }
    if (isMfs) {
      const setting = await this.prisma.mfsPaymentSetting.findUnique({
        where: { platform: requested as (typeof MFS_METHODS)[number] },
        select: { enabled: true, accountNumber: true },
      });
      if (!setting?.enabled || !setting.accountNumber) {
        throw new ServiceUnavailableException("This payment method is not available right now. Choose cash on delivery or another method.");
      }
    }
    const paymentMethod =
      requested === "SSLCOMMERZ" ? "SSLCOMMERZ" : isBkashMerchant ? "BKASH_MERCHANT" : isMfs ? (requested as "BKASH" | "NAGAD" | "ROCKET" | "UPAY") : "CASH_ON_DELIVERY";

    try {
      const result = await withSerializableRetry(this.prisma, async (tx) => {
        // The session is checked again inside the writing transaction, behind
        // the lock every revoke takes. A sign-out that committed while this
        // request was being prepared stops the order here, so a revoked
        // session can never place one.
        await lockSessionForWrite(tx, sessionId);
        const replay = await tx.order.findUnique({
          where: { userId_idempotencyKey: { userId, idempotencyKey: input.idempotencyKey } },
          include: { sellerOrders: { include: { items: true } } },
        });
        if (replay) return { order: replay, priced: null, replayed: true };

        const priced = await this.pricedCheckout(tx, userId, { ...input, paymentMethod });
        const { address, groups, quote, subtotalPaisa, deliveryFeePaisa, totalPaisa } = priced;
        // Every order goes straight to the seller. The seller calls the buyer
        // when needed; Admin does not approve orders.
        const cod = paymentMethod === "CASH_ON_DELIVERY";
        const created = await tx.order.create({
          data: {
            userId,
            idempotencyKey: input.idempotencyKey,
            status: "PENDING_SELLER_ACCEPTANCE",
            paymentMethod,
            paymentStatus: "UNPAID",
            subtotalPaisa,
            discountPaisa: quote.price.discountPaisa,
            loyaltyPointsSpent: priced.loyaltyPointsApplied,
            loyaltyDiscountPaisa: priced.loyaltyDiscountPaisa,
            promoCode: quote.promoCode,
            deliveryFeePaisa,
            totalPaisa,
            addressSnapshot: {
              recipientName: address.recipientName,
              phone: address.phone,
              division: address.division,
              district: address.district,
              upazila: address.upazila,
              area: address.area,
              addressLine: address.addressLine,
              postalCode: address.postalCode,
              label: address.label,
            },
          },
        });

        // Loyalty debit: inside the order transaction so an order rollback
        // returns the points. spendForOrder re-checks the balance with a
        // conditional update, so a concurrent spend cannot overdraw.
        if (priced.loyaltyPointsApplied > 0) {
          await this.loyalty.spendForOrder(tx, userId, created.id, priced.loyaltyPointsApplied);
        }

        for (const group of groups) {
          const sellerOrder = await tx.sellerOrder.create({
            data: {
              orderId: created.id,
              sellerId: group.sellerId,
              commissionRateBps: group.commissionRateBps,
              subtotalPaisa: group.subtotalPaisa,
              platformFundedDiscountPaisa: group.platformFundedDiscountPaisa,
              deliveryFeePaisa: group.deliveryFeePaisa,
              deliveryBaseFeePaisa: group.baseFeePaisa,
              deliverySubsidyPaisa: group.shippingDiscountPaisa,
              billableWeightGrams: group.billableWeightGrams,
              status: "PENDING_ACCEPTANCE",
              acceptanceDeadlineAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
            },
          });
          await tx.orderItem.createMany({
            data: group.lines.map(({ lineKey: _lineKey, ...line }) => ({ ...line, orderId: created.id, sellerOrderId: sellerOrder.id })),
          });
          if (group.subsidy) {
            await tx.deliverySubsidy.create({
              data: {
                orderId: created.id,
                sellerOrderId: sellerOrder.id,
                sellerId: group.sellerId,
                source: group.subsidy.source,
                ruleId: group.subsidy.ruleId && !group.subsidy.ruleId.startsWith("legacy:") ? group.subsidy.ruleId : null,
                campaignId: group.subsidy.campaignId && group.subsidy.campaignId !== "coupon" ? group.subsidy.campaignId : null,
                weightSharePaisa: group.subsidy.weightSharePaisa,
                amountPaisa: group.subsidy.amountPaisa,
                funding: group.subsidy.funding,
                sellerSharePaisa: group.subsidy.sellerSharePaisa,
                platformSharePaisa: group.subsidy.platformSharePaisa,
                baseFeePaisa: group.baseFeePaisa,
                finalFeePaisa: group.deliveryFeePaisa,
                billableWeightGrams: group.billableWeightGrams,
              },
            });
          }
        }

        await this.promotions.applyToOrder(tx, {
          quote,
          userId,
          channel: "PHYSICAL",
          orderKey: `PHYSICAL:${created.id}`,
          orderId: created.id,
          paymentMethod,
          // Cash on delivery has no online payment step, so placement is the
          // payment commitment; cancellation restores the redemption. An online
          // or mobile money order keeps the coupon RESERVED until the payment is
          // verified, and a failed payment releases it again.
          commitNow: paymentMethod === "CASH_ON_DELIVERY",
          commitReason: paymentMethod === "CASH_ON_DELIVERY" ? "CASH_ON_DELIVERY" : "PAYMENT_PENDING",
        });

        await reserveCartStock(tx, priced.cart);

        await tx.cartItem.deleteMany({ where: { userId } });
        // Enqueued inside the same transaction: the event and the order commit
        // or roll back together, so no confirmed order can miss its event.
        await this.outbox.enqueue(
          {
            eventType: "ORDER_PLACED",
            aggregateType: "ORDER",
            aggregateId: created.id,
            dedupeKey: `order-placed:${created.id}`,
            payload: {
              orderId: created.id,
              totalPaisa: totalPaisa.toString(),
              deliveryFeePaisa: deliveryFeePaisa.toString(),
              sellerOrderCount: groups.length,
              itemCount: priced.itemCount,
            },
          },
          tx,
        );
        return {
          order: await tx.order.findUniqueOrThrow({
            where: { id: created.id },
            include: { sellerOrders: { include: { items: true } } },
          }),
          priced,
          replayed: false,
        };
      });

      if (result.replayed) {
        // A duplicate that reached the in-transaction replay lookup is a
        // replay: report the existing order, not a new checkout.
        return {
          order: this.serializeOrder(result.order),
          replayed: true,
        };
      }
      return {
        order: this.serializeOrder(result.order),
        replayed: false,
        // The browser starts the hosted checkout only after the order exists,
        // so a cancelled gateway page still leaves a traceable order.
        payment: { method: paymentMethod, requiresOnlinePayment: paymentMethod === "SSLCOMMERZ" || paymentMethod === "BKASH_MERCHANT", provider: paymentMethod === "BKASH_MERCHANT" ? "BKASH" : paymentMethod === "SSLCOMMERZ" ? "SSLCOMMERZ" : null },
      };
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
        const replay = await this.prisma.order.findUnique({
          where: { userId_idempotencyKey: { userId, idempotencyKey: input.idempotencyKey } },
          include: { sellerOrders: { include: { items: true } } },
        });
        if (replay) return { order: this.serializeOrder(replay), replayed: true };
      }
      throw error;
    }
  }

  private serializeOrder<T extends { subtotalPaisa: bigint; discountPaisa?: bigint; deliveryFeePaisa: bigint; totalPaisa?: bigint; sellerOrders: Array<{ subtotalPaisa: bigint; platformFundedDiscountPaisa?: bigint; deliveryFeePaisa: bigint; items: Array<{ unitPricePaisa: bigint; lineTotalPaisa: bigint; discountPaisa?: bigint }> }> }>(order: T) {
    return {
      ...order,
      subtotalPaisa: order.subtotalPaisa.toString(),
      ...("discountPaisa" in order ? { discountPaisa: order.discountPaisa?.toString() ?? "0" } : {}),
      deliveryFeePaisa: order.deliveryFeePaisa.toString(),
      ...("totalPaisa" in order ? { totalPaisa: order.totalPaisa?.toString() } : {}),
      sellerOrders: order.sellerOrders.map((sellerOrder) => ({
        ...sellerOrder,
        subtotalPaisa: sellerOrder.subtotalPaisa.toString(),
        platformFundedDiscountPaisa: (sellerOrder.platformFundedDiscountPaisa ?? 0n).toString(),
        deliveryFeePaisa: sellerOrder.deliveryFeePaisa.toString(),
        items: sellerOrder.items.map((item) => ({
          ...item,
          unitPricePaisa: item.unitPricePaisa.toString(),
          lineTotalPaisa: item.lineTotalPaisa.toString(),
          ...("discountPaisa" in item ? { discountPaisa: item.discountPaisa?.toString() ?? "0" } : {}),
        })),
      })),
    };
  }


  async cancelOrder(
    authorization: string | undefined,
    id: string,
    input?: { sellerOrderIds?: string[]; items?: Array<{ orderItemId: string; quantity: number }> },
  ) {
    const userId = await this.customerId(authorization);
    const requestedIds = Array.isArray(input?.sellerOrderIds)
      ? Array.from(new Set(input.sellerOrderIds.filter((value): value is string => typeof value === "string" && value.trim().length > 0)))
      : [];
    const requestedItems = Array.isArray(input?.items) ? input.items : [];
    if (requestedIds.length > 0 && requestedItems.length > 0) {
      throw new BadRequestException("Cancel either whole seller orders or item quantities, not both.");
    }
    if (input?.items !== undefined && requestedItems.length === 0) {
      throw new BadRequestException("Select at least one item to cancel.");
    }
    return withSerializableRetry(this.prisma, async (tx) => {
      const order = await tx.order.findFirst({
        where: { id, userId },
        include: { sellerOrders: { include: { items: true } } },
      });
      if (!order) throw new NotFoundException("Order not found.");
      if (order.status === "CANCELLED") return { cancelled: true, replayed: true, message: "This order was already cancelled." };
      // A captured online payment cannot be released by cancelling the order:
      // that would restore stock while the money stays with the gateway. Refund
      // handling is a separate, audited workflow.
      if (order.paymentStatus === "PAID") {
        throw new BadRequestException("This order is already paid online. Please contact support to cancel and refund it.");
      }
      const cancellableStatuses: OrderStatus[] = ["PENDING_ADMIN_CONFIRMATION", "PENDING_SELLER_ACCEPTANCE"];
      const cancellableSellerStatuses = ["AWAITING_ADMIN_CONFIRMATION", "PENDING_ACCEPTANCE"];
      type OrderRow = (typeof order.sellerOrders)[number];
      type LineRow = OrderRow["items"][number];
      type LineCancel = {
        sellerOrder: OrderRow;
        item: LineRow;
        cancelQuantity: number;
        cancelledLineTotalPaisa: bigint;
        cancelledDiscountPaisa: bigint;
        remainingQuantity: number;
        remainingLineTotalPaisa: bigint;
        remainingDiscountPaisa: bigint;
      };
      const lineCancels: LineCancel[] = [];
      const itemMode = requestedItems.length > 0;
      let selectedSellerOrders: OrderRow[] = [];

      if (itemMode) {
        // Item-quantity cancellation: only seller orders that still wait for
        // acceptance can lose individual units. Each line keeps the remaining
        // active units and records the cancelled count for history.
        const lineIndex = new Map<string, { sellerOrder: OrderRow; item: LineRow }>();
        for (const sellerOrder of order.sellerOrders) {
          for (const item of sellerOrder.items) lineIndex.set(item.id, { sellerOrder, item });
        }
        const seen = new Set<string>();
        for (const row of requestedItems) {
          if (!row || typeof row.orderItemId !== "string" || !Number.isInteger(row.quantity)) {
            throw new BadRequestException("Each cancelled item needs an item and a whole quantity.");
          }
          if (seen.has(row.orderItemId)) throw new BadRequestException("Each item can appear only once in a cancellation request.");
          seen.add(row.orderItemId);
          const found = lineIndex.get(row.orderItemId);
          if (!found) throw new BadRequestException("A selected item does not belong to this order.");
          if (!cancellableSellerStatuses.includes(found.sellerOrder.status)) {
            throw new BadRequestException("One or more selected items belong to a seller order that is already accepted or closed and cannot be cancelled.");
          }
          let amounts;
          try {
            amounts = computeItemCancelLine(
              { quantity: found.item.quantity, lineTotalPaisa: found.item.lineTotalPaisa, discountPaisa: found.item.discountPaisa ?? 0n },
              row.quantity,
            );
          } catch {
            throw new BadRequestException("Cancel quantity must be between 1 and the remaining ordered quantity.");
          }
          lineCancels.push({ sellerOrder: found.sellerOrder, item: found.item, cancelQuantity: row.quantity, ...amounts });
        }
      } else {
        const hasSelection = requestedIds.length > 0;
        const targets = hasSelection ? order.sellerOrders.filter((item) => requestedIds.includes(item.id)) : order.sellerOrders;
        if (hasSelection) {
          if (targets.length !== requestedIds.length) {
            throw new BadRequestException("One or more selected seller orders do not belong to this order.");
          }
          if (targets.some((item) => !cancellableSellerStatuses.includes(item.status))) {
            throw new BadRequestException("One or more selected seller orders are already accepted or closed and cannot be cancelled.");
          }
        } else {
          // Full cancellation stays available only while every seller order waits.
          const sellerAccepted = order.sellerOrders.some((item) => !cancellableSellerStatuses.includes(item.status));
          if (sellerAccepted) {
            throw new BadRequestException(
              "A seller has accepted this order, so the whole order cannot be cancelled. Cancel only the seller orders that are still waiting.",
            );
          }
          if (!cancellableStatuses.includes(order.status)) {
            throw new BadRequestException("This order can no longer be cancelled online. Please contact customer support.");
          }
        }
        selectedSellerOrders = targets;
        for (const sellerOrder of targets) {
          for (const item of sellerOrder.items) {
            const amounts = computeItemCancelLine(
              { quantity: item.quantity, lineTotalPaisa: item.lineTotalPaisa, discountPaisa: item.discountPaisa ?? 0n },
              item.quantity,
            );
            lineCancels.push({ sellerOrder, item, cancelQuantity: item.quantity, ...amounts });
          }
        }
      }

      // Group the cancelled units per seller order and decide which seller
      // orders close completely: a seller order closes when every active unit
      // under it is cancelled.
      const cancelsBySellerOrder = new Map<string, LineCancel[]>();
      for (const cancel of lineCancels) {
        const list = cancelsBySellerOrder.get(cancel.sellerOrder.id) ?? [];
        list.push(cancel);
        cancelsBySellerOrder.set(cancel.sellerOrder.id, list);
      }
      type SellerOrderCancel = { sellerOrder: OrderRow; cancels: LineCancel[]; full: boolean };
      const sellerOrderCancels = new Map<string, SellerOrderCancel>();
      if (itemMode) {
        for (const sellerOrder of order.sellerOrders) {
          const cancels = cancelsBySellerOrder.get(sellerOrder.id);
          if (!cancels?.length) continue;
          const remainingActiveQuantity = sellerOrder.items.reduce((sum, item) => {
            const cancel = cancels.find((row) => row.item.id === item.id);
            return sum + (cancel ? cancel.remainingQuantity : item.quantity);
          }, 0);
          sellerOrderCancels.set(sellerOrder.id, { sellerOrder, cancels, full: remainingActiveQuantity === 0 });
        }
      } else {
        // A selected seller order is cancelled as a whole, even when it has no
        // active lines left from an earlier item cancellation.
        for (const sellerOrder of selectedSellerOrders) {
          sellerOrderCancels.set(sellerOrder.id, {
            sellerOrder,
            cancels: cancelsBySellerOrder.get(sellerOrder.id) ?? [],
            full: true,
          });
        }
      }
      const activeRemaining = order.sellerOrders.some((sellerOrder) => {
        const entry = sellerOrderCancels.get(sellerOrder.id);
        if (entry) return !entry.full;
        return !["REJECTED", "CANCELLED"].includes(sellerOrder.status);
      });
      // Whole-order cancellation keeps the original totals snapshot; a partial
      // cancel re-prices the remaining parcels below.
      const wholeOrderCloses = !activeRemaining;
      const partial = !wholeOrderCloses;

      for (const entry of sellerOrderCancels.values()) {
        for (const cancel of entry.cancels) {
          // Restore exactly the cancelled units of stock. The line snapshot
          // stays untouched until the conditional writes below succeed.
          await restoreOrderItemStock(tx, {
            productId: cancel.item.productId,
            variantId: cancel.item.variantId,
            quantity: cancel.cancelQuantity,
          });
        }
        const cancelledNetPaisa = entry.cancels.reduce(
          (sum, cancel) => sum + (cancel.cancelledLineTotalPaisa - cancel.cancelledDiscountPaisa),
          0n,
        );
        const cancelledDeliveryPaisa = entry.full ? entry.sellerOrder.deliveryFeePaisa : 0n;
        const money = reduceSellerOrderMoney(
          {
            subtotalPaisa: entry.sellerOrder.subtotalPaisa,
            platformFundedDiscountPaisa: entry.sellerOrder.platformFundedDiscountPaisa ?? 0n,
            deliveryFeePaisa: entry.sellerOrder.deliveryFeePaisa,
          },
          cancelledNetPaisa,
          cancelledDeliveryPaisa,
        );
        // Conditional on the waiting status observed above: a concurrent
        // seller acceptance or payment callback fails here instead of being
        // overwritten.
        const claimedSellerOrder = await tx.sellerOrder.updateMany({
          where: { orderId: order.id, id: entry.sellerOrder.id, status: { in: ["PENDING_ACCEPTANCE", "AWAITING_ADMIN_CONFIRMATION"] } },
          data: { status: entry.full ? "CANCELLED" : entry.sellerOrder.status, ...money },
        });
        if (claimedSellerOrder.count !== 1) {
          throw new ConflictException("Seller order state changed while cancelling.");
        }
        for (const cancel of entry.cancels) {
          const updatedLine = await tx.orderItem.updateMany({
            where: { id: cancel.item.id, sellerOrderId: entry.sellerOrder.id, quantity: cancel.item.quantity },
            data: {
              quantity: cancel.remainingQuantity,
              lineTotalPaisa: cancel.remainingLineTotalPaisa,
              discountPaisa: cancel.remainingDiscountPaisa,
              cancelledQuantity: { increment: cancel.cancelQuantity },
            },
          });
          if (updatedLine.count !== 1) {
            throw new ConflictException("Order item state changed while cancelling.");
          }
        }
      }
      const targetIds = Array.from(sellerOrderCancels.values())
        .filter((entry) => entry.full)
        .map((entry) => entry.sellerOrder.id);

      if (!wholeOrderCloses) {
        // Re-price the remaining parcels from the snapshotted line amounts.
        // Loyalty spend stays on the order; the refund path handles money
        // already captured by a gateway.
        const totals = computePartialCancelTotals(
          {
            subtotalPaisa: order.subtotalPaisa,
            discountPaisa: order.discountPaisa,
            deliveryFeePaisa: order.deliveryFeePaisa,
            loyaltyDiscountPaisa: order.loyaltyDiscountPaisa ?? 0n,
          },
          Array.from(sellerOrderCancels.values()).map((entry) => ({
            items: entry.cancels.map((cancel) => ({ lineTotalPaisa: cancel.cancelledLineTotalPaisa, discountPaisa: cancel.cancelledDiscountPaisa })),
            deliveryFeePaisa: entry.full ? entry.sellerOrder.deliveryFeePaisa : 0n,
          })),
        );
        await tx.order.update({ where: { id: order.id }, data: totals });
        // Remaining seller orders may now all be accepted: derive the parent.
        await syncParentOrderStatus(tx, order.id);
      } else {
        const claimedOrder = await tx.order.updateMany({
          where: { id: order.id, status: { in: cancellableStatuses } },
          data: { status: "CANCELLED" },
        });
        if (claimedOrder.count !== 1) {
          throw new ConflictException("Order state changed while cancelling.");
        }
        await this.promotions.release(tx, `PHYSICAL:${order.id}`, { reason: "ORDER_CANCELLED" });
        if ((order as { loyaltyPointsSpent?: number }).loyaltyPointsSpent) {
          await this.loyalty.refundSpend(tx, userId, order.id, (order as { loyaltyPointsSpent: number }).loyaltyPointsSpent);
        }
      }
      const cancelledItemLines = lineCancels.map((cancel) => ({ orderItemId: cancel.item.id, quantity: cancel.cancelQuantity }));
      await tx.orderEvent.create({
        data: {
          orderId: order.id,
          actorUserId: userId,
          actorRole: "CUSTOMER",
          eventType: partial ? "CUSTOMER_PARTIAL_CANCELLED" : "CUSTOMER_CANCELLED",
          note: partial
            ? itemMode
              ? `Customer cancelled ${cancelledItemLines.length} item lines before acceptance.`
              : `Customer cancelled ${targetIds.length} of ${order.sellerOrders.length} seller orders before acceptance.`
            : "Customer cancelled before seller acceptance.",
          metadata: {
            restoredStockLines: lineCancels.length,
            cancelledQuantity: lineCancels.reduce((sum, cancel) => sum + cancel.cancelQuantity, 0),
            cancelledSellerOrderIds: targetIds,
            ...(itemMode ? { cancelledItems: cancelledItemLines } : {}),
            partial,
          },
        },
      });
      return {
        cancelled: true,
        replayed: false,
        partial,
        cancelledSellerOrderIds: targetIds,
        ...(itemMode ? { cancelledItems: cancelledItemLines } : {}),
        message: partial
          ? itemMode
            ? "Selected items were cancelled and their reserved stock restored."
            : "Selected seller orders cancelled and their reserved stock restored."
          : "Order cancelled and reserved stock restored.",
      };
    });
  }

  /** Convert BigInt money fields (request, estimate, line refunds) to strings. */
  private serializeReturnRequest<
    T extends {
      refundAmountPaisa?: bigint | null;
      estimatedRefundPaisa?: bigint | null;
      items?: Array<{ refundAmountPaisa: bigint }>;
    },
  >(request: T) {
    return {
      ...request,
      refundAmountPaisa: request.refundAmountPaisa?.toString() ?? null,
      estimatedRefundPaisa: request.estimatedRefundPaisa?.toString() ?? null,
      items: (request.items ?? []).map((item) => ({ ...item, refundAmountPaisa: item.refundAmountPaisa.toString() })),
    };
  }

  async requestReturn(
    authorization: string | undefined,
    sellerOrderId: string,
    input: { reason: string; details?: string; customerDescription?: string; evidenceUrls?: string[]; items?: Array<{ orderItemId: string; quantity: number }> },
  ) {
    const userId = await this.customerId(authorization);
    const reason = typeof input.reason === "string" ? input.reason.trim() : "";
    const details = typeof input.details === "string" ? input.details.trim() : "";
    const customerDescription = typeof input.customerDescription === "string" ? input.customerDescription.trim() : "";
    const evidenceUrls = Array.isArray(input.evidenceUrls)
      ? input.evidenceUrls.filter((value): value is string => typeof value === "string" && /^https?:\/\//i.test(value.trim())).map((value) => value.trim()).slice(0, 10)
      : [];
    if (customerDescription.length > 1500) throw new BadRequestException("Customer description must be 1,500 characters or fewer.");
    const allowedReasons = ["DAMAGED", "WRONG_ITEM", "MISSING_PARTS", "NOT_AS_DESCRIBED", "OTHER"];
    if (!allowedReasons.includes(reason)) throw new BadRequestException("Choose a valid return reason.");
    if (details.length > 1500) throw new BadRequestException("Return details must be 1,500 characters or fewer.");
    return withSerializableRetry(this.prisma, async (tx) => {
      const sellerOrder = await tx.sellerOrder.findFirst({
        where: { id: sellerOrderId, order: { userId } },
        include: { order: { select: { id: true } }, items: true, returnRequests: { include: { items: true }, orderBy: { createdAt: "desc" } } },
      });
      if (!sellerOrder) throw new NotFoundException("Order item not found.");
      if (sellerOrder.status !== "DELIVERED") throw new BadRequestException("Returns can only be requested for delivered seller orders.");
      const windowDays = Number(process.env.RETURN_REQUEST_WINDOW_DAYS ?? 7);
      const shipment = await tx.courierShipment.findUnique({ where: { sellerOrderId }, select: { deliveredAt: true } });
      const deliveredOn = shipment?.deliveredAt ?? sellerOrder.updatedAt;
      const deadline = new Date(deliveredOn.getTime() + windowDays * 24 * 60 * 60 * 1000);
      if (new Date() > deadline) throw new BadRequestException("The return request window has expired.");

      // Item-wise return: each line needs a product line and a quantity from 1
      // to the ordered quantity. Without lines the whole parcel is returned
      // (backwards compatible with the old payload). Refund amount is always
      // computed here from the purchase snapshot, never sent by the browser.
      const lineById = new Map(sellerOrder.items.map((line) => [line.id, line]));
      if (input.items !== undefined && (!Array.isArray(input.items) || input.items.length === 0)) {
        throw new BadRequestException("Select at least one item to return.");
      }
      const requestedLines = input.items ?? sellerOrder.items.map((line) => ({ orderItemId: line.id, quantity: line.quantity }));
      const seen = new Set<string>();
      // Rejected requests do not reserve quantity; every other request does,
      // so several partial returns cannot claim more units than were bought.
      const claimedQuantity = new Map<string, number>();
      const liveRequests = sellerOrder.returnRequests.filter((request) => request.status !== "REJECTED");
      for (const request of liveRequests) {
        for (const item of request.items) {
          claimedQuantity.set(item.orderItemId, (claimedQuantity.get(item.orderItemId) ?? 0) + item.quantity);
        }
      }
      const basicLines = requestedLines.map((row) => {
        if (!row || typeof row.orderItemId !== "string" || !Number.isInteger(row.quantity)) {
          throw new BadRequestException("Each return line needs an item and a whole quantity.");
        }
        if (seen.has(row.orderItemId)) throw new BadRequestException("Each item can appear only once in a return request.");
        seen.add(row.orderItemId);
        if (!lineById.has(row.orderItemId)) throw new BadRequestException("A selected item does not belong to this seller order.");
        return { orderItemId: row.orderItemId, quantity: row.quantity };
      });
      // Idempotency: an identical active request is replayed instead of
      // creating a duplicate open request for the same units. Checked before
      // the remaining-quantity cap because that request itself holds the units.
      const signature = (items: Array<{ orderItemId: string; quantity: number }>) =>
        items.map((item) => `${item.orderItemId}:${item.quantity}`).sort().join("|");
      const wanted = signature(basicLines);
      const replay = liveRequests.find(
        (request) => request.status !== "REFUNDED" && signature(request.items) === wanted,
      );
      if (replay) {
        return { returnRequest: this.serializeReturnRequest(replay), replayed: true };
      }
      const returnLines = basicLines.map((row) => {
        const line = lineById.get(row.orderItemId)!;
        const remaining = line.quantity - (claimedQuantity.get(line.id) ?? 0);
        if (remaining <= 0) {
          throw new BadRequestException("This item has already been returned or has an open return request.");
        }
        if (row.quantity <= 0 || row.quantity > remaining) {
          throw new BadRequestException(
            remaining < line.quantity
              ? `Return quantity must be between 1 and the remaining ${remaining} for this item.`
              : "Return quantity must be between 1 and the ordered quantity.",
          );
        }
        // Buyer paid for the line = line total minus the line discount.
        const refundAmountPaisa = computeReturnLineRefund(line, row.quantity);
        return { orderItemId: line.id, quantity: row.quantity, refundAmountPaisa };
      });
      const estimatedRefundPaisa = returnLines.reduce((sum, row) => sum + row.refundAmountPaisa, 0n);
      const request = await tx.returnRequest.create({
        data: {
          sellerOrderId,
          customerId: userId,
          reason,
          details: details || null,
          customerDescription: customerDescription || null,
          evidenceUrls,
          estimatedRefundPaisa,
          items: { create: returnLines },
        },
        include: { items: true },
      });
      await tx.orderEvent.create({
        data: { orderId: sellerOrder.order.id, actorUserId: userId, actorRole: "CUSTOMER",
          eventType: "CUSTOMER_RETURN_REQUESTED", note: "Customer submitted a return request.",
          metadata: {
            sellerOrderId,
            returnRequestId: request.id,
            reason,
            itemCount: returnLines.length,
            estimatedRefundPaisa: estimatedRefundPaisa.toString(),
          } },
      });
      return {
        returnRequest: this.serializeReturnRequest(request),
        replayed: false,
        message: "Return request submitted for seller review.",
      };
    });
  }

  async listOrders(authorization?: string, rawQuery: Record<string, unknown> = {}) {
    const userId = await this.customerId(authorization);
    const parsed = parseOrderHistoryQuery(rawQuery);
    if (!parsed.ok) throw new BadRequestException(parsed.message);
    const query = parsed.query;

    const where = orderHistoryWhere(userId, query);
    // Tab counters keep the search and date range but not the selected tab.
    const countsWhere = orderHistoryWhere(userId, {
      status: "ALL",
      search: query.search,
      from: query.from,
      to: query.to,
    });
    const [orders, total, grouped, returned] = await Promise.all([
      this.prisma.order.findMany({
        where,
        orderBy: orderHistoryOrderBy(query.sort),
        skip: query.skip,
        take: query.limit,
        include: {
        sellerOrders: {
          include: {
            seller: { select: { storeName: true, storeSlug: true } },
            returnRequests: { select: { status: true }, orderBy: { createdAt: "desc" } },
            items: {
              include: {
                product: {
                  select: {
                    slug: true,
                    images: {
                      where: { status: "APPROVED" },
                      orderBy: { sortOrder: "asc" },
                      take: 1,
                      select: { storageKey: true, altText: true },
                    },
                  },
                },
              },
            },
          },
        },
        },
      }),
      this.prisma.order.count({ where }),
      this.prisma.order.groupBy({ by: ["status"], where: countsWhere, _count: { _all: true } }),
      this.prisma.order.count({
        where: { AND: [countsWhere, { sellerOrders: { some: { returnRequests: { some: {} } } } }] },
      }),
    ]);
    // Order items keep a product snapshot for the name and price, but the
    // account portal also needs a thumbnail and the live product link.
    return {
      orders: orders.map((order) => ({
        ...this.serializeOrder(order),
        sellerOrders: order.sellerOrders.map((sellerOrder) => ({
          id: sellerOrder.id,
          status: sellerOrder.status,
          storeName: sellerOrder.seller.storeName,
          storeSlug: sellerOrder.seller.storeSlug,
          subtotalPaisa: sellerOrder.subtotalPaisa.toString(),
          deliveryFeePaisa: sellerOrder.deliveryFeePaisa.toString(),
          acceptanceDeadlineAt: sellerOrder.acceptanceDeadlineAt,
          // Legacy single-value field kept: the newest return request status.
          returnStatus: sellerOrder.returnRequests[0]?.status ?? null,
          returnStatuses: sellerOrder.returnRequests.map((request) => request.status),
          items: sellerOrder.items.map((item) => ({
            id: item.id,
            productId: item.productId,
            productNameEn: item.productNameEn,
            productNameBn: item.productNameBn,
            quantity: item.quantity,
            unitPricePaisa: item.unitPricePaisa.toString(),
            lineTotalPaisa: item.lineTotalPaisa.toString(),
            // Purchase-time variant snapshot; null on legacy non-variant lines.
            variantId: item.variantId,
            variantColorName: item.variantColorName,
            variantSize: item.variantSize,
            variantSku: item.variantSku,
            productSlug: item.product.slug,
            image: this.primaryImage(item.product.images),
          })),
        })),
      })),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
        hasMore: query.page * query.limit < total,
      },
      counts: buildOrderHistoryCounts(
        grouped.map((row) => ({ status: row.status, count: row._count._all })),
        returned,
      ),
    };
  }

  async getOrder(authorization: string | undefined, id: string) {
    const userId = await this.customerId(authorization);
    const order = await this.prisma.order.findFirst({
      where: { id, userId },
      include: {
        sellerOrders: {
          include: {
            seller: { select: { storeName: true, storeSlug: true } },
            items: true,
            shipment: { include: { events: { orderBy: { occurredAt: "asc" } } } },
            deliveryAssignments: { where: { status: { in: ["ASSIGNED", "PICKED_UP", "OUT_FOR_DELIVERY", "DELIVERED"] } }, orderBy: { createdAt: "desc" }, take: 1, select: { id: true, status: true, rider: { select: { name: true } } } },
            returnRequests: { include: { items: true }, orderBy: { createdAt: "desc" } },
          },
        },
        events: {
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: { id: true, eventType: true, note: true, actorRole: true, createdAt: true },
        },
      },
    });
    if (!order) throw new NotFoundException("Order not found.");
    const serialized = this.serializeOrder(order);
    // The raw audit trail stays server-side: customers get only the
    // allow-listed, customer-safe timeline.
    const { events: rawEvents, ...serializedOrder } = serialized as typeof serialized & {
      events?: Array<{ id: string; eventType: string; note: string | null; actorRole: string; createdAt: Date }>;
    };
    const history = buildOrderHistory(rawEvents ?? [], { id: order.id, createdAt: order.createdAt });
    // Customer-safe gateway refund step per return. Money status only;
    // provider IDs and internal references never leave the server.
    const returnIds = order.sellerOrders.flatMap((row) => row.returnRequests.map((request) => request.id));
    const gatewayRefunds = returnIds.length
      ? await this.prisma.gatewayRefund.findMany({ where: { returnRequestId: { in: returnIds } }, orderBy: { createdAt: "desc" } })
      : [];
    // The customer sees a receipt, not the platform's costs: what they paid for
    // each seller order, what came back, and whether the proof still balances.
    const proofs = await readProofs(this.prisma, order.sellerOrders.map((row) => row.id));
    return {
      order: {
        ...serializedOrder,
        history,
        // Return-request refund amounts are BigInt in PostgreSQL; convert them
        // inside the nested relation too so the response keeps string money.
        sellerOrders: serialized.sellerOrders.map((sellerOrder, index) => {
          const detail = order.sellerOrders[index];
          const sources = detail?.returnRequests ?? [];
          const source = sources[0] ?? null;
          const serializeWithGateway = (request: (typeof sources)[number]) => {
            const row = gatewayRefunds.find((g: { returnRequestId?: string | null }) => g.returnRequestId === request.id);
            return {
              ...request,
              ...this.serializeReturnRequest(request),
              refundAmountPaisa: request.refundAmountPaisa?.toString() ?? null,
              subsidyReversalPaisa: request.subsidyReversalPaisa?.toString() ?? null,
              subsidySellerSharePaisa: request.subsidySellerSharePaisa?.toString() ?? null,
              subsidyPlatformSharePaisa: request.subsidyPlatformSharePaisa?.toString() ?? null,
              gatewayRefund: row ? { status: row.status, provider: row.provider, amountPaisa: row.amountPaisa.toString(), createdAt: row.createdAt.toISOString(), verifiedAt: row.verifiedAt?.toISOString() ?? null } : null,
            };
          };
          return {
            ...sellerOrder,
            storeName: detail?.seller.storeName ?? null,
            storeSlug: detail?.seller.storeSlug ?? null,
            deliveryMode: detail?.deliveryMode ?? null,
            rider: detail?.deliveryAssignments?.[0] ? { name: detail.deliveryAssignments[0].rider.name, status: detail.deliveryAssignments[0].status } : null,
            // Legacy single-value field = newest request; full list included too.
            returnRequest: source ? serializeWithGateway(source) : null,
            returnRequests: sources.map(serializeWithGateway),
            paymentProof: (() => {
              const proof = proofs.get(detail.id);
              if (!proof) return null;
              const discountPaisa = (detail.items ?? []).reduce(
                (sum: bigint, item: { discountPaisa?: bigint | string | null }) =>
                  sum + (typeof item.discountPaisa === "bigint" ? item.discountPaisa : BigInt(item.discountPaisa ?? 0)),
                0n,
              );
              return {
                posted: proof.posted,
                checked: proof.posted && !proof.drifted && proof.balanced,
                paidPaisa: proof.customerPaidPaisa,
                refundedPaisa: proof.refundedPaisa,
                deliveryFeePaisa: (detail.shipment?.customerDeliveryChargePaisa ?? detail.deliveryFeePaisa).toString(),
                discountPaisa: discountPaisa.toString(),
                platformFundedDiscountPaisa: (detail.platformFundedDiscountPaisa ?? 0n).toString(),
                promoCode: serialized.promoCode ?? null,
              };
            })(),
          };
        }),
      },
    };
  }

}
