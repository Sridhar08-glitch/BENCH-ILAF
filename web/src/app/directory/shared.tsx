import { SiteHeader } from "@/components/landing/SiteHeader";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { APP_NAME } from "@/lib/config";
import { getI18n } from "@/lib/i18n/server";
import { fetchPeopleDirectory } from "@/lib/public-api";
import {
  canonicalUrl, cityFromSlug, dirMeta, dirQuery, directoryPagePath, industryName, isIndustry, itemListJsonLd, jsonLdText, shouldIndex,
  type DirPage,
} from "@/lib/people-directory";
import styles from "./Directory.module.css";

// The public business directory: server rendered, works without scripts (search is a plain form), no sign-in. It shows what the API
// returns (name, job title, company, city, photo, card link) and nothing else.
export type Search = { q?: string | string[]; industry?: string | string[]; city?: string | string[]; country?: string | string[]; page?: string | string[] };
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const pageNumber = (v: string | string[] | undefined) => {
  const n = Number(first(v));
  return Number.isInteger(n) && n >= 1 && n <= 10_000 ? n : 1;
};

export interface Loaded {
  data: DirPage;
  industry: string;
  city: string;
  q: string;
  page: number;
  /** Filters picked in the query string (not the address). */
  extra: boolean;
}

/** Reads the address and the query string and asks the API. A switched-off directory, an unknown industry or an unknown city is a 404. */
export async function load(sp: Search, industrySlug?: string, citySlug?: string): Promise<Loaded> {
  const q = first(sp.q).trim().slice(0, 80);
  const page = pageNumber(sp.page);
  if (industrySlug !== undefined && !isIndustry(industrySlug)) notFound();
  const industry = industrySlug ?? (isIndustry(first(sp.industry)) ? first(sp.industry) : "");
  let city = industrySlug !== undefined ? "" : first(sp.city).trim().slice(0, 60);
  if (citySlug !== undefined) {
    const facets = await fetchPeopleDirectory({ industry });
    if (!facets) notFound();
    const found = cityFromSlug(citySlug, facets.facets.cities);
    if (!found) notFound();
    city = found;
  }
  const data = await fetchPeopleDirectory({ q, industry, city, page });
  if (!data) notFound();
  return { data, industry, city, q, page, extra: industrySlug === undefined && !!(industry || city) };
}

