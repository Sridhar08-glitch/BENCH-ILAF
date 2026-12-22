// Products, orders and bookings. The owner's calls go through this app's /api/proxy like the main client (lib/api.ts);
// the visitor's calls go straight to the public API without cookies, like the contact form (lib/public-api.ts).
import { ApiError, errorFromResponse, waitingError } from "./api";
import { API_PUBLIC_URL } from "./config";
import { runtimeT } from "./i18n";
import type { AvailabilityDay, BookingSettings } from "./commerce/booking";
import type { OptionGroup, ProductImage } from "./commerce/product-options";
import type { GrantState, MemberStatus, ProductKind } from "./commerce/digital";
import type { EventSource } from "./types";
import type { BuyerReview, OwnerReview, ReviewFilter, ReviewRequest, ReviewSummary } from "./commerce/reviews";

export type { BookingSettings } from "./commerce/booking";

// ---------------------------------------------------------------- shapes

export interface Product {
  id: string;
  section_id: string | null;
  title: string;
  description: string;
  price: string;
  currency: string;
  image_url: string | null;
  badge: string;
  /** The group the item is shown under; empty for items from before categories. */
  category?: string;
  /** Dietary and highlight tags of a menu item (up to six, from the fixed list in lib/commerce/venue.ts). */
  tags?: string[];
  meta: Record<string, unknown>;
  on: boolean;
  order: number;
  stock: number | null;
  /** The detail popup's fields. An older API answer has none of them. */
  long_description?: string;
  images?: ProductImage[];
  options?: OptionGroup[];
  min_qty?: number | null;
  max_qty?: number | null;
  sku?: string;
  /** What is sold; an older answer has none and the item is physical. */
  kind?: ProductKind;
  /** Membership only: how many days one purchase lasts. */
  duration_days?: number | null;
  /** The one file of a digital product or free download (its name and size are shown to the buyer; the file itself is private). */
  file?: { name: string; size: number; type: string } | null;
  created_at?: string;
  updated_at?: string;
}

export type ProductInput = Partial<Pick<Product, "kind" | "duration_days" | "title" | "description" | "long_description" | "price" | "currency" | "badge" | "category" | "tags" | "meta" | "on" | "order" | "stock" | "section_id" | "options" | "min_qty" | "max_qty" | "sku">> & { image?: null };

export type OrderStatus = "new" | "confirmed" | "ready" | "delivered" | "cancelled";
/** How a restaurant order is served. An order without a type is a delivery. */
export type OrderType = "delivery" | "dine_in" | "pickup";
export type PaymentStatus = "unpaid" | "paid" | "refunded";
export type PaymentMethod = "cod" | "whatsapp" | "card_later";
export type BookingStatus = "requested" | "confirmed" | "done" | "cancelled";

export interface OrderLine {
  product_id: string;
  title: string;
  unit_price: string;
  currency: string;
  qty: number;
  /** The choices made, {group name: value label}; only present when the product has options. */
  options?: Record<string, string>;
  sku?: string;
}

export interface Order {
  id: string;
  number: string;
  card_id: string | null;
  card_name: string;
  customer_name: string;
  customer_phone: string;
  customer_email: string;
  note: string;
  address: string;
  items: OrderLine[];
  subtotal: string;
  /** What the shop charged for delivery; "0.00" for free delivery and for orders from before delivery fees. */
  delivery_fee?: string;
  /** The discount code the buyer used and what it took off the items; empty and "0.00" without one and on older orders. */
  discount_code?: string;
  discount_amount?: string;
  total: string;
  currency: string;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  pay_url: string | null;
  status: OrderStatus;
  consented_at: string | null;
  /** The buyer ticked "Send me offers". */
  marketing_ok?: boolean;
  /** Loyalty points the buyer spent on this order. */
  points_used?: number;
  /** The download rights of its digital lines (never the secret link). */
  downloads?: OrderGrant[];
  /** Restaurant mode only (a shop's answer has none of these). */
  order_type?: OrderType;
  table_id?: string | null;
  table_name?: string;
  ticket_number?: number | null;
  /** "HH:MM" the buyer asked to pick up at; empty for as soon as ready. */
  pickup_time?: string;
  created_at: string;
  updated_at: string;
}

