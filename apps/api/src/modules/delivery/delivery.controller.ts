import { Body, Controller, Delete, Get, Headers, HttpCode, Param, Patch, Post, Put, Query } from "@nestjs/common";
import { UpdateSellerIdentifiersDto as SellerIdsDto } from "./dto/seller-identifiers.dto";
import { AssignRiderDto, BookDeliveryDto, CancelDeliveryDto, CreateFreeRuleDto, CreateRiderDto, ReconcileCodDto, RecordDeliveryFailureDto, UpdateAssignmentDto, UpdateCourierSettingDto, UpdateDeliveryChargePolicyDto, UpdateDeliveryRateDto, UpdateSellerDeliverySettingDto, UpdateFreeRuleDto, UpdateReturnShipmentDto, UpdateRiderDto , ConnectSellerCourierDto , TestSellerCourierDto , CreatePickupAddressDto , UpdatePickupAddressDto , UpdateCourierPreferencesDto , RedxChargeDto , CreateRedxPickupStoreDto } from "./dto/delivery.dto";
import { CreatePickupBatchDto, HandoverPickupBatchDto } from "./dto/pickup-batch.dto";
import { BulkBookDto } from "./dto/bulk-book.dto";
import { DeliveryService } from "./delivery.service";
import { DeliverySystemService } from "./delivery-system.service";
import { AssignManualPartnerDto, DeliveryPartnerDto, MarkManualStatusDto, OverrideRebookDto, FeePreviewDto, RedxPickupStoreDto, RedxParcelUpdateDto } from "./dto/delivery-system.dto";
import { RedxStoresService } from "./redx/redx-stores.service";
import { PathaoTrackingWorker } from "./pathao/pathao-tracking.worker";
import { CustomerSmsDispatcher } from "./customer-sms-dispatcher.service";
import { Optional } from "@nestjs/common";
import { SellerCouriersService } from "./seller-couriers.service";
import {
  ReviewSellerCourierAccountDto,
  UpdateGlobalCourierPermissionDto,
  UpdateProviderCourierPermissionDto,
  UpdateSellerCourierPermissionDto,
} from "./dto/courier-permissions.dto";

/**
 * Courier delivery routes.
 *
 * `admin/delivery` is the Admin switchboard (one toggle per courier).
 * `delivery/public` only says which couriers are on. `sellers/me/delivery`
 * books, cancels and refreshes parcels for the signed-in seller. The
 * per-courier webhook routes are called by the couriers themselves, so they
 * carry a shared secret instead of a session.
 */
@Controller("admin/delivery")
export class AdminDeliveryController {
  constructor(
    private readonly delivery: DeliveryService,
    private readonly system: DeliverySystemService,
    @Optional() private readonly pathaoWorker?: PathaoTrackingWorker,
    @Optional() private readonly smsDispatcher?: CustomerSmsDispatcher,
  ) {}

  @Get("worker-health")
  workerHealth() {
    return {
      pathaoTracking: this.pathaoWorker?.health?.() ?? null,
      customerSms: this.smsDispatcher?.health?.() ?? null,
    };
  }

  @Get("overview")
  overview(@Headers("authorization") authorization?: string) {
    return this.delivery.adminOverview(authorization);
  }

  @Get("booking-failures")
  bookingFailures(@Headers("authorization") authorization?: string) {
    return this.delivery.adminBookingFailures(authorization);
  }

  @Get("rates")
  rates(@Headers("authorization") authorization?: string) {
    return this.delivery.adminRates(authorization);
  }

  @Patch("rates/:division")
  updateRate(
    @Headers("authorization") authorization: string | undefined,
    @Param("division") division: string,
    @Body() input: UpdateDeliveryRateDto,
  ) {
    return this.delivery.updateRate(authorization, division, input);
  }

  @Get("charge-policy")
  chargePolicy(@Headers("authorization") authorization?: string) {
    return this.delivery.adminChargePolicy(authorization);
  }

  @Patch("charge-policy")
  updateChargePolicy(@Headers("authorization") authorization: string | undefined, @Body() input: UpdateDeliveryChargePolicyDto) {
    return this.delivery.updateChargePolicy(authorization, input);
  }

