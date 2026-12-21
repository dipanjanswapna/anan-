import { Body, Controller, Delete, Get, Headers, Param, Patch, Post, Query } from "@nestjs/common";
import { CartItemDto } from "./dto/cart-item.dto";
import { CustomerCommerceService } from "./customer-commerce.service";
import { CheckoutDto, CheckoutQuoteDto } from "./dto/checkout.dto";
import { RequestReturnDto } from "./dto/request-return.dto";
import { CancelOrderDto } from "./dto/cancel-order.dto";

@Controller("customers")
export class PublicDeliveryController {
  constructor(private readonly commerce: CustomerCommerceService) {}

  @Get("delivery-check")
  deliveryCheck(
    @Query("postcode") postcode: string,
    @Query("division") division?: string,
    @Query("subtotalPaisa") subtotalPaisa?: string,
    @Query("weightGrams") weightGrams?: string,
    @Query("productId") productId?: string,
    @Query("variantId") variantId?: string,
    @Query("categoryId") categoryId?: string,
    @Query("sellerId") sellerId?: string,
  ) {
    return this.commerce.postcodeCheck(postcode ?? "", division, subtotalPaisa, weightGrams, productId, variantId, categoryId, sellerId);
  }
}

@Controller("customers/me")
export class CustomerCommerceController {
  constructor(private readonly commerce: CustomerCommerceService) {}

  @Post("checkout")
  checkout(@Headers("authorization") authorization: string | undefined, @Body() input: CheckoutDto) { return this.commerce.checkout(authorization, input); }

  @Post("checkout/quote")
  quoteCheckout(@Headers("authorization") authorization: string | undefined, @Body() input: CheckoutQuoteDto) {
    return this.commerce.quoteCheckout(authorization, input);
  }

  @Post("orders/:id/cancel")
  cancelOrder(@Headers("authorization") authorization: string | undefined, @Param("id") id: string, @Body() input?: CancelOrderDto) { return this.commerce.cancelOrder(authorization, id, input); }

  @Post("orders/seller-orders/:sellerOrderId/returns")
  requestReturn(@Headers("authorization") authorization: string | undefined, @Param("sellerOrderId") sellerOrderId: string, @Body() input: RequestReturnDto) { return this.commerce.requestReturn(authorization, sellerOrderId, input); }

  @Get("orders")
  listOrders(@Headers("authorization") authorization?: string, @Query() query?: Record<string, unknown>) {
    return this.commerce.listOrders(authorization, query ?? {});
  }

  @Get("orders/:id")
  getOrder(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) { return this.commerce.getOrder(authorization, id); }

  @Get("cart")
  getCart(@Headers("authorization") authorization?: string) { return this.commerce.getCart(authorization); }

  @Post("cart/items/:productId")
  addCartItem(@Headers("authorization") authorization: string | undefined, @Param("productId") productId: string, @Body() input: CartItemDto) {
    return this.commerce.addCartItem(authorization, productId, input);
  }

  @Patch("cart/items/:productId")
  updateCartItem(@Headers("authorization") authorization: string | undefined, @Param("productId") productId: string, @Body() input: CartItemDto) {
    return this.commerce.updateCartItem(authorization, productId, input);
  }

  @Delete("cart/items/:productId")
  removeCartItem(
    @Headers("authorization") authorization: string | undefined,
    @Param("productId") productId: string,
    @Query("variantId") variantId?: string,
  ) {
    return this.commerce.removeCartItem(authorization, productId, variantId);
  }

  @Get("wishlist")
  getWishlist(@Headers("authorization") authorization?: string) { return this.commerce.getWishlist(authorization); }

  @Post("wishlist/:productId")
  addWishlistItem(@Headers("authorization") authorization: string | undefined, @Param("productId") productId: string) {
    return this.commerce.addWishlistItem(authorization, productId);
  }

  @Delete("wishlist/:productId")
  removeWishlistItem(@Headers("authorization") authorization: string | undefined, @Param("productId") productId: string) {
    return this.commerce.removeWishlistItem(authorization, productId);
  }
}