/** The right to download one file of an order: how many times, until when, and its state. */
export interface OrderGrant {
  id: string;
  product_id: string;
  title: string;
  file_name: string;
  file_size: number;
  state: GrantState;
  downloads: number;
  max_downloads: number;
  downloads_left: number;
  expires_at: string;
  revoked_at: string | null;
  last_sent_at: string | null;
}

/** A members-only post of a card. */
export interface MemberPost {
  id: string;
  title: string;
  body: string;
  pinned: boolean;
  file: { name: string; size: number; type: string } | null;
  published_at: string;
  created_at: string;
}

/** One member of a card (owner's view). */
export interface Member {
  id: string;
  name: string;
  phone: string;
  email: string;
  starts_at: string;
  ends_at: string;
  status: MemberStatus;
  days_left: number;
  created_at: string;
}

/** One discount code of a card (owner's view). Money is text with two places. */
export interface DiscountCode {
  id: string;
  code: string;
  kind: "percent" | "fixed";
  value: string;
  min_order: string;
  expires_on: string | null;
  max_uses: number | null;
  used: number;
  on: boolean;
  created_at: string;
}

export type DiscountInput = Partial<Pick<DiscountCode, "code" | "kind" | "value" | "min_order" | "expires_on" | "max_uses" | "on">>;

/** What the checkout learns about a code for the current basket. */
export interface DiscountCheck {
  code: string;
  kind: "percent" | "fixed";
  discount: string;
  subtotal: string;
  currency: string;
}

export interface BookingRow {
  id: string;
  card_id: string | null;
  card_name: string;
  start_at: string;
  end_at: string;
  local_start: string;
  timezone: string;
  name: string;
  email: string;
  phone: string;
  note: string;
  status: BookingStatus;
  consented_at: string | null;
  created_at: string;
}

/** How a card's shop takes orders (owner's view). Money is text with two places ("5.00"). */
export interface StoreSettings {
  delivery_fee: string;
  min_order: string;
  pickup_only: boolean;
  checkout_note: string;
  closed: boolean;
  closed_message: string;
  /** Up to 6 Instagram post addresses, shown on the public card. */
  instagram_posts: string[];
  /** Restaurant and cafe mode (an older answer has none of these). */
  venue_mode?: "shop" | "restaurant";
  dine_in_enabled?: boolean;
  pickup_enabled?: boolean;
  delivery_enabled?: boolean;
  table_ordering?: boolean;
  call_waiter_enabled?: boolean;
  prep_time_minutes?: number;
  service_note?: string;
  enforce_hours?: boolean;
}

/** What a visitor may know about a restaurant (the `venue` block of the public store; a shop has none). `open_now` is null without opening hours. */
export interface PublicVenue {
  venue_mode: "restaurant";
  dine_in_enabled: boolean;
  pickup_enabled: boolean;
  delivery_enabled: boolean;
  table_ordering: boolean;
  call_waiter_enabled: boolean;
  prep_time_minutes: number;
  service_note: string;
  enforce_hours: boolean;
  open_now: boolean | null;
}

/** A table of a restaurant card (owner's view). `code` is what the QR code carries in ?table=. */
export interface VenueTable { id: string; name: string; code: string; order: number; active: boolean; created_at: string }
export type TableRequestKind = "call_waiter" | "bill";
export interface TableRequestRow { id: string; table_id: string | null; table_name: string; kind: TableRequestKind; status: "open" | "done"; created_at: string; handled_at: string | null }
export interface KitchenData { orders: Order[]; requests: TableRequestRow[]; prep_time_minutes: number; call_waiter_enabled: boolean }
/** A table the visitor's QR code points at. */
export interface PublicTable { id: string; name: string; ordering: boolean; call_waiter: boolean }

/** What the checkout needs from the shop. The fee is "0.00" when pickup only; closed_message is filled when closed. */
export interface PublicStore {
  /** The owner switched loyalty points on for this shop. */
  loyalty?: boolean;
  delivery_fee: string;
  min_order: string;
  pickup_only: boolean;
  note: string;
  closed: boolean;
  closed_message: string;
  instagram_posts?: string[];
  /** Only a restaurant or cafe has this block. */
  venue?: PublicVenue;
}