  @Get("promotions")
  promotions(@Headers("authorization") authorization?: string) {
    return this.delivery.freeRulesForAdmin(authorization);
  }

  @Post("promotions")
  createPromotion(
    @Headers("authorization") authorization: string | undefined,
    @Body() input: CreateFreeRuleDto,
  ) {
    return this.delivery.createFreeRule(authorization, input);
  }

  @Patch("promotions/:id")
  updatePromotion(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: UpdateFreeRuleDto,
  ) {
    return this.delivery.updateFreeRule(authorization, id, input);
  }

  @Post("product-rules")
  createProductRule(
    @Headers("authorization") authorization: string | undefined,
    @Body() input: CreateFreeRuleDto,
  ) {
    return this.delivery.createFreeRule(authorization, input);
  }

  @Get("seller-couriers")
  sellerCouriers(@Headers("authorization") authorization?: string) {
    return this.delivery.adminSellerCouriers(authorization);
  }

  // ------------------------------------------------ permission engine

  @Get("permissions")
  permissions(@Headers("authorization") authorization?: string) {
    return this.delivery.adminPermissions(authorization);
  }

  @Patch("permissions/global")
  updateGlobalPermissions(
    @Headers("authorization") authorization: string | undefined,
    @Body() input: UpdateGlobalCourierPermissionDto,
  ) {
    return this.delivery.updateGlobalPermissions(authorization, input);
  }

  @Patch("permissions/providers/:provider")
  updateProviderPermission(
    @Headers("authorization") authorization: string | undefined,
    @Param("provider") provider: string,
    @Body() input: UpdateProviderCourierPermissionDto,
  ) {
    return this.delivery.updateProviderPermission(authorization, provider, input);
  }

  @Put("permissions/sellers/:sellerId")
  updateSellerPermission(
    @Headers("authorization") authorization: string | undefined,
    @Param("sellerId") sellerId: string,
    @Body() input: UpdateSellerCourierPermissionDto,
  ) {
    return this.delivery.updateSellerPermission(authorization, sellerId, input);
  }

  /** Seller courier accounts with approval state, plus the review queue. */
  @Get("seller-accounts")
  sellerAccounts(
    @Headers("authorization") authorization?: string,
    @Query("status") status?: string,
    @Query("q") q?: string,
  ) {
    return this.delivery.adminSellerCourierAccounts(authorization, { status, q });
  }

  @Post("seller-accounts/:id/review")
  reviewSellerAccount(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: ReviewSellerCourierAccountDto,
  ) {
    return this.delivery.reviewSellerCourierAccount(authorization, id, input);
  }

  @Get("shipments")
  shipments(@Headers("authorization") authorization?: string) {
    return this.delivery.adminShipments(authorization);
  }

  @Get("shipments/detail")
  shipmentDetail(@Headers("authorization") authorization?: string, @Query("sellerOrderId") sellerOrderId?: string) {
    return this.delivery.adminShipmentDetail(authorization, sellerOrderId ?? "");
  }

  @Get("finance-report")
  financeReport(@Headers("authorization") authorization?: string) {
    return this.delivery.adminFinanceReport(authorization);
  }

  @Get("cod-settlements")
  codSettlements(@Headers("authorization") authorization?: string, @Query("status") status?: string) {
    return this.delivery.adminCodSettlements(authorization, status);
  }

  @Post("cod-settlements/:id/reconcile")
  reconcileCod(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: ReconcileCodDto,
  ) {
    return this.delivery.reconcileCod(authorization, id, input);
  }

  @Get("exceptions")
  deliveryExceptions(@Headers("authorization") authorization?: string) {
    return this.delivery.adminDeliveryExceptions(authorization);
  }

  @Get("riders")
  riders(@Headers("authorization") authorization?: string) {
    return this.delivery.adminRiders(authorization);
  }

  @Post("riders")
  createRider(@Headers("authorization") authorization: string | undefined, @Body() input: CreateRiderDto) {
    return this.delivery.createRider(authorization, input);
  }

