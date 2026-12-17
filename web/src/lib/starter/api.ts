// Starter kits: sample content (photos, text, links, products, gallery) that belongs to a page style and that the owner can put on a card
// with one action and then edit as usual. Shapes follow web/.lab/STARTER-API.md.
import { proxyCall } from "../api-commerce";
import { API_PUBLIC_URL } from "../config";
import type { Card } from "../types";

/** The six parts of a kit the owner can take or leave. */
export const STARTER_PARTS = ["cover", "photo", "text", "links", "products", "gallery"] as const;
export type StarterPart = (typeof STARTER_PARTS)[number];

/** One line of the list endpoint: what a style's kit holds. */
export interface StarterKitSummary {
  top: number;
  name: string;
  title: string;
  has: { cover: boolean; photo: boolean; links: number; products: number; gallery: number };
}

export interface StarterLink { kind: string; value: string; label?: string }

export interface StarterProduct { title: string; description: string; price: number | string; currency: string; badge?: string; image_url: string | null }

/** The preview of one kit. */
export interface StarterKit {
  top: number;
  name: string;
  title: string;
  company: string;
  address: string;
  bio: string;
  cover_url: string | null;
  photo_url: string | null;
  links: StarterLink[];
  products: StarterProduct[];
  gallery_urls: string[];
}

/** Why a part was left out: the card has no products or gallery extra, the buttons limit is reached, or the company locks the field. */
export type StarterSkipReason = "extra_required" | "limit" | "locked" | (string & {});

export interface StarterApplied {
  cover?: boolean;
  photo?: boolean;
  text?: boolean;
  links?: number;
  products?: number;
  gallery?: number;
}

export interface StarterResult {
  applied: StarterApplied;
  skipped: Partial<Record<StarterPart, StarterSkipReason>>;
  card: Card;
}

/** One line of the home-business list: a kit with its name word and its cover picture. */
export interface StarterBusinessSummary extends StarterKitSummary { key: string; cover_url: string | null }

export const starterKeys = {
  business: ["starter", "business"] as const,
  list: ["starter"] as const,
  kit: (top: number) => ["starter", top] as const,
};

/** A sample photo address as the browser can load it: the API answers absolute addresses or paths below its own root. */
export function starterAssetUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (/^(https?:)?\/\//i.test(url) || url.startsWith("data:") || url.startsWith("blob:")) return url;
  try {
    const origin = new URL(API_PUBLIC_URL).origin;
    if (url.startsWith("/api/")) return `${origin}${url}`;
    return `${API_PUBLIC_URL}/${url.replace(/^\/+/, "")}`;
  } catch {
    return url;
  }
}

export const starterApi = {
  list: async (): Promise<StarterKitSummary[]> => (await proxyCall<{ kits: StarterKitSummary[] }>("GET", "starter")).kits,
  businessList: async (): Promise<StarterBusinessSummary[]> => (await proxyCall<{ kits: StarterBusinessSummary[] }>("GET", "starter/business")).kits,
  applyBusiness: (card: string, business: string, parts: readonly StarterPart[] = STARTER_PARTS) => proxyCall<StarterResult>("POST", `cards/${card}/starter`, { business, parts: [...parts] }),
  kit: (top: number) => proxyCall<StarterKit>("GET", `starter/${top}`),
  apply: (card: string, top: number, parts: readonly StarterPart[]) => proxyCall<StarterResult>("POST", `cards/${card}/starter`, { top, parts: [...parts] }),
};
