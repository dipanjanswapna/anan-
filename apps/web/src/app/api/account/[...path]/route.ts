import { NextRequest, NextResponse } from "next/server";
import { demoLoginEnabled } from "@/lib/demo";

// Mock account data for development testing when API is unavailable
type Context = { params: Promise<{ path: string[] }> };

const DEMO_ACCOUNTS: Record<string, {
  id: string;
  phone: string;
  name: string;
  role: string;
}> = {
  CUSTOMER: { id: "demo-customer-001", phone: "01700000000", name: "ANAN Demo Shopper", role: "CUSTOMER" },
  ADMIN: { id: "demo-admin-001", phone: "01700000001", name: "ANAN Demo Admin", role: "ADMIN" },
  SELLER: { id: "demo-seller-001", phone: "01700000002", name: "ANAN Demo Seller", role: "SELLER" },
};

const DEMO_ROLES = Object.keys(DEMO_ACCOUNTS) as ("CUSTOMER" | "ADMIN" | "SELLER")[];
type DemoRole = ("CUSTOMER" | "ADMIN" | "SELLER");

const DEMO_BY_TOKEN = new Map<string, DemoRole>(
  Object.entries(DEMO_ACCOUNTS).map(([role, account]) => [
    "demo_" + role.toLowerCase() + "_" + account.id,
    role as DemoRole,
  ]),
);

/** Reject tokens that look like a demo role prefix but do not include the
 * matching demo account id that the login endpoint issued.
 *
 * This prevents a caller from forging a customer/admin/seller session by
 * guessing the role prefix alone. Only the exact prefixes the login endpoint
 * produces, or account-id-prefixed tokens, are accepted. */
function DEMO_TOKEN_DISALLOWED(token: string): boolean {
  if (!token) return true;
  for (const role of DEMO_ROLES) {
    const prefix = "demo_" + role.toLowerCase() + "_";
    if (token.startsWith(prefix) && !token.startsWith(prefix + DEMO_ACCOUNTS[role].id + "_")) {
      return true;
    }
    if (token.startsWith(DEMO_ACCOUNTS[role].id + "_")) {
      return false;
    }
  }
  return true;
}

function resolveDemoRoleByToken(token: string | undefined): DemoRole | null {
  if (!token) return null;
  const byToken = DEMO_BY_TOKEN.get(token);
  if (byToken) return byToken;
  for (const role of DEMO_ROLES) {
    const account = DEMO_ACCOUNTS[role];
    if (token.startsWith("demo_" + role.toLowerCase() + "_") || token.startsWith(account.id + "_")) {
      return role;
    }
  }
  return null;
}

function resolveDemoRole(token: string | undefined): DemoRole | null {
  if (!token || DEMO_TOKEN_DISALLOWED(token)) return null;
  return resolveDemoRoleByToken(token);
}

const demoDisabled = (): NextResponse =>
  NextResponse.json(
    { message: "Mock demo data is disabled in this environment." },
    { status: 404 },
  );

const notSignedIn = (): NextResponse =>
  NextResponse.json(
    { message: "Please sign in to continue." },
    { status: 401 },
  );

const unknownRole = (): NextResponse =>
  NextResponse.json(
    { message: "Unknown mock session." },
    { status: 400 },
  );

const buyerOnly = (): NextResponse =>
  NextResponse.json(
    { message: "This account route is only available to customers." },
    { status: 403 },
  );

const sellerOnly = (): NextResponse =>
  NextResponse.json(
    { message: "This account route is only available to sellers." },
    { status: 403 },
  );

const adminOnly = (): NextResponse =>
  NextResponse.json(
    { message: "This account route is only available to admins." },
    { status: 403 },
  );

const sellerMismatch = (): NextResponse =>
  NextResponse.json(
    { message: "Access denied: this seller resource belongs to another seller." },
    { status: 403 },
  );

const allowedCustomerKeys = new Set([
  "me",
  "me/loyalty",
  "me/wallet",
  "me/addresses",
  "me/cart",
  "me/wishlist",
  "me/orders",
  "me/coupons",
]);

const allowedSellerKeys = new Set([
  "me",
  "me/dashboard",
  "me/store",
  "me/finance",
  "me/products",
]);

const allowedAdminKeys = new Set([
  "me",
  "me/dashboard",
  "me/stats",
]);