  @Patch("riders/:id")
  updateRider(@Headers("authorization") authorization: string | undefined, @Param("id") id: string, @Body() input: UpdateRiderDto) {
    return this.delivery.updateRider(authorization, id, input);
  }

  @Post("shipments/assign")
  assignRider(@Headers("authorization") authorization: string | undefined, @Body() input: AssignRiderDto & { sellerOrderId?: string }) {
    return this.delivery.assignRider(authorization, input.sellerOrderId ?? "", input.riderId, input.note);
  }


  // ------------------------------------------ delivery partners registry
  @Get("partners")
  partners(@Headers("authorization") authorization?: string) {
    return this.system.adminPartners(authorization);
  }

  @Post("partners")
  createPartner(@Headers("authorization") authorization: string | undefined, @Body() input: DeliveryPartnerDto) {
    return this.system.adminCreatePartner(authorization, input);
  }

  @Patch("partners/:id")
  updatePartner(@Headers("authorization") authorization: string | undefined, @Param("id") id: string, @Body() input: DeliveryPartnerDto) {
    return this.system.adminUpdatePartner(authorization, id, input);
  }

  @Delete("partners/:id")
  deletePartner(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.system.adminDeletePartner(authorization, id);
  }

  @Post("partners/:id/test")
  testPartner(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.system.testPartner(authorization, id, "admin");
  }

  @Get("money")
  moneyList(@Headers("authorization") authorization?: string) {
    return this.system.adminMoneyList(authorization);
  }

  @Get("shipments/:sellerOrderId/full")
  shipmentFull(@Headers("authorization") authorization: string | undefined, @Param("sellerOrderId") sellerOrderId: string) {
    return this.system.adminShipmentDetailFull(authorization, sellerOrderId);
  }

  @Get("shipments/:sellerOrderId/label")
  shipmentLabel(@Headers("authorization") authorization: string | undefined, @Param("sellerOrderId") sellerOrderId: string) {
    return this.system.label(authorization, sellerOrderId, "admin");
  }

  @Post("shipments/:sellerOrderId/assign-manual")
  assignManual(@Headers("authorization") authorization: string | undefined, @Param("sellerOrderId") sellerOrderId: string, @Body() input: AssignManualPartnerDto) {
    return this.system.assignManualPartner(authorization, sellerOrderId, input.partnerId, input.reason, "admin");
  }

  @Post("shipments/:sellerOrderId/mark")
  markManual(@Headers("authorization") authorization: string | undefined, @Param("sellerOrderId") sellerOrderId: string, @Body() input: MarkManualStatusDto) {
    return this.system.markManualStatus(authorization, sellerOrderId, input, "admin");
  }

  @Post("shipments/:sellerOrderId/override-rebook")
  overrideRebook(@Headers("authorization") authorization: string | undefined, @Param("sellerOrderId") sellerOrderId: string, @Body() input: OverrideRebookDto) {
    return this.system.overrideRebook(authorization, sellerOrderId, input, "admin");
  }

  @Post("fee-preview")
  feePreview(@Headers("authorization") authorization: string | undefined, @Body() input: FeePreviewDto) {
    return this.system.feePreview(authorization, "admin", input);
  }

  @Get("fee-history")
  feeHistory(@Headers("authorization") authorization?: string) {
    return this.system.feeHistory(authorization);
  }

  @Post("auto-booking/process")
  processQueue(@Headers("authorization") authorization?: string) {
    return this.system.adminProcessQueue(authorization);
  }

  @Patch("settings/:provider")
  updateSetting(
    @Headers("authorization") authorization: string | undefined,
    @Param("provider") provider: string,
    @Body() input: UpdateCourierSettingDto,
  ) {
    return this.delivery.updateSetting(authorization, provider, input);
  }
}

@Controller("delivery")
export class DeliveryController {
  constructor(private readonly delivery: DeliveryService) {}

  @Get("public")
  publicCouriers() {
    return this.delivery.publicCouriers();
  }

