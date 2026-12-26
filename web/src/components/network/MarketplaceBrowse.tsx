"use client";

// The marketplace inside the dashboard: every signed-in person can browse and open shops, on any plan. A "My shop" box at the top says whether
// your own shop is listed and what is missing. It reads the same public API as /marketplace, which stays for customers without an account.
import Link from "next/link";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ErrorBox, PageHead, SkeletonBlocks } from "@/components/app/ui";
import { NetworkTabs } from "./NetworkTabs";
import { useWs } from "@/components/app/WorkspaceContext";
import { Icon } from "@/components/Icon";
import styles from "@/app/marketplace/Market.module.css";
import { ApiError } from "@/lib/api";
import { call } from "@/lib/designs/api";
import { useFlags } from "@/lib/flags";
import { useI18n } from "@/lib/i18n/client";
import { useDebounced } from "@/lib/icons-client";
import { useCards } from "@/lib/hooks";
import { MIN_RATINGS, SORTS, categoryName, marketQuery, type Filters, type MarketPage, type ShopItem } from "@/lib/marketplace";
import { missingSteps, type ListingChecklist } from "@/lib/marketplace-mine";

const NO_FILTERS: Filters = { q: "", category: "", city: "", open: false, min_rating: 0, sort: "popular", page: 1 };
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";

function Shop({ s }: { s: ShopItem }) {
  const { t, number } = useI18n();
  const place = [s.city, s.country].filter(Boolean).join(", ");
  const opts = s.order_options;
  return (
    <article className={styles.shop} aria-label={t("network.market.shopAria", { name: s.name })}>
      {/* A shop's card is where people order: it opens in a new tab so the dashboard stays where it is. */}
      <a className={styles.shopLink} href={s.public_url} target="_blank" rel="noopener noreferrer">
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
        </span>
      </a>
    </article>
  );
}

interface MineListing {
  enabled: boolean;
  listed: boolean;
  hidden_by_staff: boolean;
  checklist: ListingChecklist;
}

/** Whether the person's own shop is in the marketplace, and what is missing. Only for someone whose plan has the store. */
function MyShop() {
  const { current, can } = useWs();
  const { t, number } = useI18n();
  const cards = useCards(current.id);
  const store = can("store");
  const card = cards.data?.[0];
  const q = useQuery({
    queryKey: ["marketplace-mine", current.id, card?.id],
    queryFn: () => call<MineListing>(`workspaces/${current.id}/cards/${card?.id}/marketplace`),
    enabled: store && !!card,
    retry: false,
  });
  let body: React.ReactNode;
  if (!store) body = <>{t("network.market.mine.noStore")} <Link href="/app/billing">{t("dash.gateOpenBilling")}</Link></>;
  else if (!card) body = <>{t("network.market.mine.noCard")} <Link href="/app/cards">{t("network.market.mine.openCards")}</Link></>;
  else if (q.isLoading) body = <SkeletonBlocks rows={1} />;
  else if (!q.data) body = <>{t("network.market.mine.unknown")}</>;
  else if (q.data.hidden_by_staff) body = <>{t("network.market.panel.hidden")}</>;
  else if (q.data.listed) body = <><b>{t("network.market.panel.listed")}</b> <Link href="/app/products">{t("network.market.mine.manage")}</Link></>;
  else {
    const todo = missingSteps(q.data.checklist);
    body = (
      <>
        <b>{t("network.market.panel.notListed")}</b>
        {todo.length > 0 && (
          <ul>
            {todo.map((k) => <li key={k}>{t(`network.market.panel.${k}` as "network.market.panel.checkPublished", { n: number(q.data?.checklist.products ?? 0) })}</li>)}
          </ul>
        )}
        <Link className="btn sm" href="/app/products">{t("network.market.mine.turnOn")}</Link>
      </>
    );
  }
  return (
    <section className="panel card" data-testid="my-shop" aria-label={t("network.market.mine.title")}>
      <div className="head"><h2><span className="chip"><Icon name="gem" size="s" /></span>{t("network.market.mine.title")}</h2></div>
      <div className="pane">{body}</div>
    </section>
  );
}