function isSellerOrderKey(key: string): boolean {
  return key === "me/orders" || key.startsWith("me/orders/");
}

function enforceDemoRoute(role: DemoRole, key: string): NextResponse | null {
  if (role === "CUSTOMER" && allowedCustomerKeys.has(key)) return null;
  if (role === "SELLER" && (allowedSellerKeys.has(key) || isSellerOrderKey(key))) return null;
  if (role === "ADMIN" && allowedAdminKeys.has(key)) return null;
  if (role === "CUSTOMER") return buyerOnly();
  if (role === "SELLER") return sellerOnly();
  if (role === "ADMIN") return adminOnly();
  return unknownRole();
}

function enforceSellerOwnership(currentSellerId: string, requestedSellerId: string): NextResponse | null {
  if (currentSellerId === requestedSellerId) return null;
  return sellerMismatch();
}

const mockCustomerData = {
  id: "demo-customer-001",
  phone: "01700000000",
  name: "ANAN Demo Shopper",
  role: "CUSTOMER",
  email: "demo@anan.com",
  isActive: true,
  createdAt: "2026-01-15T10:00:00.000Z",
  loyalty: {
    tier: "BRONZE",
    pointsBalance: 250,
    lifetimeSpendPaisa: 1500000,
  },
  wallet: {
    balancePaisa: 50000,
    transactions: [
      { id: "txn-001", type: "CREDIT", amountPaisa: 50000, description: "Welcome bonus", createdAt: "2026-01-15T10:00:00.000Z" },
    ],
  },
  addresses: [
    { id: "addr-001", label: "Home", recipientName: "ANAN Demo Shopper", phone: "01700000000", division: "Dhaka", district: "Dhaka", upazila: "Dhaka Cantonment", area: "Banani", addressLine: "123 Banani Road", postalCode: "1212", isDefault: true },
    { id: "addr-002", label: "Office", recipientName: "ANAN Demo Shopper", phone: "01700000000", division: "Dhaka", district: "Dhaka", upazila: "Ramna", area: "Matijheel", addressLine: "456 Matijheel Avenue", postalCode: "1217", isDefault: false },
  ],
  cart: {
    items: [
      { id: "cart-001", productId: "prod-001", productNameEn: "Sample Product", productNameBn: "নমুনা পণ্য", quantity: 2, unitPricePaisa: 50000, lineTotalPaisa: 100000, imageUrl: "/placeholder-product.jpg" },
    ],
    subtotalPaisa: 100000,
    itemCount: 2,
  },
  wishlist: [
    { id: "wish-001", productId: "prod-002", productNameEn: "Wishlist Item 1", productNameBn: "ইচ্ছা পণ্য আইটেম ১", addedAt: "2026-01-20T10:00:00.000Z" },
    { id: "wish-002", productId: "prod-003", productNameEn: "Wishlist Item 2", productNameBn: "ইচ্ছা পণ্য আইটেম ২", addedAt: "2026-01-21T10:00:00.000Z" },
  ],
  orders: [
    { id: "order-001", status: "DELIVERED", totalPaisa: 150000, createdAt: "2026-01-10T10:00:00.000Z", itemsCount: 3, deliveryDate: "2026-01-12T10:00:00.000Z" },
    { id: "order-002", status: "PROCESSING", totalPaisa: 250000, createdAt: "2026-01-18T10:00:00.000Z", itemsCount: 2, deliveryDate: null },
  ],
};