export interface SalesReport {
  days: number;
  from: string;
  to: string;
  currency: string | null;
  orders: number;
  counted_orders: number;
  revenue: string;
  average_order: string;
  by_status: Record<OrderStatus, number>;
  per_day: { date: string; revenue: string }[];
  top_products: { product_id: string; title: string; qty: number; revenue: string }[];
  /** Saved-basket reminders sent in these days and how many of those baskets ended in an order (counts only). */
  baskets?: { sent: number; recovered: number };
}

/** One customer of a shop: the orders that share a phone (last 8 digits), counted by the server. `spent` leaves out cancelled orders. */
export interface Customer {
  phone_key: string;
  name: string;
  phone: string;
  email: string;
  orders: number;
  spent: string;
  currency: string;
  /** Money per currency, largest first: "120 QAR + 30 USD". `spent` and `currency` are the customer's primary currency (latest order). */
  totals: { currency: string; total: string }[];
  first_order_at: string;
  last_order_at: string;
  /** The owner's labels and whether the customer ticked "Send me offers" on any order. */
  labels?: string[];
  marketing_ok?: boolean;
}

export interface LoyaltyLine { id: string; points: number; reason: "earn" | "redeem" | "refund" | "adjust"; note: string; order_number: string | null; by: string | null; created_at: string }
export interface CustomerLoyalty { card_id: string; card_name: string; enabled: boolean; balance: number; history: LoyaltyLine[] }
export type CustomerDetail = Customer & { history: Order[]; loyalty?: CustomerLoyalty[] };

/** Loyalty points, basket reminders and the after-delivery mail of one card (owner's view). */
export interface ShopAutomation {
  loyalty_enabled: boolean;
  points_per_unit: string;
  reward_points: number;
  reward_value: string;
  basket_reminders_enabled: boolean;
  followup_enabled: boolean;
  followup_text: string;
  followup_discount_code: string;
}

export interface QuickReply { id: string; name: string; text: string }
export interface BroadcastInfo {
  customers: number;
  emails: number;
  max_recipients: number;
  whatsapp: { name: string; phone: string }[];
  history: { id: string; subject: string; audience: string; recipients: number; created_at: string }[];
}

export interface Page<T> {
  count: number;
  page: number;
  pages: number;
  page_size: number;
  results: T[];
}

// ---------------------------------------------------------------- the owner's calls

function saveBlob(blob: Blob, name: string) {
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 10_000);
}

type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

async function fail(res: Response): Promise<never> {
  let json: Parameters<typeof errorFromResponse>[1] = null;
  try {
    json = (await res.json()) as typeof json;
  } catch {
    /* not JSON */
  }
  throw errorFromResponse(res, json);
}