export function MarketplaceBrowse() {
  const { current } = useWs();
  const flags = useFlags(current.id);
  const { t, number } = useI18n();
  const [f, setF] = useState<Filters>(NO_FILTERS);
  const dq = useDebounced(f.q, 300);
  // A filter change goes back to the first page.
  useEffect(() => setF((x) => (x.page === 1 ? x : { ...x, page: 1 })), [dq, f.category, f.city, f.open, f.min_rating, f.sort]);
  const params = { ...f, q: dq };
  const list = useQuery({
    queryKey: ["marketplace-browse", params],
    queryFn: () => call<MarketPage>(`public/marketplace${marketQuery(params)}`),
    placeholderData: (p) => p,
    retry: false,
    enabled: flags.marketplace !== false,
  });
  const set = (patch: Partial<Filters>) => setF((x) => ({ ...x, ...patch }));
  const off = flags.marketplace === false || (list.error instanceof ApiError && list.error.status === 404);
  const d = list.data;
  const filtered = !!(dq || f.category || f.city || f.open || f.min_rating);

  return (
    <div className="view">
      <PageHead title={t("network.market.title")} sub={t("network.market.sub", { app: "BENCH" })} />
      <NetworkTabs />
      <MyShop />
      {off ? (
        <div className="notice" role="status"><Icon name="lock" /><div className="grow">{t("network.market.mine.off")}</div></div>
      ) : (
        <>
          <div className={styles.search} role="search">
            <label className={styles.grow}>
              <span className={styles.vh}>{t("network.market.searchPh")}</span>
              <input type="search" dir="auto" value={f.q} placeholder={t("network.market.searchPh")} maxLength={80} autoComplete="off" onChange={(e) => set({ q: e.target.value })} />
            </label>
            <label>{t("network.market.categoryLabel")}
              <select value={f.category} onChange={(e) => set({ category: e.target.value })}>
                <option value="">{t("network.market.allCategories")}</option>
                {(d?.facets.categories ?? []).map((c) => <option key={c.category} value={c.category}>{categoryName(t, c.category)} ({number(c.count)})</option>)}
              </select>
            </label>
            <label>{t("network.market.cityLabel")}
              <select value={f.city} onChange={(e) => set({ city: e.target.value })}>
                <option value="">{t("network.market.allCities")}</option>
                {(d?.facets.cities ?? []).map((c) => <option key={c.city} value={c.city}>{c.city} ({number(c.count)})</option>)}
              </select>
            </label>
            <label>{t("network.market.ratingLabel")}
              <select value={f.min_rating} onChange={(e) => set({ min_rating: Number(e.target.value) })}>
                {MIN_RATINGS.map((r) => <option key={r} value={r}>{r === 0 ? t("network.market.ratingAny") : t("network.market.ratingMin", { n: number(r) })}</option>)}
              </select>
            </label>
            <label>{t("network.market.sortLabel")}
              <select value={f.sort} onChange={(e) => set({ sort: e.target.value as Filters["sort"] })}>
                {SORTS.map((x) => <option key={x} value={x}>{t(x === "popular" ? "network.market.sortPopular" : x === "new" ? "network.market.sortNew" : "network.market.sortRating")}</option>)}
              </select>
            </label>
            <label className="chkrow"><input type="checkbox" className="chk" checked={f.open} onChange={(e) => set({ open: e.target.checked })} />{t("network.market.openNow")}</label>
            {filtered && <button type="button" className="btn ghost sm" onClick={() => setF(NO_FILTERS)}>{t("network.market.clear")}</button>}
          </div>

          {list.isLoading ? (
            <SkeletonBlocks rows={4} />
          ) : list.error ? (
            <ErrorBox error={list.error} onRetry={() => void list.refetch()} />
          ) : d && (
            <>
              <p className={styles.count} role="status">{filtered ? t("network.market.resultsFiltered", { n: number(d.total) }) : t("network.market.results", { n: number(d.total) })}</p>
              {d.results.length === 0 ? (
                <div className={styles.empty}><b>{t("network.market.none")}</b><span>{t("network.market.noneText")}</span></div>
              ) : (
                <ul className={styles.grid}>
                  {d.results.map((s) => <li key={s.slug}><Shop s={s} /></li>)}
                </ul>
              )}
              {(f.page > 1 || d.has_more) && (
                <nav className={styles.pager} aria-label={t("network.market.pages")}>
                  <button type="button" className="btn ghost sm" disabled={f.page <= 1} onClick={() => set({ page: f.page - 1 })}>{t("common.previous")}</button>
                  <span className={styles.count}>{t("network.market.pageOf", { page: number(f.page), pages: number(Math.max(f.page, Math.ceil(d.total / d.page_size))) })}</span>
                  <button type="button" className="btn ghost sm" disabled={!d.has_more} onClick={() => set({ page: f.page + 1 })}>{t("common.next")}</button>
                </nav>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
