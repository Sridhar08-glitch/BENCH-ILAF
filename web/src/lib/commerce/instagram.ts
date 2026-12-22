// Instagram posts on a card: pure helpers shared by the owner's editor and the public section. No Instagram credentials are
// involved; a post is shown with Instagram's own public embed address. The server checks the same rules (orders/store.py).
import { cache } from "react";
import { API_SERVER_URL } from "@/lib/config";
import { publicCardCacheInit } from "@/lib/public-api";

export const MAX_INSTAGRAM_POSTS = 6;

const PATH = /^\/(?:[A-Za-z0-9._]{1,30}\/)?(p|reel|tv)\/([A-Za-z0-9_-]{5,30})\/?$/;

/** https://www.instagram.com/p/<code>/ (reels stay /reel/) for an accepted post address, else null. */
export function normalisePost(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || (u.hostname !== "instagram.com" && u.hostname !== "www.instagram.com")) return null;
  if (u.port || u.username || u.password) return null;
  const m = PATH.exec(u.pathname);
  if (!m) return null;
  return `https://www.instagram.com/${m[1] === "reel" ? "reel" : "p"}/${m[2]}/`;
}

export type AddResult = { ok: true; posts: string[] } | { ok: false; reason: "invalid" | "duplicate" | "full" };

/** Adds a pasted link to the end of the list, or says why not. */
export function addPost(posts: readonly string[], raw: string): AddResult {
  const url = normalisePost(raw);
  if (!url) return { ok: false, reason: "invalid" };
  if (posts.includes(url)) return { ok: false, reason: "duplicate" };
  if (posts.length >= MAX_INSTAGRAM_POSTS) return { ok: false, reason: "full" };
  return { ok: true, posts: [...posts, url] };
}

export function removePost(posts: readonly string[], index: number): string[] {
  return posts.filter((_, i) => i !== index);
}

/** Moves one post by `by` places (-1 up, 1 down); out of range leaves the list as it is. */
export function movePost(posts: readonly string[], index: number, by: number): string[] {
  const to = index + by;
  if (index < 0 || index >= posts.length || to < 0 || to >= posts.length) return [...posts];
  const next = [...posts];
  const [item] = next.splice(index, 1);
  next.splice(to, 0, item);
  return next;
}

/** The address of Instagram's embed page for a post address, or null when it is not one. */
export function embedUrl(post: string): string | null {
  const url = normalisePost(post);
  return url ? `${url}embed/` : null;
}

/** The posts to draw: only valid, distinct ones, at most six (the page never trusts the list blindly). */
export function postsToShow(posts: readonly string[] | undefined): string[] {
  const out: string[] = [];
  for (const p of posts ?? []) {
    const url = normalisePost(p);
    if (url && !out.includes(url)) out.push(url);
  }
  return out.slice(0, MAX_INSTAGRAM_POSTS);
}

/** The shop block of a card's public products answer, fetched once per page render (React cache: every block that needs it shares the one
 *  request). A failure, or a card that is not live, is null: the blocks that need it stay away. */
export const fetchPublicStore = cache(async (key: string): Promise<{ instagram_posts?: string[] } | null> => {
  try {
    const res = await fetch(`${API_SERVER_URL}/public/cards/${encodeURIComponent(key)}/products`, publicCardCacheInit());
    if (!res.ok) return null;
    const json = (await res.json()) as { store?: { instagram_posts?: string[] } };
    return json.store ?? null;
  } catch {
    return null;
  }
});

/** The card's Instagram posts for the public page (server side, same cache rules as the card). No store is no posts. */
export async function fetchInstagramPosts(key: string): Promise<string[]> {
  return postsToShow((await fetchPublicStore(key))?.instagram_posts);
}
