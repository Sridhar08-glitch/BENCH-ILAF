// Pure logic for the public marketplace of shops (/marketplace): categories, addresses, filters, titles and structured data.
// The API (backend/marketplace/public.py) only lists shops whose owners opted in and that meet the rules; nothing here adds to what it returns.
import { APP_NAME, WEB_URL } from "./config";
import type { TFunction } from "./i18n";
import { cityFromSlug as cityFromSlugOf, jsonLdText as jsonLdTextOf, slugify as slugifyOf } from "./people-directory";

export const MARKET_CATEGORIES = [
  "food", "restaurants_cafes", "sweets_bakery", "fashion", "beauty_care", "home_decor", "crafts_handmade", "gifts_flowers", "electronics",
  "kids", "health_wellness", "services", "digital_products", "other",
] as const;
export type MarketCategory = (typeof MARKET_CATEGORIES)[number];

export interface ShopItem {
  slug: string;
  name: string;
  tagline: string;
  category: string;
  city: string;
  country: string;
  cover_url: string | null;
  photo_url: string | null;
  rating: { average: number; count: number };
  product_count: number;
  sample_products: { title: string; price: string; currency: string; image_url: string | null }[];
  open_now: boolean;
  order_options: { delivery: boolean; pickup: boolean; dine_in?: boolean };
  featured: boolean;
  public_url: string;
  report_url: string;
}
export interface MarketFacets {
  categories: { category: string; count: number }[];
  cities: { city: string; count: number }[];
  /** Every (category, city) pair with shops; only sent when asked for (`combos`), for the sitemap. */
  combos?: { category: string; city: string; count: number }[];
}
export interface MarketPage {
  results: ShopItem[];
  featured: ShopItem[];
  total: number;
  page: number;
  page_size: number;
  has_more: boolean;
  facets: MarketFacets;
}
export type MarketSort = "popular" | "new" | "rating";
export interface MarketParams {
  q?: string;
  category?: string;
  city?: string;
  country?: string;
  open?: boolean;
  delivery?: boolean;
  pickup?: boolean;
  /** 0 (any), 3, 4 or 4.5 */
  min_rating?: number;
  sort?: MarketSort;
  page?: number;
  combos?: boolean;
}

export const MIN_RATINGS = [0, 3, 4, 4.5] as const;
export const SORTS: readonly MarketSort[] = ["popular", "new", "rating"];
export const MAX_SITEMAP_URLS = 1000;
export const slugify = slugifyOf;
export const cityFromSlug = cityFromSlugOf;
export const jsonLdText = jsonLdTextOf;

export const isMarketCategory = (slug: string): slug is MarketCategory => (MARKET_CATEGORIES as readonly string[]).includes(slug);

const CATEGORY_KEYS = {
  food: "network.market.cat.food",
  restaurants_cafes: "network.market.cat.restaurants_cafes",
  sweets_bakery: "network.market.cat.sweets_bakery",
  fashion: "network.market.cat.fashion",
  beauty_care: "network.market.cat.beauty_care",
  home_decor: "network.market.cat.home_decor",
  crafts_handmade: "network.market.cat.crafts_handmade",
  gifts_flowers: "network.market.cat.gifts_flowers",
  electronics: "network.market.cat.electronics",
  kids: "network.market.cat.kids",
  health_wellness: "network.market.cat.health_wellness",
  services: "network.market.cat.services",
  digital_products: "network.market.cat.digital_products",
  other: "network.market.cat.other",
} as const satisfies Record<MarketCategory, string>;

/** The category's name in the reader's language (a word we do not know is shown as it is). */
export function categoryName(t: TFunction, slug: string): string {
  return isMarketCategory(slug) ? (t as unknown as (k: string) => string)(CATEGORY_KEYS[slug]) : slug;
}

type Raw = string | string[] | undefined;
const first = (v: Raw) => (Array.isArray(v) ? v[0] : v) ?? "";

export interface Filters {
  q: string;
  category: string;
  city: string;
  open: boolean;
  min_rating: number;
  sort: MarketSort;
  page: number;
}

