import type { MetadataRoute } from "next";
import { WEB_URL } from "@/lib/config";
import { INDUSTRIES } from "@/lib/network/types";
import { MAX_SITEMAP_URLS, directoryPagePath } from "@/lib/people-directory";
import { fetchPeopleDirectory } from "@/lib/public-api";
import { fetchMarketplace } from "@/lib/marketplace-api";
import { isMarketCategory, marketPagePath } from "@/lib/marketplace";

export const dynamic = "force-dynamic";

/** The marketing pages, and the business directory pages that have people on them (none while the directory is switched off). */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const urls: string[] = [`${WEB_URL}/`, `${WEB_URL}/pricing`];
  try {
    const all = await fetchPeopleDirectory({ combos: true });
    if (all && all.total > 0) {
      urls.push(`${WEB_URL}${directoryPagePath()}`);
      const known = (name: string) => (INDUSTRIES as readonly string[]).includes(name);
      for (const i of all.facets.industries) if (known(i.industry)) urls.push(`${WEB_URL}${directoryPagePath(i.industry)}`);
      for (const c of all.facets.combos ?? []) if (known(c.industry)) urls.push(`${WEB_URL}${directoryPagePath(c.industry, c.city)}`);
    }
  } catch {
    // the API is down: the marketing pages are still listed
  }
  try {
    // The marketplace pages that have shops on them: the home, the categories and the (category, city) pairs, from one call.
    const shops = await fetchMarketplace({ combos: true });
    if (shops && shops.total > 0) {
      urls.push(`${WEB_URL}${marketPagePath()}`);
      for (const c of shops.facets.categories) if (isMarketCategory(c.category)) urls.push(`${WEB_URL}${marketPagePath(c.category)}`);
      for (const c of shops.facets.combos ?? []) if (isMarketCategory(c.category)) urls.push(`${WEB_URL}${marketPagePath(c.category, c.city)}`);
    }
  } catch {
    // the API is down: the other pages are still listed
  }
  return [...new Set(urls)].slice(0, MAX_SITEMAP_URLS).map((url) => ({ url }));
}
