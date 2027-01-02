import { returnDeadline, returnWindowDays, withinReturnWindow } from "./return-window-rules";
import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { Prisma, type OrderStatus } from "@prisma/client";
import { createHash } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { OutboxService } from "../../database/outbox.service";
import { restoreOrderItemStock } from "../../database/stock-restore";
import { validateReturnItems } from "./return-request-rules";
import { validateCancellationItems } from "../../common/cancellation-rules";
import { aggregateParentOrderStatus } from "../../common/parent-order-status";
import { reserveCartStock } from "../../database/cart-stock";
import { PromotionsService } from "../promotions/promotions.service";
import { withSerializableRetry } from "../../database/serializable-retry";
import { CartItemDto } from "./dto/cart-item.dto";
import { assertPhoneVerified, lockSessionForWrite } from "./customer-session";
import { CheckoutDto, CheckoutQuoteDto } from "./dto/checkout.dto";
import { resolveDeliveryRate } from "./delivery-pricing";
import {
  DEFAULT_POLICY, deliveryBearer, effectiveSellerSetting, freeDeliveryRemainingPaisa,
  resolveDeliveryZone, resolveZoneRate, type DeliveryChargePolicy, type SellerDeliverySetting,
} from "../delivery/delivery-charge";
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
import { assertOrderMoneyInvariant } from "../finance/money-invariants";
import { ADDRESS_SNAPSHOT_VERSION, buildAddressSnapshot } from "./address-snapshot";
import { readProofs } from "../finance/payment-journal";
import { effectiveCommissionRate } from "../finance/commission-rate";
import { BkashClient } from "../payments/bkash.client";
import { SocialAttributionService } from "../social-studio/social-attribution.service";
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
    @Optional() private readonly attribution?: SocialAttributionService,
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
    const { id: sessionId, userId } = await this.customerSession(authorization);
    const result = await withSerializableRetry(this.prisma, async (tx) => {
      await lockSessionForWrite(tx, sessionId, { role: "CUSTOMER" });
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
    const { id: sessionId, userId } = await this.customerSession(authorization);
    const item = await withSerializableRetry(this.prisma, async (tx) => {
      await lockSessionForWrite(tx, sessionId, { role: "CUSTOMER" });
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
    const { id: sessionId, userId } = await this.customerSession(authorization);
    // With a variantId exactly one line is removed. Without one, every line of
    // that product goes (the legacy single-line behaviour, and an explicit
    // "remove product" action).
    const result = await this.prisma.$transaction(async (tx) => {
      await lockSessionForWrite(tx, sessionId, { role: "CUSTOMER" });
      return tx.cartItem.deleteMany({
        where: { userId, productId, ...(variantId ? { variantId } : {}) },
      });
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
    const { id: sessionId, userId } = await this.customerSession(authorization);
    await this.eligibleProduct(productId);
    await this.prisma.$transaction(async (tx) => {
      await lockSessionForWrite(tx, sessionId, { role: "CUSTOMER" });
      await tx.wishlistItem.upsert({
        where: { userId_productId: { userId, productId } },
        create: { userId, productId }, update: {},
      });
    });
    return { saved: true, message: "Added to your wishlist." };
  }

  async removeWishlistItem(authorization: string | undefined, productId: string) {
    const { id: sessionId, userId } = await this.customerSession(authorization);
    const result = await this.prisma.$transaction(async (tx) => {
      await lockSessionForWrite(tx, sessionId, { role: "CUSTOMER" });
      return tx.wishlistItem.deleteMany({ where: { userId, productId } });
    });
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
    const { rate } = resolveZoneRate(rates, resolveDeliveryZone({ division }), division);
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
      includedWeightGrams: DEFAULT_POLICY.includedWeightGrams,
      policyFreeAbovePaisa: DEFAULT_POLICY.freeAboveSubtotalPaisa,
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

  /** Zone rate + admin policy for an address. Editable code defaults apply
   *  when Admin has not saved rows yet; checkout never 503s on a missing rate. */
  private async deliveryRateFor(tx: Prisma.TransactionClient, address: { district: string; division: string }) {
    const [rates, policyRow] = await Promise.all([
      tx.deliveryRate.findMany({
        where: { active: true },
        select: { division: true, feePaisa: true, freeAboveSubtotalPaisa: true, weightFeePerStepPaisa: true, minDays: true, maxDays: true },
      }),
      tx.deliveryChargePolicy?.findUnique({ where: { id: "platform" } }).catch(() => null) ?? Promise.resolve(null),
    ]);
    const zone = resolveDeliveryZone(address);
    const { rate, isFallback } = resolveZoneRate(rates, zone, address.division);
    const policy: DeliveryChargePolicy = policyRow
      ? { ...policyRow, isFallback: false }
      : DEFAULT_POLICY;
    return { rate, zone, policy, isFallback };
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
        variant: { select: { id: true, productId: true, colorName: true, size: true, sku: true, stockOnHand: true, pricePaisa: true, weightGrams: true } },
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

    const { rate: deliveryRate, zone: deliveryZone, policy: deliveryPolicy } = await this.deliveryRateFor(tx, address);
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
      /// Always 0 under the commission-only money rule (legacy snapshot).
      platformFundedDiscountPaisa: bigint;
      loyaltySellerBornePaisa: bigint;
      deliveryFeePaisa: bigint;
      baseFeePaisa: bigint;
      shippingDiscountPaisa: bigint;
      couponShippingDiscountPaisa: bigint;
      subsidy: EngineSubsidy | null;
      billableWeightGrams: number;
      zone: string;
      weightFeePaisa: bigint;
      codFeePaisa: bigint;
      grossFeePaisa: bigint;
      bearer: string;
      reason: string;
      sellerFlatShortfallPaisa: bigint;
      freeRemainingPaisa: bigint | null;
      freeThresholdPaisa: bigint | null;
      freeShippingApplied: boolean;
      minDays: number;
      maxDays: number;
      lines: PricedLine[];
    };
    const groups = new Map<string, PricedGroup>();
    for (const item of cart) {
      const product = item.product;
      const sellerVacation = product.seller as { vacationMode?: boolean; vacationEndsAt?: Date | null; vacationMessage?: string | null; storeName: string };
      if (sellerVacation.vacationMode && (!sellerVacation.vacationEndsAt || sellerVacation.vacationEndsAt > new Date())) {
        throw new BadRequestException(`"${sellerVacation.storeName}" এখন ছুটিতে আছে${sellerVacation.vacationMessage ? `: ${sellerVacation.vacationMessage}` : ""}। দোকান খুললে আবার অর্ডার করা যাবে।`);
      }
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
        loyaltySellerBornePaisa: 0n,
        deliveryFeePaisa: 0n,
        baseFeePaisa: deliveryRate.feePaisa,
        shippingDiscountPaisa: 0n,
        couponShippingDiscountPaisa: 0n,
        subsidy: null,
        billableWeightGrams: 0,
        zone: deliveryZone,
        weightFeePaisa: 0n,
        codFeePaisa: 0n,
        grossFeePaisa: deliveryRate.feePaisa,
        bearer: "CUSTOMER",
        reason: "PLATFORM_RATE",
        sellerFlatShortfallPaisa: 0n,
        freeRemainingPaisa: null,
        freeThresholdPaisa: null,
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
    const sellerSettingRows: Array<{ sellerId: string; mode: string; insideDhakaFeePaisa: bigint | null; outsideDhakaFeePaisa: bigint | null; freeAbovePaisa: bigint | null }> =
      await (tx.sellerDeliverySetting?.findMany({
        where: { sellerId: { in: [...groups.keys()] } },
      }).catch(() => []) ?? []);
    // Governance: when Admin switches seller own-integration OFF (global
    // or per-seller), the seller fee mode is hidden and the platform rate
    // prices — saved seller settings are preserved for re-enable.
    const ownIntegrationRows: Array<{ key: string; allowSellerOwnCredentials: boolean | null; allowSellerCourierConnection: boolean | null }> =
      await (tx.courierPermission?.findMany({
        where: { key: { in: ["GLOBAL", ...[...groups.keys()].map((id) => `SELLER:${id}`)] } },
        select: { key: true, allowSellerOwnCredentials: true, allowSellerCourierConnection: true },
      }).catch(() => []) ?? []);
    const globalOwn = ownIntegrationRows.find((row) => row.key === "GLOBAL");
    // Fee modes follow PR140 defaults (seller override on) until Admin
    // explicitly switches own-integration off — an absent global row is
    // not a switch-off for pricing, unlike courier credentials which
    // default off.
    const ownIntegrationOn = (sellerId: string) =>
      !(globalOwn && (globalOwn.allowSellerOwnCredentials === false || globalOwn.allowSellerCourierConnection === false)) &&
      ownIntegrationRows.find((row) => row.key === `SELLER:${sellerId}`)?.allowSellerOwnCredentials !== false;
    const sellerSettingOf = (sellerId: string): SellerDeliverySetting =>
      ownIntegrationOn(sellerId)
        ? effectiveSellerSetting(
            sellerSettingRows.find((row) => row.sellerId === sellerId) as SellerDeliverySetting | undefined,
            deliveryPolicy,
          )
        : effectiveSellerSetting(undefined, deliveryPolicy);
    for (const group of groups.values()) {
      group.subtotalPaisa = 0n;
      for (const line of group.lines) {
        const discountPaisa = priced.get(line.lineKey)?.discountPaisa ?? 0n;
        line.discountPaisa = discountPaisa;
        // Seller payouts follow the discounted line value, never the gross.
        group.subtotalPaisa += line.lineTotalPaisa - discountPaisa;
      }
      // Commission-only money rule: admin/platform coupon discounts are
      // allocated to the order's sellers (subtotal is already net of them)
      // and nothing is added back. platformFundedShare() returns 0n.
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
        funding: "SELLER",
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
            funding: "SELLER",
          }
        : null;
      const sellerSetting = sellerSettingOf(group.sellerId);
      const policyRule: MinOrderRuleInput | null = deliveryPolicy.freeAboveSubtotalPaisa !== null
        ? { id: "policy:free-above", thresholdPaisa: deliveryPolicy.freeAboveSubtotalPaisa, divisions: [], sellerIds: [], categoryIds: [], maxSubsidyPaisa: null, eligibility: [], funding: "PLATFORM" }
        : null;
      const sellerModeRule: MinOrderRuleInput | null =
        sellerSetting.mode === "FREE"
          ? { id: `seller-mode:${group.sellerId}`, thresholdPaisa: 0n, divisions: [], sellerIds: [], categoryIds: [], maxSubsidyPaisa: null, eligibility: [], funding: "SELLER" }
          : sellerSetting.mode === "FREE_ABOVE" && sellerSetting.freeAbovePaisa !== null
            ? { id: `seller-mode:${group.sellerId}`, thresholdPaisa: sellerSetting.freeAbovePaisa, divisions: [], sellerIds: [], categoryIds: [], maxSubsidyPaisa: null, eligibility: [], funding: "SELLER" }
            : null;
      const minOrderRules = [
        ...(legacyRule ? [legacyRule] : []),
        ...(policyRule ? [policyRule] : []),
        ...(sellerModeRule ? [sellerModeRule] : []),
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
          weightGrams: cartItem?.variant?.weightGrams ?? cartItem?.product.weightGrams ?? deliveryPolicy.defaultWeightGrams,
          lengthMm: cartItem?.product.lengthMm ?? null,
          widthMm: cartItem?.product.widthMm ?? null,
          heightMm: cartItem?.product.heightMm ?? null,
        };
      });
      const couponSellerScoped = (() => {
        type CampaignSellerScope = { sellerProfileId?: string | null };
        const campaign = (quote as { campaign?: CampaignSellerScope }).campaign;
        return "SELLER"; // admin coupon shipping discount is allocated to order sellers
      })() as "PLATFORM" | "SELLER";
      const sellerFlatPaisa = sellerSetting.mode === "OWN_FLAT"
        ? (deliveryZone === "INSIDE_DHAKA" ? sellerSetting.insideDhakaFeePaisa : sellerSetting.outsideDhakaFeePaisa)
        : null;
      const pricedDelivery = priceShipmentDelivery({
        lines: engineLines,
        division,
        feePaisa: sellerFlatPaisa ?? deliveryRate.feePaisa,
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
            funding: "SELLER" as const,
            combineWithShippingDiscounts: campaign.combineWithShippingDiscounts ?? true,
          })),
        weightFeePerStepPaisa: sellerFlatPaisa !== null ? 0n : weightFeePerStep,
        includedWeightGrams: deliveryPolicy.includedWeightGrams,
        maxGrossFeePaisa: deliveryPolicy.maxDeliveryFeePaisa,
      });
      // Platform gross (what the parcel would cost at the admin rate) vs the
      // seller flat the customer was promised: the seller bears any shortfall.
      const platformGross = sellerFlatPaisa !== null
        ? (() => { const w = pricedDelivery.billableWeightGrams > deliveryPolicy.includedWeightGrams
            ? weightFeePerStep * BigInt(Math.ceil((pricedDelivery.billableWeightGrams - deliveryPolicy.includedWeightGrams) / 500)) : 0n;
            const g = deliveryRate.feePaisa + w;
            return deliveryPolicy.maxDeliveryFeePaisa !== null && g > deliveryPolicy.maxDeliveryFeePaisa ? deliveryPolicy.maxDeliveryFeePaisa : g; })()
        : pricedDelivery.grossFeePaisa;
      const sellerFlatShortfall = sellerFlatPaisa !== null && platformGross > sellerFlatPaisa ? platformGross - sellerFlatPaisa : 0n;
      const codFee = !input.paymentMethod || input.paymentMethod === "CASH_ON_DELIVERY" || input.paymentMethod === "COD"
        ? deliveryPolicy.codFeePaisa : 0n;
      group.baseFeePaisa = deliveryRate.feePaisa;
      group.weightFeePaisa = sellerFlatPaisa !== null ? platformGross - deliveryRate.feePaisa : pricedDelivery.weightFeePaisa;
      group.codFeePaisa = codFee;
      group.grossFeePaisa = platformGross > (sellerFlatPaisa ?? 0n) ? platformGross : (sellerFlatPaisa ?? platformGross);
      group.deliveryFeePaisa = pricedDelivery.finalFeePaisa + codFee;
      group.shippingDiscountPaisa = group.grossFeePaisa > pricedDelivery.finalFeePaisa ? group.grossFeePaisa - pricedDelivery.finalFeePaisa : 0n;
      group.couponShippingDiscountPaisa = pricedDelivery.subsidy?.source === "COUPON" ? pricedDelivery.totalSubsidyPaisa : 0n;
      group.subsidy = pricedDelivery.subsidy;
      group.sellerFlatShortfallPaisa = sellerFlatShortfall;
      group.billableWeightGrams = pricedDelivery.billableWeightGrams;
      group.freeShippingApplied = pricedDelivery.freeShippingApplied;
      const sellerShare = (pricedDelivery.subsidy?.sellerSharePaisa ?? 0n) + sellerFlatShortfall;
      group.bearer = deliveryBearer({ customerFeePaisa: group.deliveryFeePaisa, sellerSharePaisa: sellerShare, platformSharePaisa: pricedDelivery.subsidy?.platformSharePaisa ?? 0n });
      group.reason = pricedDelivery.subsidy?.ruleId?.startsWith("seller-mode:")
        ? (sellerSetting.mode === "FREE" ? "SELLER_FREE" : "SELLER_FREE_ABOVE")
        : sellerFlatPaisa !== null ? "SELLER_FLAT"
        : pricedDelivery.subsidy?.ruleId === "policy:free-above" ? "PLATFORM_FREE_ABOVE"
        : pricedDelivery.subsidy?.ruleId?.startsWith("legacy:") ? "ZONE_FREE_ABOVE"
        : pricedDelivery.subsidy ? pricedDelivery.subsidy.source : "PLATFORM_RATE";
      const thresholds = [deliveryPolicy.freeAboveSubtotalPaisa, deliveryRate.freeAboveSubtotalPaisa,
        sellerSetting.mode === "FREE_ABOVE" ? sellerSetting.freeAbovePaisa : null]
        .filter((t): t is bigint => t !== null);
      const nearest = thresholds.length ? thresholds.reduce((a, b) => (a < b ? a : b)) : null;
      group.freeThresholdPaisa = nearest;
      group.freeRemainingPaisa = pricedDelivery.finalFeePaisa > 0n
        ? freeDeliveryRemainingPaisa(group.subtotalPaisa, nearest) : null;
      deliveryFeePaisa += group.deliveryFeePaisa;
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
      // Loyalty redemption is seller-borne: split it across sellers by goods
      // value (floor shares, paisa remainder to the last seller — never Admin) and
      // snapshot each share for the delivery-time ledger debit.
      const goodsTotal = pricedGroups.reduce((sum, group) => sum + group.subtotalPaisa, 0n);
      if (loyaltyDiscountPaisa > 0n && goodsTotal > 0n) {
        let assigned = 0n;
        pricedGroups.forEach((group, index) => {
          const part = index === pricedGroups.length - 1
            ? loyaltyDiscountPaisa - assigned
            : (loyaltyDiscountPaisa * group.subtotalPaisa) / goodsTotal;
          group.loyaltySellerBornePaisa += part > group.subtotalPaisa ? group.subtotalPaisa : part;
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
    try {
      assertOrderMoneyInvariant({
        goodsAfterDiscountsPaisa: goodsAfterDiscounts, deliveryFeePaisa, totalPaisa,
        sellerSubtotalsPaisa: pricedGroups.map((g) => g.subtotalPaisa), loyaltyDiscountPaisa,
      });
    } catch {
      throw new BadRequestException("Order total could not be verified. Please review your cart. / অর্ডারের মোট যাচাই করা যায়নি। কার্ট আবার দেখুন।");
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
          grossFeePaisa: priced.groups.reduce((sum, group) => sum + group.grossFeePaisa + group.codFeePaisa, BigInt(0)).toString(),
          shippingDiscountPaisa: priced.groups.reduce((sum, group) => sum + group.shippingDiscountPaisa, BigInt(0)).toString(),
          minDays,
          maxDays,
          sellers: priced.groups.map((group) => ({
            sellerId: group.sellerId,
            storeName: group.storeName,
            subtotalPaisa: group.subtotalPaisa.toString(),
            deliveryFeePaisa: group.deliveryFeePaisa.toString(),
            grossFeePaisa: (group.grossFeePaisa + group.codFeePaisa).toString(),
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
            zone: group.zone,
            weightFeePaisa: group.weightFeePaisa.toString(),
            codFeePaisa: group.codFeePaisa.toString(),
            bearer: group.bearer,
            reason: group.reason,
            freeRemainingPaisa: group.freeRemainingPaisa?.toString() ?? null,
            freeThresholdPaisa: group.freeThresholdPaisa?.toString() ?? null,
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
            addressSnapshot: buildAddressSnapshot(address),
            addressSnapshotVersion: ADDRESS_SNAPSHOT_VERSION,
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
              loyaltySellerBornePaisa: group.loyaltySellerBornePaisa,
              deliveryFeePaisa: group.deliveryFeePaisa,
              deliveryBaseFeePaisa: group.baseFeePaisa,
              deliverySubsidyPaisa: group.shippingDiscountPaisa,
              billableWeightGrams: group.billableWeightGrams,
              deliveryZone: group.zone,
              deliveryWeightFeePaisa: group.weightFeePaisa,
              deliveryCodFeePaisa: group.codFeePaisa,
              deliveryGrossFeePaisa: group.grossFeePaisa,
              deliveryBearer: group.bearer,
              deliveryReason: group.reason,
              status: "PENDING_ACCEPTANCE",
              acceptanceDeadlineAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
            },
          });
          await tx.orderItem.createMany({
            data: group.lines.map(({ lineKey: _lineKey, ...line }) => ({ ...line, orderId: created.id, sellerOrderId: sellerOrder.id })),
          });
          if (group.sellerFlatShortfallPaisa > 0n) {
            await tx.deliverySubsidy.create({
              data: {
                orderId: created.id, sellerOrderId: sellerOrder.id, sellerId: group.sellerId,
                source: "SELLER_FLAT", ruleId: null, campaignId: null,
                weightSharePaisa: group.grossFeePaisa, amountPaisa: group.sellerFlatShortfallPaisa,
                funding: "SELLER", sellerSharePaisa: group.sellerFlatShortfallPaisa, platformSharePaisa: 0n,
                baseFeePaisa: group.baseFeePaisa, finalFeePaisa: group.deliveryFeePaisa,
                billableWeightGrams: group.billableWeightGrams,
              },
            });
          }
          if (group.subsidy) {
            await tx.deliverySubsidy.create({
              data: {
                orderId: created.id,
                sellerOrderId: sellerOrder.id,
                sellerId: group.sellerId,
                source: group.subsidy.source,
                ruleId: group.subsidy.ruleId && !/^(legacy:|policy:|seller-mode:)/.test(group.subsidy.ruleId) ? group.subsidy.ruleId : null,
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

        // KI-042: credit the sale to the social post when the checkout
        // carries a valid attribution token. Absent/invalid/mismatched
        // tokens record nothing and never block the order; the record
        // commits or rolls back with the order, and a replayed checkout
        // returns above before reaching here, so it cannot double-record.
        if (input.attributionToken) {
          const attribution = this.attribution ?? new SocialAttributionService(this.prisma);
          await attribution.recordForOrder(tx, {
            token: input.attributionToken,
            orderId: created.id,
            buyerUserId: userId,
            orderSubtotalPaisa: subtotalPaisa,
            lines: groups.flatMap((group) =>
              group.lines.map((line) => ({
                productId: line.productId,
                lineTotalPaisa: line.lineTotalPaisa,
                discountPaisa: line.discountPaisa,
              })),
            ),
          });
        }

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


  async cancelOrder(authorization: string | undefined, id: string, input?: { items?: { orderItemId: string; quantity: number }[] }) {
    const session = await this.customerSession(authorization);
    const userId = session.userId;
    return withSerializableRetry(this.prisma, async (tx) => {
      // Re-check the session behind its lock, like checkout: a sign-out that
      // committed while this request was preparing stops the cancel.
      await lockSessionForWrite(tx, session.id);
      const order = await tx.order.findFirst({
        where: { id, userId },
        include: { sellerOrders: { include: { items: true } } },
      });
      if (!order) throw new NotFoundException("Order not found.");
      if (order.status === "CANCELLED") return { cancelled: true, replayed: true, message: "This order was already cancelled." };
      if (order.paymentStatus === "PAID") {
        throw new BadRequestException("This order is already paid online. Please contact support to cancel and refund it.");
      }
      const cancellableStatuses: OrderStatus[] = ["PENDING_ADMIN_CONFIRMATION", "PENDING_SELLER_ACCEPTANCE"];
      const cancellableSellerStatuses = ["AWAITING_ADMIN_CONFIRMATION", "PENDING_ACCEPTANCE"];
      const sellerAccepted = order.sellerOrders.some((item) => !cancellableSellerStatuses.includes(item.status));
      if (sellerAccepted) {
        throw new BadRequestException(
          "The seller has accepted this order, so you cannot cancel it. Ask the seller to cancel it for you.",
        );
      }
      if (!cancellableStatuses.includes(order.status)) {
        throw new BadRequestException("This order can no longer be cancelled online. Please contact customer support.");
      }

      const allItems = order.sellerOrders.flatMap((sellerOrder) => sellerOrder.items);
      const available = allItems.map((item) => ({ id: item.id, quantity: item.quantity }));
      const alreadyCancelled: Record<string, number> = {};
      for (const item of allItems) alreadyCancelled[item.id] = item.cancelledQuantity ?? 0;

      let validatedItems: { orderItemId: string; quantity: number }[] = [];
      if (available.length > 0 || (input?.items && input.items.length > 0)) {
        const validation = validateCancellationItems(available, input?.items, alreadyCancelled);
        if (!validation.ok) throw new BadRequestException(validation.message);
        validatedItems = validation.items;
      }

      const itemById = new Map(allItems.map((item) => [item.id, item]));
      for (const line of validatedItems) {
        const item = itemById.get(line.orderItemId);
        if (!item) continue;
        await restoreOrderItemStock(tx, { productId: item.productId, variantId: item.variantId, quantity: line.quantity });
        await tx.orderItem?.update?.({
          where: { id: item.id },
          data: { cancelledQuantity: { increment: line.quantity } },
        });
      }

      const fullyCancelled =
        allItems.length === 0 ||
        allItems.every((item) => (item.cancelledQuantity ?? 0) + (validatedItems.find((v) => v.orderItemId === item.id)?.quantity ?? 0) >= item.quantity);

      if (!fullyCancelled) {
        await tx.orderEvent.create({
          data: {
            orderId: order.id,
            actorUserId: userId,
            actorRole: "CUSTOMER",
            eventType: "CUSTOMER_PARTIAL_CANCELLED",
            note: "Customer cancelled part of the order before seller acceptance.",
            metadata: { restoredStockLines: validatedItems.length, cancelledItems: validatedItems },
          },
        });
        return { cancelled: false, partial: true, cancelledItems: validatedItems, message: "Selected quantities cancelled and reserved stock restored." };
      }

      const claimedSellerOrders = await tx.sellerOrder.updateMany({
        where: { orderId: order.id, status: { in: ["PENDING_ACCEPTANCE", "AWAITING_ADMIN_CONFIRMATION"] } },
        data: { status: "CANCELLED" },
      });
      if (claimedSellerOrders.count !== order.sellerOrders.length) {
        throw new ConflictException("Seller order state changed while cancelling.");
      }
      const claimedOrder = await tx.order.updateMany({
        where: { id: order.id, status: { in: cancellableStatuses } },
        data: { status: aggregateParentOrderStatus(order.sellerOrders.map(() => "CANCELLED")) as any },
      });
      if (claimedOrder.count !== 1) {
        throw new ConflictException("Order state changed while cancelling.");
      }
      await this.promotions.release(tx, `PHYSICAL:${order.id}`, { reason: "ORDER_CANCELLED" });
      if ((order as { loyaltyPointsSpent?: number }).loyaltyPointsSpent) {
        await this.loyalty.refundSpend(tx, userId, order.id, (order as { loyaltyPointsSpent: number }).loyaltyPointsSpent);
      }
      await tx.orderEvent.create({
        data: {
          orderId: order.id,
          actorUserId: userId,
          actorRole: "CUSTOMER",
          eventType: "CUSTOMER_CANCELLED",
          note: "Customer cancelled before seller acceptance.",
          metadata: { restoredStockLines: validatedItems.length },
        },
      });
      return { cancelled: true, replayed: false, message: "Order cancelled and reserved stock restored." };
    });
  }

  async requestReturn(authorization: string | undefined, sellerOrderId: string, input: { reason: string; details?: string; items?: { orderItemId: string; quantity: number }[] }) {
    const session = await this.customerSession(authorization);
    const userId = session.userId;
    const reason = typeof input.reason === "string" ? input.reason.trim() : "";
    const details = typeof input.details === "string" ? input.details.trim() : "";
    const allowedReasons = ["DAMAGED", "WRONG_ITEM", "MISSING_PARTS", "NOT_AS_DESCRIBED", "OTHER"];
    if (!allowedReasons.includes(reason)) throw new BadRequestException("Choose a valid return reason.");
    if (details.length > 1500) throw new BadRequestException("Return details must be 1,500 characters or fewer.");
    return withSerializableRetry(this.prisma, async (tx) => {
      await lockSessionForWrite(tx, session.id);
      const sellerOrder = await tx.sellerOrder.findFirst({
        where: { id: sellerOrderId, order: { userId } },
        include: {
          order: { select: { id: true, paymentStatus: true } },
          returnRequest: { include: { items: true } },
          items: { select: { id: true, quantity: true } },
        },
      });
      if (!sellerOrder) throw new NotFoundException("Order item not found.");
      if (sellerOrder.status !== "DELIVERED") throw new BadRequestException("Returns can only be requested for delivered seller orders.");
      if (sellerOrder.order.paymentStatus !== "PAID") throw new BadRequestException("Returns can only be requested for paid orders.");
      if (sellerOrder.returnRequest) return { returnRequest: sellerOrder.returnRequest, replayed: true };
      const windowDays = returnWindowDays(process.env.RETURN_REQUEST_WINDOW_DAYS);
      const shipment = await tx.courierShipment.findUnique({ where: { sellerOrderId }, select: { deliveredAt: true } });
      const deliveredOn = shipment?.deliveredAt ?? sellerOrder.updatedAt;
      const deadline = returnDeadline(deliveredOn, windowDays);
      if (!withinReturnWindow(deliveredOn, windowDays, new Date()))
        throw new BadRequestException(`রিটার্নের সময় শেষ (${deadline.toLocaleDateString("bn-BD")} পর্যন্ত ছিল)। / The return window ended on ${deadline.toISOString().slice(0, 10)}.`);
      const alreadyReturned: Record<string, number> = {};
      const validation = validateReturnItems(
        sellerOrder.items.map((item) => ({ id: item.id, quantity: item.quantity })),
        input.items,
        alreadyReturned,
      );
      if (!validation.ok) throw new BadRequestException(validation.message);
      const request = await tx.returnRequest.create({
        data: {
          sellerOrderId,
          customerId: userId,
          reason,
          details: details || null,
          items: { create: validation.items.map((item) => ({ orderItemId: item.orderItemId, quantity: item.quantity })) },
        },
        include: { items: true },
      });
      await tx.orderEvent.create({
        data: { orderId: sellerOrder.order.id, actorUserId: userId, actorRole: "CUSTOMER",
          eventType: "CUSTOMER_RETURN_REQUESTED", note: "Customer submitted a return request.",
          metadata: { sellerOrderId, returnRequestId: request.id, reason, items: validation.items as any } },
      });
      return { returnRequest: request, replayed: false, message: "Return request submitted for seller review." };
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
            returnRequest: { select: { status: true } },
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
        where: { AND: [countsWhere, { sellerOrders: { some: { returnRequest: { isNot: null } } } }] },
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
          returnStatus: sellerOrder.returnRequest?.status ?? null,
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
            deliverySubsidies: { select: { amountPaisa: true, funding: true, sellerSharePaisa: true, platformSharePaisa: true, source: true } },
            deliveryAssignments: { where: { status: { in: ["ASSIGNED", "PICKED_UP", "OUT_FOR_DELIVERY", "DELIVERED"] } }, orderBy: { createdAt: "desc" }, take: 1, select: { id: true, status: true, rider: { select: { name: true } } } },
            returnRequest: true,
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
    const returnIds = order.sellerOrders.map((row) => row.returnRequest?.id).filter(Boolean) as string[];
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
          const source = detail?.returnRequest ?? null;
          return {
            ...sellerOrder,
            storeName: detail?.seller.storeName ?? null,
            storeSlug: detail?.seller.storeSlug ?? null,
            deliveryMode: detail?.deliveryMode ?? null,
            // Customer delivery breakdown (charged fee + why + partner).
            // Courier actual cost and seller payable stay server-side.
            deliveryBreakdown: detail ? {
              productPaisa: detail.subtotalPaisa.toString(),
              deliveryChargedPaisa: detail.deliveryFeePaisa.toString(),
              deliveryGrossPaisa: detail.deliveryGrossFeePaisa?.toString() ?? null,
              codFeePaisa: detail.deliveryCodFeePaisa?.toString() ?? null,
              weightFeePaisa: detail.deliveryWeightFeePaisa?.toString() ?? null,
              zone: detail.deliveryZone, bearer: detail.deliveryBearer, reason: detail.deliveryReason,
              waivedPaisa: (detail.deliverySubsidies ?? []).reduce((sum, x) => sum + x.amountPaisa, 0n).toString(),
              waivedFunding: (detail.deliverySubsidies ?? []).length
                ? { funding: detail.deliverySubsidies[0].funding, source: detail.deliverySubsidies[0].source,
                    sellerSharePaisa: detail.deliverySubsidies.reduce((sum, x) => sum + x.sellerSharePaisa, 0n).toString(),
                    platformSharePaisa: detail.deliverySubsidies.reduce((sum, x) => sum + x.platformSharePaisa, 0n).toString() }
                : null,
              partnerName: detail.shipment?.manualPartnerName ?? detail.shipment?.courierName ?? null,
              trackingNumber: detail.shipment?.trackingNumber || null,
              cashToPayAtDoorPaisa: order.paymentMethod === "CASH_ON_DELIVERY"
                ? detail.shipment?.codAmountPaisa?.toString() ?? (detail.subtotalPaisa + detail.deliveryFeePaisa).toString()
                : "0",
            } : null,
            rider: detail?.deliveryAssignments?.[0] ? { name: detail.deliveryAssignments[0].rider.name, status: detail.deliveryAssignments[0].status } : null,
                        returnRequest: source
              ? { ...source, refundAmountPaisa: source.refundAmountPaisa?.toString() ?? null, subsidyReversalPaisa: source.subsidyReversalPaisa?.toString() ?? null, subsidySellerSharePaisa: source.subsidySellerSharePaisa?.toString() ?? null, subsidyPlatformSharePaisa: source.subsidyPlatformSharePaisa?.toString() ?? null, gatewayRefund: (() => { const row = gatewayRefunds.find((g: { returnRequestId?: string | null }) => g.returnRequestId === source.id); return row ? { status: row.status, provider: row.provider, amountPaisa: row.amountPaisa.toString(), createdAt: row.createdAt.toISOString(), verifiedAt: row.verifiedAt?.toISOString() ?? null } : null; })() }
              : null,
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