/** The filters of the address bar, cleaned: unknown values fall back to "no filter". Used by the page and by the tests. */
export function parseFilters(sp: Record<string, Raw>): Filters {
  const page = Number(first(sp.page));
  const rating = Number(first(sp.min_rating));
  const sort = first(sp.sort);
  const category = first(sp.category);
  return {
    q: first(sp.q).trim().slice(0, 80),
    category: isMarketCategory(category) ? category : "",
    city: first(sp.city).trim().slice(0, 60),
    open: first(sp.open) === "1",
    min_rating: (MIN_RATINGS as readonly number[]).includes(rating) ? rating : 0,
    sort: (SORTS as readonly string[]).includes(sort) ? (sort as MarketSort) : "popular",
    page: Number.isInteger(page) && page >= 1 && page <= 10_000 ? page : 1,
  };
}

/** /marketplace, /marketplace/food or /marketplace/food/doha. */
export function marketPagePath(category?: string, city?: string): string {
  let path = "/marketplace";
  if (category) path += `/${category}`;
  if (category && city) path += `/${encodeURIComponent(slugify(city))}`;
  return path;
}

/** The query string of the page and of the API (empty values, "popular" and page 1 are left out). */
export function marketQuery(p: MarketParams): string {
  const sp = new URLSearchParams();
  if (p.q?.trim()) sp.set("q", p.q.trim());
  if (p.category) sp.set("category", p.category);
  if (p.city?.trim()) sp.set("city", p.city.trim());
  if (p.country) sp.set("country", p.country);
  if (p.open) sp.set("open", "1");
  if (p.delivery) sp.set("delivery", "1");
  if (p.pickup) sp.set("pickup", "1");
  if (p.min_rating && p.min_rating > 0) sp.set("min_rating", String(p.min_rating));
  if (p.sort && p.sort !== "popular") sp.set("sort", p.sort);
  if (p.page && p.page > 1) sp.set("page", String(p.page));
  if (p.combos) sp.set("combos", "1");
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export const canonicalUrl = (path: string) => `${WEB_URL}${path}`;

export interface MarketMeta {
  title: string;
  description: string;
  h1: string;
}

/** Title, description and heading of the three kinds of page. `category` and `city` are already in the reader's words. */
export function marketMeta(t: TFunction, total: number, category?: string, city?: string): MarketMeta {
  const app = APP_NAME;
  if (category && city) {
    return {
      title: t("network.market.metaTitleCity", { category, city, app }),
      description: t("network.market.metaDescCity", { n: total, category, city, app }),
      h1: t("network.market.h1City", { category, city }),
    };
  }
  if (category) {
    return { title: t("network.market.metaTitleCat", { category, app }), description: t("network.market.metaDescCat", { n: total, category, app }), h1: t("network.market.h1Cat", { category }) };
  }
  return { title: t("network.market.metaTitle", { app }), description: t("network.market.metaDesc", { n: total, app }), h1: t("network.market.title") };
}

/** Search engines see only the plain first pages that have shops on them: no search words or filters, no later page. */
export function shouldIndex(total: number, hasFilters: boolean, page: number): boolean {
  return total > 0 && !hasFilters && page === 1;
}

/** The schema.org type that fits a category best (a plain Store when nothing fits better). */
export function schemaType(category: string): string {
  switch (category) {
    case "food": return "FoodEstablishment";
    case "restaurants_cafes": return "Restaurant";
    case "sweets_bakery": return "Bakery";
    case "fashion": return "ClothingStore";
    case "beauty_care":
    case "health_wellness": return "HealthAndBeautyBusiness";
    case "home_decor": return "HomeGoodsStore";
    case "gifts_flowers": return "Florist";
    case "electronics": return "ElectronicsStore";
    case "services": return "LocalBusiness";
    default: return "Store";
  }
}

/** schema.org ItemList of the shops on a page (name, tagline, picture, place, rating and the card address). */
export function shopListJsonLd(name: string, items: ShopItem[], url: string) {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name,
    url,
    numberOfItems: items.length,
    itemListElement: items.map((s, i) => ({
      "@type": "ListItem",
      position: i + 1,
      url: `${WEB_URL}${s.public_url}`,
      item: {
        "@type": schemaType(s.category),
        name: s.name,
        url: `${WEB_URL}${s.public_url}`,
        ...(s.tagline ? { description: s.tagline } : {}),
        ...(s.cover_url ? { image: s.cover_url } : {}),
        ...(s.city || s.country ? { address: { "@type": "PostalAddress", ...(s.city ? { addressLocality: s.city } : {}), ...(s.country ? { addressCountry: s.country } : {}) } } : {}),
        ...(s.rating.count > 0 ? { aggregateRating: { "@type": "AggregateRating", ratingValue: s.rating.average, reviewCount: s.rating.count } } : {}),
      },
    })),
  };
}