  @Get("postcode")
  postcodeCheck(
    @Query("postcode") postcode: string,
    @Query("division") division?: string,
    @Query("subtotalPaisa") subtotalPaisa?: string,
    @Query("weightGrams") weightGrams?: string,
    @Query("productId") productId?: string,
    @Query("variantId") variantId?: string,
    @Query("categoryId") categoryId?: string,
    @Query("sellerId") sellerId?: string,
  ) {
    return this.delivery.postcodeCheck(postcode ?? "", division, subtotalPaisa, weightGrams, productId, variantId, categoryId, sellerId);
  }

  @Get("quote")
  quote(
    @Query("division") division?: string,
    @Query("subtotalPaisa") subtotalPaisa?: string,
    @Query("weightGrams") weightGrams?: string,
    @Query("productId") productId?: string,
    @Query("variantId") variantId?: string,
    @Query("categoryId") categoryId?: string,
    @Query("sellerId") sellerId?: string,
  ) {
    return this.delivery.deliveryQuote(division ?? "", subtotalPaisa ?? "", { weightGrams, productId, variantId, categoryId, sellerId });
  }

  @Post("webhooks/:provider")
  @HttpCode(200)
  webhook(
    @Param("provider") provider: string,
    @Body() body: unknown,
    @Headers() headers: Record<string, string>,
    @Query() query: Record<string, unknown>,
  ) {
    // Query carries the documented RedX `?token=` value; it is verified, never
    // logged or stored.
    return this.delivery.handleWebhook(provider, body, headers, query);
  }
}

@Controller("sellers/me/delivery")
export class SellerDeliveryController {
  constructor(
    private readonly delivery: DeliveryService,
    private readonly sellerCouriers: SellerCouriersService,
    private readonly system: DeliverySystemService,
    private readonly redxStores: RedxStoresService,
  ) {}

  @Get("own-integration")
  ownIntegration(@Headers("authorization") authorization?: string) {
    return this.delivery.sellerOwnIntegrationStatus(authorization);
  }

  @Get("redx/areas")
  redxStoreAreas(@Headers("authorization") authorization: string | undefined, @Query("postCode") postCode?: string, @Query("districtName") districtName?: string) {
    return this.redxStores.sellerAreas(authorization, { postCode, districtName });
  }

  @Get("redx/pickup-stores")
  redxSavedStores(@Headers("authorization") authorization?: string) {
    return this.redxStores.sellerStores(authorization);
  }

  @Get("redx/pickup-stores/live")
  redxLiveStores(@Headers("authorization") authorization?: string) {
    return this.redxStores.sellerLiveStores(authorization);
  }

  @Post("redx/pickup-stores")
  createRedxStore(@Headers("authorization") authorization: string | undefined, @Body() input: RedxPickupStoreDto) {
    return this.redxStores.sellerCreateStore(authorization, input);
  }

  @Get("redx/pickup-stores/:id")
  redxStoreInfo(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.redxStores.sellerStoreInfo(authorization, id);
  }

  @Post("redx/pickup-stores/:id/default")
  redxStoreDefault(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.redxStores.sellerSetDefaultStore(authorization, id);
  }

  @Get("shipments/:sellerOrderId/redx-track")
  redxTrack(@Headers("authorization") authorization: string | undefined, @Param("sellerOrderId") sellerOrderId: string) {
    return this.redxStores.sellerParcelTrack(authorization, sellerOrderId);
  }

  @Patch("shipments/:sellerOrderId/redx-parcel")
  redxParcelUpdate(@Headers("authorization") authorization: string | undefined, @Param("sellerOrderId") sellerOrderId: string, @Body() input: RedxParcelUpdateDto) {
    return this.redxStores.sellerParcelUpdate(authorization, sellerOrderId, input);
  }

  @Get("charge-setting")
  chargeSetting(@Headers("authorization") authorization?: string) {
    return this.delivery.sellerChargeSetting(authorization);
  }

  @Patch("charge-setting")
  updateChargeSetting(@Headers("authorization") authorization: string | undefined, @Body() input: UpdateSellerDeliverySettingDto) {
    return this.delivery.updateSellerChargeSetting(authorization, input);
  }

  @Get("free-rules")
  freeRules(@Headers("authorization") authorization?: string) {
    return this.delivery.sellerFreeRules(authorization);
  }

