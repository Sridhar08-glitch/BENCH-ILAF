// Pure logic for the public business directory (/directory): addresses, titles and structured data. The API (network/public_directory.py)
// only lists cards whose owners opted in to Discover; nothing here adds anything to what it returns.
import { APP_NAME, WEB_URL } from "./config";
import type { TFunction } from "./i18n";
import { INDUSTRIES } from "./network/types";

export interface DirItem {
  name: string;
  title: string;
  company: string;
  city: string;
  country: string;
  industry: string;
  photo_url: string | null;
  slug: string;
  public_url: string;
}
export interface DirFacets {
  industries: { industry: string; count: number }[];
  cities: { city: string; count: number }[];
  /** Every (industry, city) pair with people; only sent when asked for (`combos`), for the sitemap. */
  combos?: { industry: string; city: string; count: number }[];
}
export interface DirPage {
  results: DirItem[];
  total: number;
  page: number;
  page_size: number;
  has_more: boolean;
  facets: DirFacets;
}
export interface DirParams {
  q?: string;
  industry?: string;
  city?: string;
  country?: string;
  page?: number;
  /** Ask for `facets.combos` too (all industry and city pairs in one call). */
  combos?: boolean;
}

export const MAX_SITEMAP_URLS = 1000;

/** An address piece for a city: lower case letters and digits of any language, joined with dashes. */
export function slugify(text: string): string {
  return text.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");
}

export function isIndustry(slug: string): boolean {
  return (INDUSTRIES as readonly string[]).includes(slug);
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** The city a landing page address stands for, taken from the cities that really have cards (never from the address itself). */
export function cityFromSlug(slug: string, cities: { city: string }[]): string | null {
  const wanted = slugify(safeDecode(slug));
  if (!wanted) return null;
  return cities.find((c) => slugify(c.city) === wanted)?.city ?? null;
}

/** /directory, /directory/technology or /directory/technology/doha. */
export function directoryPagePath(industry?: string, city?: string): string {
  let path = "/directory";
  if (industry) path += `/${industry}`;
  if (industry && city) path += `/${encodeURIComponent(slugify(city))}`;
  return path;
}

/** The query string of the directory page and of the API (empty values and page 1 are left out). */
export function dirQuery(p: DirParams): string {
  const sp = new URLSearchParams();
  if (p.q?.trim()) sp.set("q", p.q.trim());
  if (p.industry) sp.set("industry", p.industry);
  if (p.city?.trim()) sp.set("city", p.city.trim());
  if (p.country) sp.set("country", p.country);
  if (p.page && p.page > 1) sp.set("page", String(p.page));
  if (p.combos) sp.set("combos", "1");
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export const canonicalUrl = (path: string) => `${WEB_URL}${path}`;

export interface DirMeta {
  title: string;
  description: string;
  h1: string;
}

/** Title, description and heading of the three kinds of page. `industryName` and `city` are already in the reader's words. */
export function dirMeta(t: TFunction, total: number, industryName?: string, city?: string): DirMeta {
  const app = APP_NAME;
  if (industryName && city) {
    return {
      title: t("network.dir.metaTitleCity", { industry: industryName, city, app }),
      description: t("network.dir.metaDescCity", { n: total, industry: industryName, city, app }),
      h1: t("network.dir.h1City", { industry: industryName, city }),
    };
  }
  if (industryName) {
    return {
      title: t("network.dir.metaTitleIndustry", { industry: industryName, app }),
      description: t("network.dir.metaDescIndustry", { n: total, industry: industryName, app }),
      h1: t("network.dir.h1Industry", { industry: industryName }),
    };
  }
  return { title: t("network.dir.metaTitle", { app }), description: t("network.dir.metaDesc", { n: total, app }), h1: t("network.dir.title") };
}

/** Search engines see only the plain first pages that have people on them: no search words, no later page. */
export function shouldIndex(total: number, hasQuery: boolean, page: number): boolean {
  return total > 0 && !hasQuery && page === 1;
}

/** schema.org ItemList of the people on a page (name, job title, company and the card address only). */
export function itemListJsonLd(name: string, items: DirItem[], url: string) {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name,
    url,
    numberOfItems: items.length,
    itemListElement: items.map((p, i) => ({
      "@type": "ListItem",
      position: i + 1,
      url: p.public_url,
      item: {
        "@type": "Person",
        name: p.name,
        ...(p.title ? { jobTitle: p.title } : {}),
        ...(p.company ? { worksFor: { "@type": "Organization", name: p.company } } : {}),
        url: p.public_url,
      },
    })),
  };
}

/** JSON for a script tag: "<" is escaped so a name can never close the tag. */
export const jsonLdText = (data: unknown) => JSON.stringify(data).replace(/</g, "\\u003c");

/** The industry's name in the reader's language (a word we do not know is shown as it is). */
export function industryName(t: TFunction, slug: string): string {
  const key = `network.ind.${slug}`;
  const name = (t as unknown as (k: string) => string)(key);
  return name === key ? slug : name;
}