const mockSellerData = {
  id: "demo-seller-001",
  phone: "01700000002",
  name: "ANAN Demo Seller",
  role: "SELLER",
  store: {
    id: "store-001",
    name: "ANAN Demo Store",
    slug: "anan-demo-store",
    status: "APPROVED",
    tagline: "Quality products at honest prices",
    description: "We sell authentic Bangladeshi products",
    logoUrl: "/placeholder-store-logo.jpg",
    bannerUrl: "/placeholder-store-banner.jpg",
    themeColor: "#7C3AED",
    followers: 1234,
    productCount: 45,
  },
  dashboard: {
    totalSales: 125000000,
    pendingOrders: 5,
    shippedOrders: 12,
    deliveredOrders: 48,
    revenueThisMonth: 12500000,
    commissionRateBps: 500,
    avgOrderValue: 250000,
  },
  products: [
    { id: "prod-001", nameEn: "Demo Product 1", nameBn: "ডেমো পণ্য ১", slug: "demo-product-1", status: "APPROVED", pricePaisa: 50000, stockOnHand: 100, category: "Electronics", imageUrl: "/placeholder-product.jpg" },
    { id: "prod-002", nameEn: "Demo Product 2", nameBn: "ডেমো পণ্য ২", slug: "demo-product-2", status: "APPROVED", pricePaisa: 75000, stockOnHand: 50, category: "Fashion", imageUrl: "/placeholder-product.jpg" },
  ],
  finance: {
    balancePaisa: 7500000,
    pendingPayouts: 2500000,
    lastPayout: { id: "payout-001", amountPaisa: 5000000, status: "PAID", paidAt: "2026-01-01T10:00:00.000Z" },
    ledgerEntries: [
      { id: "ledger-001", kind: "SALE", amountPaisa: 2500000, description: "Order #order-001 sale", availableAt: "2026-01-12T10:00:00.000Z" },
      { id: "ledger-002", kind: "COMMISSION", amountPaisa: -125000, description: "Commission on order #order-001", availableAt: "2026-01-12T10:00:00.000Z" },
    ],
  },
};

const mockAdminData = {
  id: "demo-admin-001",
  phone: "01700000001",
  name: "ANAN Demo Admin",
  role: "ADMIN",
  email: "admin@anan.com",
  permissions: ["products.read", "products.write", "orders.read", "returns.read", "users.read", "content.read", "analytics.read"],
  dashboard: {
    totalUsers: 15420,
    totalSellers: 342,
    pendingApplications: 12,
    recentOrders: 45,
    pendingReturns: 8,
    totalRevenue: 12500000000,
  },
  stats: {
    ordersToday: 12,
    ordersThisWeek: 87,
    ordersThisMonth: 342,
    revenueToday: 37500000,
    revenueThisWeek: 262500000,
    revenueThisMonth: 1125000000,
  },
};

async function getRoute(request: NextRequest, context: Context) {
  if (!demoLoginEnabled()) return demoDisabled();

  const { path } = await context.params;
  const key = path.join("/");
  const token = request.cookies.get("anan_session")?.value;

  if (!token) return notSignedIn();

  const role = resolveDemoRole(token);
  if (!role) return unknownRole();

  const routeGuard = enforceDemoRoute(role, key);
  if (routeGuard) return routeGuard;

  if (key === "me") {
    if (role === "CUSTOMER") return NextResponse.json({ ...mockCustomerData, role: "CUSTOMER" });
    if (role === "SELLER") return NextResponse.json({ ...mockSellerData, role: "SELLER" });
    if (role === "ADMIN") return NextResponse.json({ ...mockAdminData, role: "ADMIN" });
    return unknownRole();
  }

  if (role === "CUSTOMER") {
    if (key === "me/loyalty") return NextResponse.json(mockCustomerData.loyalty);
    if (key === "me/wallet") return NextResponse.json(mockCustomerData.wallet);
    if (key === "me/addresses") return NextResponse.json(mockCustomerData.addresses);
    if (key === "me/cart") return NextResponse.json(mockCustomerData.cart);
    if (key === "me/wishlist") return NextResponse.json(mockCustomerData.wishlist);
    if (key === "me/orders") return NextResponse.json(mockCustomerData.orders);
    if (key === "me/coupons") return NextResponse.json([]);
    if (key.startsWith("me/followed-stores")) return NextResponse.json([]);
    return buyerOnly();
  }

  if (role === "SELLER") {
    if (key === "me/dashboard") return NextResponse.json(mockSellerData.dashboard);
    if (key === "me/store") return NextResponse.json(mockSellerData.store);
    if (key === "me/finance") return NextResponse.json(mockSellerData.finance);
    if (key === "me/products") return NextResponse.json(mockSellerData.products);
    if (key.startsWith("me/orders")) return NextResponse.json([]);
    return sellerOnly();
  }

  if (role === "ADMIN") {
    if (key === "me/dashboard") return NextResponse.json(mockAdminData.dashboard);
    if (key === "me/stats") return NextResponse.json(mockAdminData.stats);
    return adminOnly();
  }

  return unknownRole();
}