  @Post("free-rules")
  createFreeRule(
    @Headers("authorization") authorization: string | undefined,
    @Body() input: CreateFreeRuleDto,
  ) {
    return this.delivery.createSellerFreeRule(authorization, input);
  }

  @Patch("free-rules/:id")
  updateFreeRule(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: UpdateFreeRuleDto,
  ) {
    return this.delivery.updateSellerFreeRule(authorization, id, input);
  }


  // ------------------------------------------------ seller courier accounts
  @Get("courier-accounts")
  courierAccounts(@Headers("authorization") authorization?: string) {
    return this.delivery.sellerCourierAccounts(authorization);
  }

  @Post("courier-accounts")
  connectCourier(
    @Headers("authorization") authorization: string | undefined,
    @Body() input: ConnectSellerCourierDto,
  ) {
    return this.delivery.connectSellerCourier(authorization, input.provider, input.credentials ?? {}, input.label);
  }

  @Post("courier-accounts/:provider/test")
  testCourier(
    @Headers("authorization") authorization: string | undefined,
    @Param("provider") provider: string,
  ) {
    return this.delivery.testSellerCourier(authorization, provider);
  }

  // RedX helpers run on the seller's OWN token (area list, pickup stores,
  // charge quote, create pickup store). They never fall back to the
  // platform token, so a seller only ever sees their own account's data.
  @Get("courier-accounts/redx/areas")
  redxAreas(@Headers("authorization") authorization?: string, @Query("post_code") postCode?: string, @Query("district_name") districtName?: string) {
    return this.delivery.sellerRedxAreas(authorization, { postCode, districtName });
  }

  @Get("courier-accounts/redx/pickup-stores")
  redxPickupStores(@Headers("authorization") authorization?: string) {
    return this.delivery.sellerRedxPickupStores(authorization);
  }

  @Post("courier-accounts/redx/charge-quote")
  redxChargeQuote(@Headers("authorization") authorization: string | undefined, @Body() input: RedxChargeDto) {
    return this.delivery.sellerRedxChargeQuote(authorization, {
      deliveryAreaId: input.deliveryAreaId,
      pickupAreaId: input.pickupAreaId,
      codAmountPaisa: BigInt(input.codAmountPaisa),
      weightGrams: input.weightGrams ?? null,
    });
  }

  @Post("courier-accounts/redx/pickup-stores")
  createRedxPickupStore(@Headers("authorization") authorization: string | undefined, @Body() input: CreateRedxPickupStoreDto) {
    return this.delivery.createSellerRedxPickupStore(authorization, input);
  }

  @Get("courier-accounts/redx/pickup-stores/:id")
  redxPickupStoreInfo(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.delivery.sellerRedxPickupStoreInfo(authorization, id);
  }

  @Delete("courier-accounts/:provider")
  disconnectCourier(
    @Headers("authorization") authorization: string | undefined,
    @Param("provider") provider: string,
  ) {
    return this.delivery.disconnectSellerCourier(authorization, provider);
  }

  // ------------------------------------------------------- pickup addresses
  @Get("pickup-addresses")
  listPickups(@Headers("authorization") authorization?: string) {
    return this.delivery.listSellerPickups(authorization);
  }

  @Post("pickup-addresses")
  createPickup(
    @Headers("authorization") authorization: string | undefined,
    @Body() input: CreatePickupAddressDto,
  ) {
    return this.delivery.createSellerPickup(authorization, input);
  }

  @Patch("pickup-addresses/:id")
  updatePickup(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: UpdatePickupAddressDto,
  ) {
    return this.delivery.updateSellerPickup(authorization, id, input);
  }

  @Post("pickup-addresses/:id/default")
  defaultPickup(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
  ) {
    return this.delivery.setDefaultSellerPickup(authorization, id);
  }

  @Delete("pickup-addresses/:id")
  deletePickup(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
  ) {
    return this.delivery.deleteSellerPickup(authorization, id);
  }