export async function metadataFor(sp: Search, industrySlug?: string, citySlug?: string): Promise<Metadata> {
  const { t } = await getI18n();
  let loaded: Loaded;
  try {
    loaded = await load(sp, industrySlug, citySlug);
  } catch {
    // notFound() (or an API failure): the page itself answers; the title only has to be harmless.
    return { title: t("network.dir.title"), robots: { index: false } };
  }
  const { data, industry, city, q, page, extra } = loaded;
  const onLanding = industrySlug !== undefined;
  const meta = dirMeta(t, data.total, onLanding && industry ? industryName(t, industry) : undefined, onLanding && city ? city : undefined);
  const path = onLanding ? directoryPagePath(industry, city) : directoryPagePath();
  const index = shouldIndex(data.total, !!q || extra, page);
  return {
    title: { absolute: meta.title },
    description: meta.description,
    alternates: { canonical: canonicalUrl(path) },
    robots: index ? { index: true, follow: true } : { index: false, follow: true },
    openGraph: { title: meta.title, description: meta.description, url: canonicalUrl(path), siteName: APP_NAME, type: "website" },
    twitter: { card: "summary", title: meta.title, description: meta.description },
  };
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";

export async function DirectoryView({ loaded, industrySlug, citySlug }: { loaded: Loaded; industrySlug?: string; citySlug?: string }) {
  const { t, number } = await getI18n();
  const { data, industry, city, q, page, extra } = loaded;
  const onLanding = industrySlug !== undefined;
  const meta = dirMeta(t, data.total, onLanding && industry ? industryName(t, industry) : undefined, onLanding && city ? city : undefined);
  const base = onLanding ? directoryPagePath(industry, citySlug ? city : undefined) : directoryPagePath();
  const filtered = !!q || extra;
  const carry = onLanding ? {} : { industry, city };
  const href = (p: number) => `${base}${dirQuery({ q, ...carry, page: p })}`;
  const crumbIndustry = industry ? industryName(t, industry) : "";
  const jsonLd = data.results.length > 0 ? itemListJsonLd(meta.h1, data.results, canonicalUrl(base)) : null;

  return (
    <div className={styles.page}>
      <SiteHeader />
      <main className={styles.wrap}>
        <nav className={styles.crumbs} aria-label={t("network.dir.title")}>
          <Link href="/">{APP_NAME}</Link>
          <span aria-hidden="true">/</span>
          {onLanding ? <Link href="/directory">{t("network.dir.title")}</Link> : <span aria-current="page">{t("network.dir.title")}</span>}
          {onLanding && <><span aria-hidden="true">/</span>{citySlug ? <Link href={directoryPagePath(industry)}>{crumbIndustry}</Link> : <span aria-current="page">{crumbIndustry}</span>}</>}
          {citySlug && <><span aria-hidden="true">/</span><span aria-current="page">{city}</span></>}
        </nav>

        <header className={styles.titleBlock}>
          <h1 className={styles.title} dir="auto">{meta.h1}</h1>
          <p className={styles.sub}>{t("network.dir.sub", { app: APP_NAME })}</p>
        </header>

        <form className={styles.search} method="get" action={base} role="search">
          <label className={styles.grow}>
            <span className={styles.vh}>{t("network.dir.searchPh")}</span>
            <input type="search" name="q" dir="auto" defaultValue={q} placeholder={t("network.dir.searchPh")} autoComplete="off" maxLength={80} />
          </label>
          {!onLanding && (
            <>
              <label>
                <span className={styles.vh}>{t("network.dir.industry")}</span>
                <select name="industry" defaultValue={industry}>
                  <option value="">{t("network.dir.allIndustries")}</option>
                  {data.facets.industries.map((i) => <option key={i.industry} value={i.industry}>{industryName(t, i.industry)} ({number(i.count)})</option>)}
                </select>
              </label>
              <label>
                <span className={styles.vh}>{t("network.dir.city")}</span>
                <input type="text" name="city" dir="auto" defaultValue={city} placeholder={t("network.dir.cityPh")} maxLength={60} />
              </label>
            </>
          )}
          <button className={styles.go} type="submit">{t("network.dir.searchBtn")}</button>
        </form>

        {!industry && data.facets.industries.length > 0 && (
          <nav className={styles.chips} aria-label={t("network.dir.browseIndustry")}>
            {data.facets.industries.map((i) => (
              <Link key={i.industry} className={styles.chip} href={directoryPagePath(i.industry)}>
                {industryName(t, i.industry)} <small>{number(i.count)}</small>
              </Link>
            ))}
          </nav>
        )}
        {industry && onLanding && !citySlug && data.facets.cities.length > 0 && (
          <nav className={styles.chips} aria-label={t("network.dir.browseCity")}>
            {data.facets.cities.map((c) => (
              <Link key={c.city} className={styles.chip} href={directoryPagePath(industry, c.city)}>
                <bdi>{c.city}</bdi> <small>{number(c.count)}</small>
              </Link>
            ))}
          </nav>
        )}

        <p className={styles.count} role="status">{filtered ? t("network.dir.resultsFiltered", { n: data.total }) : t("network.dir.results", { n: data.total })}</p>

        {data.results.length === 0 ? (
          <div className={styles.empty}>
            <b>{t("network.dir.none")}</b>
            <span>{t("network.dir.noneText")}</span>
            {(filtered || onLanding) && <Link className={styles.pg} href="/directory">{t("network.dir.clear")}</Link>}
          </div>
        ) : (
          <ul className={styles.grid}>
            {data.results.map((p) => (
              <li key={p.public_url}>
                <Link className={styles.person} href={p.public_url}>
                  <span className={styles.photo} aria-hidden="true">{p.photo_url ? <img src={p.photo_url} alt="" loading="lazy" /> : initials(p.name)}</span>
                  <span className={styles.who}>
                    <b dir="auto">{p.name}</b>
                    {p.title && <span dir="auto">{p.title}</span>}
                    {p.company && <span dir="auto">{p.company}</span>}
                    {(p.city || p.industry) && <em dir="auto">{[p.city, p.industry && !industry ? industryName(t, p.industry) : ""].filter(Boolean).join(" · ")}</em>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}

        {(page > 1 || data.has_more) && (
          <nav className={styles.pager} aria-label={t("network.dir.pages")}>
            <Link className={styles.pg} href={page > 1 ? href(page - 1) : base} aria-disabled={page <= 1}>{t("common.previous")}</Link>
            <span className={styles.count}>{t("network.dir.pageOf", { page: number(page), pages: number(Math.max(page, Math.ceil(data.total / data.page_size))) })}</span>
            <Link className={styles.pg} href={href(page + 1)} aria-disabled={!data.has_more}>{t("common.next")}</Link>
          </nav>
        )}

        <p className={styles.note}>{t("network.dir.listMe")} <Link href="/marketplace">{t("network.market.footLink")}</Link></p>
        {jsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(jsonLd) }} />}
      </main>
    </div>
  );
}