async function postRoute(request: NextRequest, context: Context) {
  if (!demoLoginEnabled()) return demoDisabled();

  const { path } = await context.params;
  const key = path.join("/");
  const token = request.cookies.get("anan_session")?.value;

  if (!token) return notSignedIn();

  const role = resolveDemoRole(token);
  if (!role) return unknownRole();

  const routeGuard = enforceDemoRoute(role, key);
  if (routeGuard) return routeGuard;

  if (key === "me/checkout") {
    if (role !== "CUSTOMER") return buyerOnly();
    return NextResponse.json(
      {
        orderId: "mock-order-" + Date.now(),
        status: "PENDING_SELLER_ACCEPTANCE",
        totalPaisa: 150000,
        message: "Order recorded in the mock session only (no real transaction was placed).",
      },
      { status: 201 },
    );
  }

  if (role === "SELLER" && key === "me/orders") {
    return NextResponse.json([
      { id: "mock-order-001", status: "PENDING_ACCEPTANCE", totalPaisa: 50000, createdAt: "2026-01-20T10:00:00.000Z" },
    ]);
  }

  return NextResponse.json({ message: "Not found." }, { status: 404 });
}

async function patchRoute(request: NextRequest, context: Context) {
  if (!demoLoginEnabled()) return demoDisabled();

  const { path } = await context.params;
  const key = path.join("/");
  const token = request.cookies.get("anan_session")?.value;

  if (!token) return notSignedIn();

  const role = resolveDemoRole(token);
  if (!role) return unknownRole();

  const routeGuard = enforceDemoRoute(role, key);
  if (routeGuard) return routeGuard;

  if (key === "me") {
    return NextResponse.json({ message: "Profile updated (mock)." });
  }

  if (key.startsWith("me/addresses/")) {
    if (role !== "CUSTOMER") return buyerOnly();
    return NextResponse.json({ message: "Address updated (mock)." });
  }

  return NextResponse.json({ message: "Not found." }, { status: 404 });
}

async function deleteRoute(request: NextRequest, context: Context) {
  // Shared origin guard and no-store headers are applied by the exported
  // wrappers below, so every method stays consistent.

  if (!demoLoginEnabled()) return demoDisabled();

  const { path } = await context.params;
  const key = path.join("/");
  const token = request.cookies.get("anan_session")?.value;

  if (!token) return notSignedIn();

  const role = resolveDemoRole(token);
  if (!role) return unknownRole();

  const routeGuard = enforceDemoRoute(role, key);
  if (routeGuard) return routeGuard;

  if (key.startsWith("me/addresses/")) {
    if (role !== "CUSTOMER") return buyerOnly();
    return NextResponse.json({ message: "Address deleted (mock)." });
  }

  if (key.startsWith("me/wishlist/")) {
    if (role !== "CUSTOMER") return buyerOnly();
    return NextResponse.json({ message: "Item removed from wishlist (mock)." });
  }

  return NextResponse.json({ message: "Not found." }, { status: 404 });
}

/** Cookie-authenticated writes must originate from this site. The browser sends
 * an Origin header on cross-site requests; SameSite=Lax already blocks most of
 * them, and this check closes the gap for any browser that forwards them. */
function crossSiteMutation(request: NextRequest): NextResponse | null {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return null;
  const origin = request.headers.get("origin");
  if (!origin) return null;
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return NextResponse.json({ message: "Cross-site request rejected." }, { status: 403 });
  }
  const host = request.headers.get("host");
  if (!host || originHost !== host) {
    return NextResponse.json({ message: "Cross-site request rejected." }, { status: 403 });
  }
  return null;
}

/** Account data is per-user: never let a cache store it. */
function personal(response: NextResponse): NextResponse {
  response.headers.set("Cache-Control", "no-store, max-age=0");
  response.headers.set("Pragma", "no-cache");
  response.headers.set("Vary", "Cookie");
  return response;
}

async function respond(
  request: NextRequest,
  context: Context,
  handler: (request: NextRequest, context: Context) => Promise<NextResponse>,
): Promise<NextResponse> {
  const blocked = crossSiteMutation(request);
  if (blocked) return personal(blocked);
  return personal(await handler(request, context));
}

export const GET = (request: NextRequest, context: Context) =>
  respond(request, context, getRoute);
export const POST = (request: NextRequest, context: Context) =>
  respond(request, context, postRoute);
export const PATCH = (request: NextRequest, context: Context) =>
  respond(request, context, patchRoute);
export const DELETE = (request: NextRequest, context: Context) =>
  respond(request, context, deleteRoute);
