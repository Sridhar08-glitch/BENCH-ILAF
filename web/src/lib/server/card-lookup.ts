import { cookies } from "next/headers";
import { API_SERVER_URL } from "@/lib/config";
import { ACCESS_COOKIE } from "@/lib/server/session";
import type { CardLookup } from "@/lib/card-lookup";

/**
 * Ask the API whether the signed-in visitor may edit the card that the public page could not find.
 * Only done when a sign-in cookie exists, never cached, and any failure is "no": the visitor then sees the plain screen.
 */
export async function lookupOwnCard(code: string): Promise<CardLookup | null> {
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!token) return null;
  try {
    const res = await fetch(`${API_SERVER_URL}/cards/lookup?key=${encodeURIComponent(code)}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!res.ok) return null;
    return (await res.json()) as CardLookup;
  } catch {
    return null;
  }
}
