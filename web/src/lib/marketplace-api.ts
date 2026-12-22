// The server-side call of the public marketplace (no sign-in). Returns null while staff keep the marketplace switched off (404).
import { API_SERVER_URL } from "./config";
import { marketQuery, type MarketPage, type MarketParams } from "./marketplace";
import { publicCardCacheInit } from "./public-api";

export async function fetchMarketplace(params: MarketParams): Promise<MarketPage | null> {
  const res = await fetch(`${API_SERVER_URL}/public/marketplace${marketQuery(params)}`, publicCardCacheInit());
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Marketplace request failed with ${res.status}`);
  return (await res.json()) as MarketPage;
}