  @Get("pathao-locations")
  pathaoLocations(
    @Headers("authorization") authorization: string | undefined,
    @Query("kind") kind?: string,
    @Query("parentId") parentId?: string,
  ) {
    const parent = parentId != null && parentId !== "" ? Number(parentId) : undefined;
    return this.delivery.sellerPathaoLocations(authorization, kind, Number.isFinite(parent) ? parent : undefined);
  }

  // ------------------------------------------ bulk pickup request + handover
  @Get("pickup-batches")
  pickupBatches(@Headers("authorization") authorization?: string) {
    return this.delivery.listPickupBatches(authorization);
  }

  @Get("pickup-batches/eligible")
  pickupBatchEligible(@Headers("authorization") authorization?: string) {
    return this.delivery.pickupBatchEligible(authorization);
  }

  @Post("pickup-batches")
  createPickupBatch(
    @Headers("authorization") authorization: string | undefined,
    @Body() input: CreatePickupBatchDto,
  ) {
    return this.delivery.createPickupBatch(authorization, input);
  }

  @Patch("pickup-batches/:id/handover")
  handoverPickupBatch(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: HandoverPickupBatchDto,
  ) {
    return this.delivery.handoverPickupBatch(authorization, id, input?.note);
  }

  // ------------------------------------------------------------ preferences
  @Get("courier-preferences")
  courierPreferences(@Headers("authorization") authorization?: string) {
    return this.delivery.sellerCourierPreferences(authorization);
  }

  @Put("courier-preferences")
  updateCourierPreferences(
    @Headers("authorization") authorization: string | undefined,
    @Body() input: UpdateCourierPreferencesDto,
  ) {
    return this.delivery.updateSellerCourierPreferences(authorization, input);
  }

  @Get("orders/:id/courier-options")
  courierOptions(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
  ) {
    return this.delivery.sellerCourierOptions(authorization, id);
  }

  @Get("couriers")
  couriers() {
    return this.delivery.publicCouriers();
  }

  @Get("identifiers")
  identifiers(@Headers("authorization") authorization?: string) {
    return this.delivery.sellerIdentifiers(authorization);
  }

  @Patch("identifiers")
  updateIdentifiers(@Headers("authorization") authorization: string | undefined, @Body() input: SellerIdsDto) {
    return this.delivery.updateSellerIdentifiers(authorization, input);
  }

  @Post("orders/bulk-book")
  bulkBook(
    @Headers("authorization") authorization: string | undefined,
    @Body() input: BulkBookDto,
  ) {
    return this.delivery.bulkBookDelivery(authorization, input);
  }

  @Post("orders/:id/book")
  book(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: BookDeliveryDto,
  ) {
    return this.delivery.bookDelivery(authorization, id, input.provider, input.note, input.pickupAddressId);
  }

  @Post("orders/:id/cancel-booking")
  cancelBooking(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: CancelDeliveryDto,
  ) {
    return this.delivery.cancelBooking(authorization, id, input.reason);
  }

  @Post("orders/:id/refresh-status")
  refreshStatus(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.delivery.refreshStatus(authorization, id);
  }

  @Get("orders/:id/booking-history")
  bookingHistory(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.delivery.sellerBookingHistory(authorization, id);
  }

  @Post("orders/:id/delivery-failure")
  recordFailure(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: RecordDeliveryFailureDto,
  ) {
    return this.delivery.recordDeliveryFailure(authorization, id, input);
  }

  @Post("orders/:id/retry-delivery")
  retryDelivery(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.delivery.retryDelivery(authorization, id);
  }

  @Get("failed-deliveries")
  failedDeliveries(@Headers("authorization") authorization?: string) {
    return this.delivery.sellerFailedDeliveries(authorization);
  }

  @Get("cod-settlements")
  codSettlements(@Headers("authorization") authorization?: string) {
    return this.delivery.sellerCodSettlements(authorization);
  }

  @Get("return-shipments")
  returnShipments(@Headers("authorization") authorization?: string) {
    return this.delivery.sellerReturnShipments(authorization);
  }


  // ------------------------------ delivery management (dashboard/partners)
  @Get("dashboard")
  dashboard(@Headers("authorization") authorization?: string) {
    return this.system.sellerDashboard(authorization);
  }

