import { SiteHeader } from "@/components/landing/SiteHeader";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { APP_NAME } from "@/lib/config";
import { getI18n } from "@/lib/i18n/server";
import { fetchMarketplace } from "@/lib/marketplace-api";
import {
  MIN_RATINGS, SORTS, canonicalUrl, categoryName, cityFromSlug, isMarketCategory, jsonLdText, marketMeta, marketPagePath, marketQuery, parseFilters,
  shopListJsonLd, shouldIndex, type Filters, type MarketPage, type ShopItem,
} from "@/lib/marketplace";
import styles from "./Market.module.css";

// The public marketplace of shops: server rendered, works without scripts (search and filters are a plain form), no sign-in. It shows what
// the API returns (name, tagline, category, city, photo, rating, three products, the card link) and nothing else.
export type Search = Record<string, string | string[] | undefined>;

export interface Loaded {
  data: MarketPage;
  filters: Filters;
  /** Filters picked in the query string (not in the address). */
  extra: boolean;
}

/** Reads the address and the query string and asks the API. A switched-off marketplace, an unknown category or an unknown city is a 404. */
export async function load(sp: Search, categorySlug?: string, citySlug?: string): Promise<Loaded> {
  const filters = parseFilters(sp);
  if (categorySlug !== undefined) {
    if (!isMarketCategory(categorySlug)) notFound();
    filters.category = categorySlug;
    filters.city = "";
  }
  if (citySlug !== undefined) {
    const facets = await fetchMarketplace({ category: filters.category });
    if (!facets) notFound();
    const found = cityFromSlug(citySlug, facets.facets.cities);
    if (!found) notFound();
    filters.city = found;
  }
  const data = await fetchMarketplace({ ...filters });
  if (!data) notFound();
  const extra = !!(filters.open || filters.min_rating || filters.sort !== "popular" || (categorySlug === undefined && (filters.category || filters.city)));
  return { data, filters, extra };
}

