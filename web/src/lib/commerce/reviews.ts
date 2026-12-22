// Customer reviews: the shapes the API answers with, pure helpers shared by the buyer's form, the public section and the owner's
// page, and the server-side fetch of a card's latest reviews. The server checks the same rules (backend/reviews).
import { cache } from "react";
import { API_SERVER_URL } from "@/lib/config";
import { publicCardCacheInit } from "@/lib/public-api";

export const MAX_TEXT = 600;
export const MAX_TITLE = 60;
export const MAX_REPLY = 400;
export const STARS = [1, 2, 3, 4, 5] as const;

export interface RatingSummary {
  average: number;
  count: number;
}

export interface PublicReview {
  id: string;
  /** The buyer's first name. */
  name: string;
  rating: number;
  title: string;
  text: string;
  owner_reply: string;
  replied_at: string | null;
  created_at: string;
  verified_purchase: true;
}

export interface PublicReviews {
  rating: RatingSummary;
  reviews: PublicReview[];
}

/** The buyer's own review as the status page gets it. */
export interface BuyerReview {
  rating: number;
  title: string;
  text: string;
  product_ratings: Record<string, number>;
  owner_reply: string;
  can_edit: boolean;
  created_at: string;
}

export interface OwnerReview {
  id: string;
  order_id: string;
  order_number: string;
  card_id: string | null;
  card_name: string;
  name: string;
  rating: number;
  title: string;
  text: string;
  product_ratings: { product_id: string; title: string; rating: number }[];
  status: "visible" | "hidden";
  owner_reply: string;
  replied_at: string | null;
  verified_purchase: true;
  created_at: string;
}

export interface ReviewSummary extends RatingSummary {
  distribution: Record<"1" | "2" | "3" | "4" | "5", number>;
  needs_reply: number;
  hidden: number;
}

export type ReviewFilter = "all" | "visible" | "hidden" | "needs_reply";
export const REVIEW_FILTERS: readonly ReviewFilter[] = ["all", "visible", "hidden", "needs_reply"];

/** The stars to fill for an average: the nearest whole star, never outside 0 to 5. */
export function filledStars(average: number): number {
  if (!Number.isFinite(average)) return 0;
  return Math.max(0, Math.min(5, Math.round(average)));
}

/** "4.6" (one decimal) for an average, "" when nobody rated. */
export function averageText(r: RatingSummary | null | undefined): string {
  if (!r || !r.count || !Number.isFinite(r.average)) return "";
  return (Math.round(r.average * 10) / 10).toFixed(1);
}

/** Share of one star level in the distribution, in percent (0 when there are no reviews). */
export function barPercent(distribution: ReviewSummary["distribution"], star: number): number {
  const total = Object.values(distribution).reduce((a, b) => a + b, 0);
  return total > 0 ? Math.round(((distribution[String(star) as keyof ReviewSummary["distribution"]] ?? 0) / total) * 100) : 0;
}

export interface ReviewDraft {
  rating: number;
  title: string;
  text: string;
  products: Record<string, number>;
}

/** The request body for a draft: product stars that are 0 (not chosen) are left out. */
export function reviewBody(draft: ReviewDraft, phone: string, openedAt: number, honeypot: string) {
  const product_ratings: Record<string, number> = {};
  for (const [id, stars] of Object.entries(draft.products)) if (stars >= 1 && stars <= 5) product_ratings[id] = stars;
  return {
    phone, rating: draft.rating, title: draft.title.trim(), text: draft.text.trim(), product_ratings, opened_at: openedAt, website_url: honeypot,
  };
}

export type ReviewRequest = ReturnType<typeof reviewBody>;

/** The draft to start from: an earlier review of the buyer, or an empty one. */
export function draftOf(review: BuyerReview | null): ReviewDraft {
  return review
    ? { rating: review.rating, title: review.title, text: review.text, products: { ...review.product_ratings } }
    : { rating: 0, title: "", text: "", products: {} };
}

/** A problem with a draft before sending it (the server checks again), as a message key, or null. */
export function draftProblem(draft: ReviewDraft): "rvNeedRating" | "rvTooLong" | null {
  if (draft.rating < 1 || draft.rating > 5) return "rvNeedRating";
  if (draft.text.length > MAX_TEXT || draft.title.length > MAX_TITLE) return "rvTooLong";
  return null;
}

/** The distinct products of an order (the same product on two lines is rated once), in order. */
export function ratableProducts(items: readonly { product_id: string; title: string }[]): { product_id: string; title: string }[] {
  const seen = new Set<string>();
  const out: { product_id: string; title: string }[] = [];
  for (const i of items) {
    if (!i.product_id || seen.has(i.product_id)) continue;
    seen.add(i.product_id);
    out.push({ product_id: i.product_id, title: i.title });
  }
  return out;
}

/** The card's latest visible reviews for the public page (server side, once per render). A failure or an unknown card is null. */
export const fetchPublicReviews = cache(async (key: string): Promise<PublicReviews | null> => {
  try {
    const res = await fetch(`${API_SERVER_URL}/public/cards/${encodeURIComponent(key)}/reviews`, publicCardCacheInit());
    if (!res.ok) return null;
    const json = (await res.json()) as PublicReviews;
    return Array.isArray(json.reviews) && json.rating ? json : null;
  } catch {
    return null;
  }
});