  @Get("partners")
  partners(@Headers("authorization") authorization?: string) {
    return this.system.sellerPartners(authorization);
  }

  @Post("partners")
  createPartner(@Headers("authorization") authorization: string | undefined, @Body() input: DeliveryPartnerDto) {
    return this.system.sellerCreatePartner(authorization, input);
  }

  @Patch("partners/:id")
  updatePartner(@Headers("authorization") authorization: string | undefined, @Param("id") id: string, @Body() input: DeliveryPartnerDto) {
    return this.system.sellerUpdatePartner(authorization, id, input);
  }

  @Delete("partners/:id")
  deletePartner(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.system.sellerDeletePartner(authorization, id);
  }

  @Post("partners/:id/test")
  testPartner(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    return this.system.testPartner(authorization, id, "seller");
  }

  @Get("shipments/:sellerOrderId")
  shipmentDetail(@Headers("authorization") authorization: string | undefined, @Param("sellerOrderId") sellerOrderId: string) {
    return this.system.sellerShipmentDetail(authorization, sellerOrderId);
  }

  @Get("shipments/:sellerOrderId/label")
  shipmentLabel(@Headers("authorization") authorization: string | undefined, @Param("sellerOrderId") sellerOrderId: string) {
    return this.system.label(authorization, sellerOrderId, "seller");
  }

  @Post("shipments/:sellerOrderId/assign-manual")
  assignManual(@Headers("authorization") authorization: string | undefined, @Param("sellerOrderId") sellerOrderId: string, @Body() input: AssignManualPartnerDto) {
    return this.system.assignManualPartner(authorization, sellerOrderId, input.partnerId, input.reason, "seller");
  }

  @Post("shipments/:sellerOrderId/mark")
  markManual(@Headers("authorization") authorization: string | undefined, @Param("sellerOrderId") sellerOrderId: string, @Body() input: MarkManualStatusDto) {
    return this.system.markManualStatus(authorization, sellerOrderId, input, "seller");
  }

  @Post("shipments/:sellerOrderId/override-rebook")
  overrideRebook(@Headers("authorization") authorization: string | undefined, @Param("sellerOrderId") sellerOrderId: string, @Body() input: OverrideRebookDto) {
    return this.system.overrideRebook(authorization, sellerOrderId, input, "seller");
  }

  @Post("fee-preview")
  feePreview(@Headers("authorization") authorization: string | undefined, @Body() input: FeePreviewDto) {
    return this.system.feePreview(authorization, "seller", input);
  }

  @Post("shipments/:sellerOrderId/auto-book")
  autoBook(@Headers("authorization") authorization: string | undefined, @Param("sellerOrderId") sellerOrderId: string) {
    return this.delivery.sellerContext(authorization).then(async ({ seller }) => {
      const owned = await this.system.sellerShipmentDetail(authorization, sellerOrderId);
      void seller; void owned;
      return this.delivery.queueAutoBooking(sellerOrderId, "seller-button");
    });
  }

  @Patch("return-shipments/:id")
  updateReturnShipment(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() input: UpdateReturnShipmentDto,
  ) {
    return this.delivery.updateReturnShipment(authorization, id, input);
  }
}

@Controller("rider")
export class RiderController {
  constructor(private readonly delivery: DeliveryService) {}

  @Get("dashboard")
  dashboard(@Headers("authorization") authorization?: string) {
    return this.delivery.riderDashboard(authorization);
  }

  @Patch("assignments/:id")
  updateAssignment(@Headers("authorization") authorization: string | undefined, @Param("id") id: string, @Body() input: UpdateAssignmentDto) {
    return this.delivery.updateRiderAssignment(authorization, id, input.status, input.failureReason, input.codCollectedPaisa, input.deliveryProofNote);
  }
}

@Controller("customers/me/orders")
export class BuyerDeliveryController {
  constructor(private readonly delivery: DeliveryService) {}

  @Get(":orderId/delivery")
  tracking(@Headers("authorization") authorization: string | undefined, @Param("orderId") orderId: string) {
    return this.delivery.buyerTracking(authorization, orderId);
  }
}