export async function metadataFor(sp: Search, categorySlug?: string, citySlug?: string): Promise<Metadata> {
  const { t } = await getI18n();
  let loaded: Loaded;
  try {
    loaded = await load(sp, categorySlug, citySlug);
  } catch {
    // notFound() (or an API failure): the page itself answers; the title only has to be harmless.
    return { title: t("network.market.title"), robots: { index: false } };
  }
  const { data, filters, extra } = loaded;
  const onLanding = categorySlug !== undefined;
  const meta = marketMeta(t, data.total, onLanding ? categoryName(t, filters.category) : undefined, onLanding && filters.city ? filters.city : undefined);
  const path = onLanding ? marketPagePath(filters.category, filters.city) : marketPagePath();
  const index = shouldIndex(data.total, !!filters.q || extra, filters.page);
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

async function ShopCard({ s }: { s: ShopItem }) {
  const { t, number } = await getI18n();
  const place = [s.city, s.country].filter(Boolean).join(", ");
  const opts = s.order_options;
  return (
    <article className={styles.shop} aria-label={t("network.market.shopAria", { name: s.name })}>
      <Link className={styles.shopLink} href={s.public_url}>
        <span className={styles.cover}>
          {s.cover_url ? <img src={s.cover_url} alt="" loading="lazy" /> : <span aria-hidden="true">{initials(s.name)}</span>}
          <span className={`${styles.status} ${s.open_now ? "" : styles.closed}`}>{s.open_now ? t("network.market.open") : t("network.market.closed")}</span>
        </span>
        <span className={styles.body}>
          <b className={styles.name} dir="auto">{s.name}</b>
          {s.tagline && <span className={styles.tag} dir="auto">{s.tagline}</span>}
          <span className={styles.meta}>
            {s.rating.count > 0 && (
              <span className={styles.stars} role="img" aria-label={t("network.market.ratingOf", { average: number(s.rating.average), n: number(s.rating.count) })}>
                ★ {number(s.rating.average)} <small>({number(s.rating.count)})</small>
              </span>
            )}
            {place && <span dir="auto">{place}</span>}
            <span>{t("network.market.productsCount", { n: number(s.product_count) })}</span>
          </span>
          <span className={styles.pills}>
            <span className={styles.pill}>{categoryName(t, s.category)}</span>
            {opts.delivery && <span className={styles.pill}>{t("network.market.delivery")}</span>}
            {opts.pickup && <span className={styles.pill}>{t("network.market.pickup")}</span>}
            {opts.dine_in && <span className={styles.pill}>{t("network.market.dineIn")}</span>}
          </span>
          {s.sample_products.some((p) => p.image_url) && (
            <span className={styles.thumbs}>
              {s.sample_products.filter((p) => p.image_url).map((p, i) => <img key={i} src={p.image_url ?? ""} alt={p.title} loading="lazy" />)}
            </span>
          )}
        </span>
      </Link>
      <p className={styles.report}><Link href={s.report_url}>{t("network.market.reportShop")}</Link></p>
    </article>
  );
}

export async function MarketView({ loaded, categorySlug, citySlug }: { loaded: Loaded; categorySlug?: string; citySlug?: string }) {
  const { t, number } = await getI18n();
  const { data, filters, extra } = loaded;
  const { q, category, city, page } = filters;
  const onLanding = categorySlug !== undefined;
  const meta = marketMeta(t, data.total, onLanding ? categoryName(t, category) : undefined, onLanding && city ? city : undefined);
  const base = onLanding ? marketPagePath(category, citySlug ? city : undefined) : marketPagePath();
  const filtered = !!q || extra;
  const carry = { q, open: filters.open, min_rating: filters.min_rating, sort: filters.sort, ...(onLanding ? {} : { category, city }) };
  const href = (p: number) => `${base}${marketQuery({ ...carry, page: p })}`;
  const showFeatured = data.featured.length > 0 && page === 1 && !filtered && !onLanding;
  const jsonLd = data.results.length > 0 ? shopListJsonLd(meta.h1, data.results, canonicalUrl(base)) : null;

  return (
    <div className={styles.page}>
      <SiteHeader />
      <main className={styles.wrap}>
        <nav className={styles.crumbs} aria-label={t("network.market.title")}>
          <Link href="/">{APP_NAME}</Link>
          <span aria-hidden="true">/</span>
          {onLanding ? <Link href="/marketplace">{t("network.market.title")}</Link> : <span aria-current="page">{t("network.market.title")}</span>}
          {onLanding && <><span aria-hidden="true">/</span>{citySlug ? <Link href={marketPagePath(category)}>{categoryName(t, category)}</Link> : <span aria-current="page">{categoryName(t, category)}</span>}</>}
          {citySlug && <><span aria-hidden="true">/</span><span aria-current="page">{city}</span></>}
        </nav>

        <header className={styles.hero}>
          <h1 className={styles.title} dir="auto">{meta.h1}</h1>
          <p className={styles.sub}>{t("network.market.sub", { app: APP_NAME })}</p>
          <form className={styles.search} method="get" action={base} role="search">
            <label className={styles.grow}>
              <span className={styles.vh}>{t("network.market.searchPh")}</span>
              <input type="search" name="q" dir="auto" defaultValue={q} placeholder={t("network.market.searchPh")} autoComplete="off" maxLength={80} />
            </label>
            {!onLanding && (
              <>
                <label>
                  {t("network.market.categoryLabel")}
                  <select name="category" defaultValue={category}>
                    <option value="">{t("network.market.allCategories")}</option>
                    {data.facets.categories.map((c) => <option key={c.category} value={c.category}>{categoryName(t, c.category)} ({number(c.count)})</option>)}
                  </select>
                </label>
                <label>
                  {t("network.market.cityLabel")}
                  <select name="city" defaultValue={city}>
                    <option value="">{t("network.market.allCities")}</option>
                    {data.facets.cities.map((c) => <option key={c.city} value={c.city}>{c.city} ({number(c.count)})</option>)}
                  </select>
                </label>
              </>
            )}
            <label>
              {t("network.market.ratingLabel")}
              <select name="min_rating" defaultValue={String(filters.min_rating)}>
                {MIN_RATINGS.map((r) => <option key={r} value={r}>{r === 0 ? t("network.market.ratingAny") : t("network.market.ratingMin", { n: number(r) })}</option>)}
              </select>
            </label>
            <label>
              {t("network.market.sortLabel")}
              <select name="sort" defaultValue={filters.sort}>
                {SORTS.map((s) => <option key={s} value={s}>{t(s === "popular" ? "network.market.sortPopular" : s === "new" ? "network.market.sortNew" : "network.market.sortRating")}</option>)}
              </select>
            </label>
            <label className={`${styles.check}`}>
              <input type="checkbox" name="open" value="1" defaultChecked={filters.open} />
              {t("network.market.openNow")}
            </label>
            <button className={styles.go} type="submit">{t("network.market.searchBtn")}</button>
          </form>
        </header>

        {!onLanding && data.facets.categories.length > 0 && (
          <section aria-label={t("network.market.browseCategory")} style={{ display: "grid", gap: 10 }}>
            <h2 className={styles.h2}>{t("network.market.browseCategory")}</h2>
            <ul className={styles.tiles}>
              {data.facets.categories.map((c) => (
                <li key={c.category}>
                  <Link className={styles.tile} href={marketPagePath(c.category)}>{categoryName(t, c.category)}<small>{t("network.market.results", { n: number(c.count) })}</small></Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        {onLanding && !citySlug && data.facets.cities.length > 0 && (
          <nav className={styles.chips} aria-label={t("network.market.browseCity")}>
            {data.facets.cities.map((c) => (
              <Link key={c.city} className={styles.chip} href={marketPagePath(category, c.city)}><bdi>{c.city}</bdi> <small>{number(c.count)}</small></Link>
            ))}
          </nav>
        )}

        {showFeatured && (
          <section aria-label={t("network.market.featured")} style={{ display: "grid", gap: 10 }}>
            <h2 className={styles.h2}>{t("network.market.featured")}</h2>
            <ul className={styles.grid}>
              {data.featured.map((s) => <li key={`f-${s.slug}`}><ShopCard s={s} /></li>)}
            </ul>
          </section>
        )}

        <p className={styles.count} role="status">{filtered ? t("network.market.resultsFiltered", { n: number(data.total) }) : t("network.market.results", { n: number(data.total) })}</p>

        {data.results.length === 0 ? (
          <div className={styles.empty}>
            <b>{t("network.market.none")}</b>
            <span>{t("network.market.noneText")}</span>
            {(filtered || onLanding) && <Link className={styles.pg} href="/marketplace">{t("network.market.clear")}</Link>}
          </div>
        ) : (
          <ul className={styles.grid}>
            {data.results.map((s) => <li key={s.slug}><ShopCard s={s} /></li>)}
          </ul>
        )}

        {(page > 1 || data.has_more) && (
          <nav className={styles.pager} aria-label={t("network.market.pages")}>
            <Link className={styles.pg} href={page > 1 ? href(page - 1) : base} aria-disabled={page <= 1}>{t("common.previous")}</Link>
            <span className={styles.count}>{t("network.market.pageOf", { page: number(page), pages: number(Math.max(page, Math.ceil(data.total / data.page_size))) })}</span>
            <Link className={styles.pg} href={href(page + 1)} aria-disabled={!data.has_more}>{t("common.next")}</Link>
          </nav>
        )}

        <p className={styles.note}>{t("network.market.listMe")}</p>
        {jsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(jsonLd) }} />}
      </main>
    </div>
  );
}