async function call<T>(method: Method, path: string, body?: unknown, form?: FormData): Promise<T> {
  const init: RequestInit = { method, credentials: "same-origin" };
  if (form) init.body = form;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers = { "Content-Type": "application/json" };
  }
  if (method !== "GET") {
    const waiting = waitingError();
    if (waiting) throw waiting;
  }
  let res: Response;
  try {
    res = await fetch(`/api/proxy/${path}`, init);
  } catch {
    throw new ApiError(0, "network_error", runtimeT("err.offline"));
  }
  if (!res.ok) return fail(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** The owner call to this app proxy (cookies, throttle wait, ApiError), for the extras client too. */
export { call as proxyCall };

export const commerceApi = {
  // products
  products: (card: string) => call<Product[]>("GET", `cards/${card}/products`),
  createProduct: (card: string, body: ProductInput & { title: string }) => call<Product>("POST", `cards/${card}/products`, body),
  updateProduct: (card: string, id: string, patch: ProductInput) => call<Product>("PATCH", `cards/${card}/products/${id}`, patch),
  deleteProduct: (card: string, id: string) => call<void>("DELETE", `cards/${card}/products/${id}`),
  uploadProductImage: (card: string, id: string, file: File) => {
    const f = new FormData();
    f.append("file", file);
    return call<{ image_url: string }>("POST", `cards/${card}/products/${id}/image`, undefined, f);
  },

  addProductImage: (card: string, id: string, file: File) => {
    const f = new FormData();
    f.append("file", file);
    return call<ProductImage>("POST", `cards/${card}/products/${id}/images`, undefined, f);
  },
  /** The pictures after the change: the answer of the API is the whole list, the first one is the cover. */
  deleteProductImage: (card: string, id: string, imageId: string) => call<ProductImage[]>("DELETE", `cards/${card}/products/${id}/images/${imageId}`),
  makeProductCover: (card: string, id: string, imageId: string) => call<ProductImage[]>("PATCH", `cards/${card}/products/${id}/images/${imageId}`, { cover: true }),
  reorderProductImages: (card: string, id: string, ids: string[]) => call<ProductImage[]>("POST", `cards/${card}/products/${id}/images/reorder`, { ids }),

  uploadProductFile: (card: string, id: string, file: File) => {
    const f = new FormData();
    f.append("file", file);
    return call<Product>("POST", `cards/${card}/products/${id}/file`, undefined, f);
  },
  deleteProductFile: (card: string, id: string) => call<Product>("DELETE", `cards/${card}/products/${id}/file`),

  // members-only posts and members
  memberPosts: (card: string) => call<MemberPost[]>("GET", `cards/${card}/member-posts`),
  createMemberPost: (card: string, body: { title: string; body: string; pinned?: boolean }) => call<MemberPost>("POST", `cards/${card}/member-posts`, body),
  updateMemberPost: (card: string, id: string, patch: { title?: string; body?: string; pinned?: boolean }) => call<MemberPost>("PATCH", `cards/${card}/member-posts/${id}`, patch),
  deleteMemberPost: (card: string, id: string) => call<void>("DELETE", `cards/${card}/member-posts/${id}`),
  uploadMemberPostFile: (card: string, id: string, file: File) => {
    const f = new FormData();
    f.append("file", file);
    return call<MemberPost>("POST", `cards/${card}/member-posts/${id}/file`, undefined, f);
  },
  deleteMemberPostFile: (card: string, id: string) => call<MemberPost>("DELETE", `cards/${card}/member-posts/${id}/file`),
  members: (card: string) => call<Member[]>("GET", `cards/${card}/memberships`),
  memberAction: (card: string, id: string, action: "revoke" | "extend" | "resend") => call<Member>("PATCH", `cards/${card}/memberships/${id}`, { action }),
  downloadMembersCsv: async (card: string): Promise<void> => {
    const waiting = waitingError();
    if (waiting) throw waiting;
    let res: Response;
    try {
      res = await fetch(`/api/proxy/cards/${card}/memberships/export`, { credentials: "same-origin" });
    } catch {
      throw new ApiError(0, "network_error", runtimeT("err.offline"));
    }
    if (!res.ok) return fail(res);
    saveBlob(await res.blob(), "members.csv");
  },
  /** Send the download link of an order line again (a fresh link, fresh limits), or take the right away. */
  grantAction: (ws: string, order: string, grant: string, action: "resend" | "revoke") => call<OrderGrant>("POST", `workspaces/${ws}/orders/${order}/downloads/${grant}/${action}`),

  // discount codes
  discountCodes: (card: string) => call<DiscountCode[]>("GET", `cards/${card}/discount-codes`),
  createDiscountCode: (card: string, body: DiscountInput) => call<DiscountCode>("POST", `cards/${card}/discount-codes`, body),
  updateDiscountCode: (card: string, id: string, patch: DiscountInput) => call<DiscountCode>("PATCH", `cards/${card}/discount-codes/${id}`, patch),
  deleteDiscountCode: (card: string, id: string) => call<void>("DELETE", `cards/${card}/discount-codes/${id}`),

  // booking settings
  bookingSettings: (card: string) => call<BookingSettings>("GET", `cards/${card}/booking-settings`),
  saveBookingSettings: (card: string, body: BookingSettings) => call<BookingSettings>("PUT", `cards/${card}/booking-settings`, body),

  // store settings and the sales report
  storeSettings: (card: string) => call<StoreSettings>("GET", `cards/${card}/store-settings`),
  saveStoreSettings: (card: string, body: Partial<StoreSettings>) => call<StoreSettings>("PUT", `cards/${card}/store-settings`, body),
  // restaurant tables, table requests and the kitchen board
  tables: (card: string) => call<VenueTable[]>("GET", `cards/${card}/tables`),
  addTable: (card: string, name: string) => call<VenueTable[]>("POST", `cards/${card}/tables`, { name }),
  addTables: (card: string, body: { count: number; prefix?: string; start?: number }) => call<VenueTable[]>("POST", `cards/${card}/tables`, body),
  updateTable: (card: string, id: string, patch: { name?: string; active?: boolean; order?: number }) => call<VenueTable>("PATCH", `cards/${card}/tables/${id}`, patch),
  deleteTable: (card: string, id: string) => call<void>("DELETE", `cards/${card}/tables/${id}`),
  kitchen: (card: string) => call<KitchenData>("GET", `cards/${card}/kitchen`),
  finishRequest: (card: string, id: string) => call<TableRequestRow>("PATCH", `cards/${card}/table-requests/${id}`, { status: "done" }),
  salesReport: (ws: string, days: 7 | 30 | 90) => call<SalesReport>("GET", `workspaces/${ws}/orders/report?days=${days}`),

  // orders (owner and team)
  orders: (ws: string, query: string) => call<Page<Order>>("GET", `workspaces/${ws}/orders?${query}`),
  updateOrder: (ws: string, id: string, patch: { status?: OrderStatus; payment_status?: PaymentStatus; note?: string }) => call<Order>("PATCH", `workspaces/${ws}/orders/${id}`, patch),
  /** Download the CSV of the same filters. `truncated` says the row cap cut the file short. */
  downloadOrdersCsv: async (ws: string, query: string): Promise<{ truncated: boolean }> => {
    const waiting = waitingError();
    if (waiting) throw waiting;
    let res: Response;
    try {
      res = await fetch(`/api/proxy/workspaces/${ws}/orders/export?${query}`, { credentials: "same-origin" });
    } catch {
      throw new ApiError(0, "network_error", runtimeT("err.offline"));
    }
    if (!res.ok) return fail(res);
    const blob = await res.blob();
    const name = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(res.headers.get("content-disposition") ?? "")?.[1];
    const href = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = href;
    a.download = name ? decodeURIComponent(name) : "orders.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(href), 10_000);
    return { truncated: res.headers.get("X-Rows-Truncated") === "1" };
  },

  // reviews (the orders the person may see)
  reviews: (ws: string, filter: ReviewFilter, page: number) => call<Page<OwnerReview> & { summary: ReviewSummary }>("GET", `workspaces/${ws}/reviews?filter=${filter}&page=${page}`),
  updateReview: (ws: string, id: string, patch: { reply?: string; status?: "visible" | "hidden" }) => call<OwnerReview>("PATCH", `workspaces/${ws}/reviews/${id}`, patch),

  // customers (owner and admin)
  customers: (ws: string, query: string) => call<Page<Customer> & { all_labels?: string[] }>("GET", `workspaces/${ws}/customers?${query}`),
  addCustomerLabel: (ws: string, key: string, label: string) => call<{ labels: string[] }>("POST", `workspaces/${ws}/customers/${encodeURIComponent(key)}/labels`, { label }),
  removeCustomerLabel: (ws: string, key: string, label: string) => call<{ labels: string[] }>("DELETE", `workspaces/${ws}/customers/${encodeURIComponent(key)}/labels?label=${encodeURIComponent(label)}`),
  adjustPoints: (ws: string, key: string, body: { card_id: string; points: number; note: string }) => call<{ balance: number }>("POST", `workspaces/${ws}/customers/${encodeURIComponent(key)}/loyalty-adjust`, body),
  eraseContact: (ws: string, body: { phone?: string; email?: string }) => call<{ erased: boolean }>("POST", `workspaces/${ws}/privacy/erase-contact`, { ...body, confirm: true }),
  shopAutomation: (card: string) => call<ShopAutomation>("GET", `cards/${card}/shop-automation`),
  saveShopAutomation: (card: string, body: Partial<ShopAutomation>) => call<ShopAutomation>("PUT", `cards/${card}/shop-automation`, body),
  quickReplies: (ws: string) => call<QuickReply[]>("GET", `workspaces/${ws}/quick-replies`),
  createQuickReply: (ws: string, body: { name: string; text: string }) => call<QuickReply>("POST", `workspaces/${ws}/quick-replies`, body),
  updateQuickReply: (ws: string, id: string, body: { name?: string; text?: string }) => call<QuickReply>("PATCH", `workspaces/${ws}/quick-replies/${id}`, body),
  deleteQuickReply: (ws: string, id: string) => call<void>("DELETE", `workspaces/${ws}/quick-replies/${id}`),
  broadcastInfo: (ws: string, label: string) => call<BroadcastInfo>("GET", `workspaces/${ws}/broadcasts${label ? `?label=${encodeURIComponent(label)}` : ""}`),
  sendBroadcast: (ws: string, body: { subject: string; message: string; label?: string }) => call<{ id: string; recipients: number }>("POST", `workspaces/${ws}/broadcasts`, body),
  customer: (ws: string, key: string) => call<CustomerDetail>("GET", `workspaces/${ws}/customers/${encodeURIComponent(key)}`),
  downloadCustomersCsv: async (ws: string, query: string): Promise<void> => {
    const waiting = waitingError();
    if (waiting) throw waiting;
    let res: Response;
    try {
      res = await fetch(`/api/proxy/workspaces/${ws}/customers/export?${query}`, { credentials: "same-origin" });
    } catch {
      throw new ApiError(0, "network_error", runtimeT("err.offline"));
    }
    if (!res.ok) return fail(res);
    const href = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = href;
    a.download = "customers.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(href), 10_000);
  },

  // bookings (owner and team)
  bookings: (ws: string, query: string) => call<Page<BookingRow>>("GET", `workspaces/${ws}/bookings?${query}`),
  updateBooking: (ws: string, id: string, status: "confirmed" | "cancelled" | "done") => call<BookingRow>("PATCH", `workspaces/${ws}/bookings/${id}`, { status }),
};

export const commerceKeys = {
  products: (card: string) => ["products", card] as const,
  bookingSettings: (card: string) => ["booking-settings", card] as const,
  orders: (ws: string, query: string) => ["orders", ws, query] as const,
  discountCodes: (card: string) => ["discount-codes", card] as const,
  storeSettings: (card: string) => ["store-settings", card] as const,
  salesReport: (ws: string, days: number) => ["orders", ws, "report", days] as const,
  bookings: (ws: string, query: string) => ["bookings", ws, query] as const,
  reviews: (ws: string, filter: string, page: number) => ["reviews", ws, filter, page] as const,
  customers: (ws: string, query: string) => ["customers", ws, query] as const,
  customer: (ws: string, key: string) => ["customers", ws, "one", key] as const,
  shopAutomation: (card: string) => ["shop-automation", card] as const,
  quickReplies: (ws: string) => ["quick-replies", ws] as const,
  broadcast: (ws: string, label: string) => ["broadcast", ws, label] as const,
  memberPosts: (card: string) => ["member-posts", card] as const,
  members: (card: string) => ["members", card] as const,
  tables: (card: string) => ["tables", card] as const,
  kitchen: (card: string) => ["kitchen", card] as const,
};

// ---------------------------------------------------------------- the visitor's calls (no sign-in)

async function publicCall<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_PUBLIC_URL}/${path}`, {
      method,
      credentials: "omit",
      ...(body !== undefined ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new ApiError(0, "network_error", runtimeT("err.offline"));
  }
  if (!res.ok) return fail(res);
  return (await res.json().catch(() => ({}))) as T;
}

export interface OrderRequest {
  items: { product_id: string; qty: number; options?: Record<string, string> }[];
  /** Name and phone are optional for an order at a table. */
  name: string;
  phone: string;
  /** Restaurant mode: how it is served, the table code of the QR menu (dine-in) and the pickup time "HH:MM" (pickup; empty for as soon as ready). */
  order_type?: OrderType;
  table?: string;
  pickup_time?: string;
  email?: string;
  note?: string;
  address?: string;
  payment_method: PaymentMethod;
  /** A discount code the buyer typed; the server prices it again. */
  discount_code?: string;
  /** Spend one loyalty reward on this order (not together with a discount code). */
  use_points?: boolean;
  /** The unticked "Send me offers" box. */
  marketing_ok?: boolean;
  consent: boolean;
  opened_at: number;
  source?: EventSource | null;
  website_url: string;
}

export interface OrderPlaced {
  number: string;
  status: OrderStatus;
  total: string;
  currency: string;
  order_type?: OrderType;
  table_name?: string;
  ticket_number?: number | null;
  pickup_time?: string;
}

export interface OrderStatusView {
  number: string;
  status: OrderStatus;
  payment_status: PaymentStatus;
  payment_method: PaymentMethod;
  pay_url: string | null;
  items: OrderLine[];
  subtotal: string;
  delivery_fee?: string;
  discount_code?: string;
  discount_amount?: string;
  total: string;
  currency: string;
  card_name: string;
  created_at: string;
  /** For the printed receipt (older API answers have none). */
  customer_name?: string;
  address?: string;
  note?: string;
  /** The buyer's review of this order, or null (older API answers have none). */
  review?: BuyerReview | null;
  /** Loyalty points of this order: earned once delivered, "pending" until then, "used" when spent, and the buyer's balance. */
  points?: { earned: number | null; pending: number | null; used: number; balance: number } | null;
  /** The download rights of its digital lines, and the titles still waiting for the shop to confirm payment. */
  downloads?: OrderGrant[];
  waiting_digital?: string[];
  /** A restaurant ticket: how it is served, where, its number of the day and the prep time to show. */
  restaurant?: boolean;
  order_type?: OrderType;
  table_name?: string;
  ticket_number?: number | null;
  pickup_time?: string;
  prep_time_minutes?: number;
}

/** What a download link's page shows before the button. */
export interface DownloadInfo { title: string; file_name: string; file_size: number; downloads_left: number; expires_at: string; shop: string }

/** The members area of a card for the holder of an access token. An expired one has no posts. */
export interface MemberArea {
  state: "active" | "expired";
  card_name: string;
  card_code: string;
  name: string;
  ends_at: string;
  days_left: number;
  posts: { id: string; title: string; body: string; pinned: boolean; published_at: string; file: { name: string; size: number; type: string } | null }[];
}

export interface LoyaltyCheck { enabled: boolean; balance: number; can_redeem: boolean; reward_value: string; reward_points: number }

export type BookingInfo = { enabled: false } | { enabled: true; timezone: string; slot_minutes: number; days_ahead: number; location_note: string; meet_link: string | null };

export interface Availability {
  timezone: string;
  slot_minutes: number;
  days: AvailabilityDay[];
}

export interface BookingRequest {
  date: string;
  time: string;
  name: string;
  email: string;
  phone?: string;
  note?: string;
  consent: boolean;
  opened_at: number;
  source?: EventSource | null;
  website_url: string;
}

export interface BookingPlaced {
  id: string;
  start_at: string;
  end_at: string;
  status: BookingStatus;
}

const code = encodeURIComponent;

/** The address of the file of an order line on the status page (the phone number takes the place of the link's token). */
export const orderDownloadUrl = (number: string, grant: string, phone: string) => `${API_PUBLIC_URL}/public/orders/${encodeURIComponent(number)}/downloads/${encodeURIComponent(grant)}?phone=${encodeURIComponent(phone)}`;
/** The address a download link in an e-mail points at. */
export const downloadFileUrl = (token: string) => `${API_PUBLIC_URL}/public/downloads/${encodeURIComponent(token)}`;

export const publicCommerce = {
  downloadInfo: (token: string) => publicCall<DownloadInfo>("GET", `public/downloads/${encodeURIComponent(token)}/info`),
  /** Open the members area. The token goes in the body, never in an address. */
  memberArea: (cardCode: string, token: string) => publicCall<MemberArea>("POST", `public/members/${encodeURIComponent(cardCode)}`, { token }),
  /** Fetch a members-only file and hand it to the browser as a download. */
  memberFile: async (cardCode: string, postId: string, token: string, name: string): Promise<void> => {
    let res: Response;
    try {
      res = await fetch(`${API_PUBLIC_URL}/public/members/${encodeURIComponent(cardCode)}/posts/${encodeURIComponent(postId)}/file`, {
        method: "POST", credentials: "omit", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }),
      });
    } catch {
      throw new ApiError(0, "network_error", runtimeT("err.offline"));
    }
    if (!res.ok) return fail(res);
    saveBlob(await res.blob(), name);
  },
  placeOrder: (cardCode: string, body: OrderRequest) => publicCall<OrderPlaced>("POST", `public/cards/${code(cardCode)}/orders`, body),
  /** The shop's delivery fee, minimum, note and open or closed state, for the checkout. */
  storeInfo: (cardCode: string) => publicCall<{ store: PublicStore }>("GET", `public/cards/${code(cardCode)}/products`).then((r) => r.store),
  /** What a discount code takes off this basket. Nothing is used up by asking. */
  checkDiscount: (cardCode: string, code: string, items: OrderRequest["items"]) => publicCall<DiscountCheck>("POST", `public/cards/${encodeURIComponent(cardCode)}/discount-check`, { code, items }),
  orderStatus: (number: string, phone: string) => publicCall<OrderStatusView>("GET", `public/orders/${code(number)}?phone=${code(phone)}`),
  /** A table of the QR menu: its name and what the venue allows there. 404 for an unknown or switched-off table. */
  table: (cardCode: string, table: string) => publicCall<PublicTable>("GET", `public/cards/${code(cardCode)}/tables/${code(table)}`),
  /** The diner asks for the waiter or the bill (no personal data). */
  tableRequest: (cardCode: string, table: string, kind: TableRequestKind, website_url: string) => publicCall<{ kind: TableRequestKind; status: "open" }>("POST", `public/cards/${code(cardCode)}/tables/${code(table)}/requests`, { kind, website_url }),
  /** The menu: the items with their categories, tags and sold-out state, and the shop's rules. */
  menu: (cardCode: string) => publicCall<{ products: import("./public-api").PublicProduct[]; store: PublicStore }>("GET", `public/cards/${code(cardCode)}/products`),
  /** The points balance of a phone number (the same answer shape for every number). */
  loyaltyCheck: (cardCode: string, phone: string, opened_at: number, website_url: string) => publicCall<LoyaltyCheck>("POST", `public/cards/${code(cardCode)}/loyalty-check`, { phone, opened_at, website_url }),
  /** "E-mail me my basket": keep the basket and get one reminder. */
  saveBasket: (cardCode: string, body: { email: string; items: OrderRequest["items"]; consent: true; opened_at: number; website_url: string }) => publicCall<{ ok: true }>("POST", `public/cards/${code(cardCode)}/basket-reminder`, body),
  /** The lines of a saved basket from a reminder link. */
  savedBasket: (cardCode: string, token: string) => publicCall<{ items: OrderRequest["items"] }>("GET", `public/cards/${code(cardCode)}/basket?token=${code(token)}`),
  /** The items of the card, for rebuilding a saved basket. */
  products: (cardCode: string) => publicCall<{ products: import("./commerce/product-options").ProductDetail[] }>("GET", `public/cards/${code(cardCode)}/products`).then((r) => r.products),
  /** The buyer rates a delivered order (or changes the review within 7 days). */
  rateOrder: (number: string, body: ReviewRequest) => publicCall<{ review: BuyerReview }>("POST", `public/orders/${code(number)}/review`, body),
  bookingInfo: (cardCode: string) => publicCall<BookingInfo>("GET", `public/cards/${code(cardCode)}/booking`),
  availability: (cardCode: string, from: string, days: number) => publicCall<Availability>("GET", `public/cards/${code(cardCode)}/availability?from=${code(from)}&days=${days}`),
  book: (cardCode: string, body: BookingRequest) => publicCall<BookingPlaced>("POST", `public/cards/${code(cardCode)}/bookings`, body),
  cancelBooking: (id: string, email: string) => publicCall<{ id: string; status: BookingStatus }>("POST", `public/bookings/${code(id)}/cancel?email=${code(email)}`),
};
