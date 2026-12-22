// Per-card purchases and extras (personal workspaces): the catalogue for sale, buying a card, managing one card's extras and what a
// card may use. Shapes follow EXTRAS_API_CONTRACT.md. Company and Enterprise cards have every extra included: none of this is for them.
import { proxyCall } from "../api-commerce";

export type ExtraKind = "base" | "section" | "limit_pack" | "feature";

export interface Extra {
  code: string;
  name_en: string;
  name_ar: string;
  description_en: string;
  description_ar: string;
  kind: ExtraKind;
  price_minor: number;
  /** Monthly and yearly price (null = not sold for that interval); price_minor is the yearly one. */
  price_month_minor?: number | null;
  price_year_minor?: number | null;
  currency: string;
  interval: "year" | "one_time";
  limit_value: number | null;
  limit_unit: string;
  applies_to: "personal";
  active: boolean;
  sort_order: number;
}

export interface Catalogue { base: Extra; extras: Extra[] }

export interface QuoteLine {
  code: string;
  name_en: string;
  name_ar: string;
  kind: ExtraKind;
  quantity: number;
  unit_price_minor: number;
  total_minor: number;
  interval: string;
}

export interface Quote {
  lines: QuoteLine[];
  currency: string;
  interval: string;
  total_minor: number;
  recurring_total_minor: number;
}

export interface PurchaseExtra {
  code: string;
  name_en: string;
  name_ar: string;
  kind: ExtraKind;
  quantity: number;
  unit_price_minor: number;
  total_minor: number;
  currency: string;
  limit_value: number | null;
  limit_unit: string;
  complimentary: boolean;
  started_at: string | null;
  ends_at: string | null;
  live: boolean;
  pending: boolean;
}

export interface PurchaseInvoice {
  id: string;
  number: string;
  amount_minor: number;
  currency: string;
  plan_code: string;
  paid_at: string;
  card_purchase_id: string | null;
  card_id: string | null;
  period_start: string | null;
  period_end: string | null;
}

export type PurchaseStatus = "pending" | "active" | "expired" | "cancelled";

export interface Purchase {
  id: string;
  workspace_id: string;
  card_id: string | null;
  card_name: string;
  status: PurchaseStatus;
  live: boolean;
  started_at: string | null;
  /** The renewal date of this card. */
  paid_until: string | null;
  grace_ends_at: string | null;
  renews_at: string | null;
  auto_renew: boolean;
  cancel_at_period_end: boolean;
  payment_failed: boolean;
  currency: string;
  interval: string;
  base: { code: string; name_en: string; name_ar: string; price_minor: number };
  extras: PurchaseExtra[];
  total_minor: number;
  next_renewal_total_minor: number;
  price_will_change: boolean;
  credit_minor: number;
  invoices: PurchaseInvoice[];
}

export interface BuyResult { purchase: Purchase; card_id: string; created_card: boolean; checkout_url: string }
export interface AddExtraResult { purchase: Purchase; added: PurchaseExtra; charged_minor: number; currency: string; invoice: PurchaseInvoice | null }
export interface RemoveExtraResult { purchase: Purchase; removed: string[]; credit_minor: number; currency: string }

export type EntitlementMode = "company" | "purchase" | "legacy" | "trial" | "none";
export const EXTRA_FLAGS = ["video", "products", "booking", "gallery", "event", "team", "page_styles", "analytics", "no_footer"] as const;
export type ExtraFlag = (typeof EXTRA_FLAGS)[number];
export type LimitUnit = "buttons" | "videos" | "products" | "bookings" | "photos" | "events" | "people";
export interface LimitRow { limit: number | null; used: number; remaining: number | null; pack: Extra | null }

export interface Entitlements {
  card_id: string;
  mode: EntitlementMode;
  paid: boolean;
  live: boolean;
  unlimited: boolean;
  extras: Record<ExtraFlag, boolean>;
  limits: Partial<Record<LimitUnit, LimitRow>>;
  paid_until: string | null;
}

export interface BuyBody { card_id?: string; name?: string; purpose?: "individual" | "home_business"; extras: { code: string; quantity?: number }[] }

export const extrasApi = {
  catalogue: () => proxyCall<Catalogue>("GET", "extras"),
  quote: (ws: string, body: { card_id?: string; extras: { code: string; quantity?: number }[] }) => proxyCall<Quote>("POST", `workspaces/${ws}/card-purchases/quote`, body),
  buy: (ws: string, body: BuyBody) => proxyCall<BuyResult>("POST", `workspaces/${ws}/card-purchases`, body),
  purchases: (ws: string) => proxyCall<Purchase[]>("GET", `workspaces/${ws}/card-purchases`),
  purchase: (card: string) => proxyCall<Purchase>("GET", `cards/${card}/purchase`),
  addExtra: (card: string, code: string, quantity?: number) => proxyCall<AddExtraResult>("POST", `cards/${card}/extras`, { code, ...(quantity ? { quantity } : {}) }),
  removeExtra: (card: string, code: string) => proxyCall<RemoveExtraResult>("DELETE", `cards/${card}/extras/${code}`),
  setAutoRenew: (card: string, auto_renew: boolean) => proxyCall<Purchase>("PATCH", `cards/${card}/purchase`, { auto_renew }),
  renew: (card: string) => proxyCall<{ purchase: Purchase; checkout_url: string }>("POST", `cards/${card}/purchase/renew`),
  entitlements: (card: string) => proxyCall<Entitlements>("GET", `cards/${card}/entitlements`),
  workspaceEntitlements: (ws: string) => proxyCall<Record<string, Entitlements>>("GET", `workspaces/${ws}/entitlements`),
};

export const extrasKeys = {
  catalogue: ["extras", "catalogue"] as const,
  purchases: (ws: string) => ["extras", "purchases", ws] as const,
  purchase: (card: string) => ["extras", "purchase", card] as const,
  entitlements: (card: string) => ["extras", "entitlements", card] as const,
  quote: (ws: string, body: string) => ["extras", "quote", ws, body] as const,
};
