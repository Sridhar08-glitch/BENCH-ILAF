"use client";

// The QR menu of a restaurant or cafe: what a guest sees after scanning the code on their table (the card address with ?table=<code>).
// A full-screen, mobile-first page over the card: the shop and table, open or closed, the time to prepare, category chips that stay in view,
// a dish card for each item (photo, price, tags), and the buttons to call the waiter or ask for the bill. Adding an item uses the same
// basket and checkout as the rest of the card (the browser events the product buttons send), so the checkout asks "dine in" by itself.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import m from "./Menu.module.css";
import { ADD_TO_CART_EVENT, openProduct, type AddToCartDetail } from "@/components/card/sections/ProductBuy";
import { Icon } from "@/components/Icon";
import { TagBadges } from "@/components/commerce/Tags";
import { publicCommerce, type PublicTable, type PublicVenue, type TableRequestKind } from "@/lib/api-commerce";
import { needsChoice } from "@/lib/commerce/product-options";
import { hoursNow, menuGroups, specialsOf, type HoursDay } from "@/lib/commerce/venue";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import type { PublicProduct } from "@/lib/public-api";

export interface CardHours { timezone: string; days: HoursDay[] }

interface Props {
  code: string;
  name: string;
  tableCode: string;
  table: PublicTable;
  venue: PublicVenue;
  products: PublicProduct[];
  hours: CardHours | null;
  /** The owner's preview: nothing is sent. */
  preview?: boolean;
  onClose: () => void;
}

const SPECIALS = "specials";

export function MenuPage({ code, name, tableCode, table, venue, products, hours, preview, onClose }: Props) {
  const { t, money, number } = useI18n();
  const [active, setActive] = useState("");
  const [sent, setSent] = useState<Partial<Record<TableRequestKind, boolean>>>({});
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const rootRef = useRef<HTMLDivElement>(null);

  // The page behind does not scroll while the menu is open.
  useEffect(() => {
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = before; };
  }, []);
  // "Open now" is worked out again every minute from the card's opening hours.
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const items = useMemo(() => products.filter((p) => !p.kind || p.kind === "physical"), [products]);
  const groups = useMemo(() => menuGroups(items), [items]);
  const specials = useMemo(() => specialsOf(items), [items]);
  const open = hours ? hoursNow(hours.days, hours.timezone, new Date(now)) : { open: venue.open_now, until: null };
  const closedNow = open.open === false;
  const blocked = venue.enforce_hours && closedNow;
  const canOrder = table.ordering && !blocked;

  const chips = useMemo(() => [
    ...(specials.length > 0 ? [{ id: SPECIALS, label: t("commerce.mnSpecials") }] : []),
    ...groups.map((g) => ({ id: g.id, label: g.name ?? t("commerce.mnOther") })),
  ], [specials.length, groups, t]);

  // The chip of the section on screen is the highlighted one.
  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof IntersectionObserver === "undefined") return;
    const seen = new Map<string, number>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) seen.set(e.target.id, e.isIntersecting ? e.boundingClientRect.top : Number.POSITIVE_INFINITY);
      const first = [...seen.entries()].filter(([, top]) => Number.isFinite(top)).sort((a, b) => a[1] - b[1])[0];
      if (first) setActive(first[0].replace(/^mn-/, ""));
    }, { root, rootMargin: "-90px 0px -60% 0px" });
    root.querySelectorAll("[data-menu-group]").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [chips.length]);

  const jump = useCallback((id: string) => {
    setActive(id);
    rootRef.current?.querySelector(`#mn-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  function add(p: PublicProduct) {
    if (needsChoice(p)) openProduct(code, p);
    else window.dispatchEvent(new CustomEvent<AddToCartDetail>(ADD_TO_CART_EVENT, { detail: { code, product: p } }));
  }

  async function ask(kind: TableRequestKind) {
    setError("");
    if (preview) return setSent((s) => ({ ...s, [kind]: true }));
    try {
      await publicCommerce.tableRequest(code, tableCode, kind, "");
      setSent((s) => ({ ...s, [kind]: true }));
    } catch (e) {
      setError(apiErrorText(e, t, "commerce.mnRequestFailed"));
    }
  }

  const card = (p: PublicProduct) => {
    const out = p.sold_out === true || (p.stock !== null && p.stock !== undefined && p.stock <= 0);
    return (
      <li key={p.id} className={m.item} data-product={p.id} data-sold-out={out || undefined}>
        <button type="button" className={m.open} aria-label={t("commerce.pdOpen", { title: p.title })} onClick={() => openProduct(code, p)} />
        {p.image_url ? <img className={m.photo} src={p.image_url} alt="" loading="lazy" /> : <span className={m.photo} aria-hidden="true" />}
        <div className={m.info}>
          <b dir="auto">{p.title}</b>
          {p.description && <small dir="auto">{p.description}</small>}
          <TagBadges tags={p.tags} />
        </div>
        <div className={m.side}>
          <span className={m.price}>{money(Math.round(Number(p.price) * 100), p.currency)}</span>
          {out ? (
            <span className={m.soldout}>{t("content.soldOut")}</span>
          ) : (
            canOrder && <button type="button" className={m.add} aria-label={t("commerce.mnAddAria", { title: p.title })} onClick={() => add(p)}><Icon name="plus" size="s" />{t("content.add")}</button>
          )}
        </div>
      </li>
    );
  };

  return (
    <div className={m.root} ref={rootRef} role="region" aria-label={t("commerce.mnAria", { name })} data-menu>
      <header className={m.head}>
        <div className={m.title}>
          <h1 dir="auto">{name}</h1>
          <button type="button" className={m.close} onClick={onClose} aria-label={t("commerce.mnViewCard")}><Icon name="x2" size="s" /><span>{t("commerce.mnViewCard")}</span></button>
        </div>
        <div className={m.facts}>
          <span className={m.pill} data-kind="table"><Icon name="utensils" size="s" />{t("commerce.mnTable", { name: table.name })}</span>
          {open.open !== null && (
            <span className={m.pill} data-kind={open.open ? "open" : "closed"} data-open-now={open.open ? "yes" : "no"}>
              {open.open ? (open.until ? t("commerce.mnOpenUntil", { time: open.until }) : t("commerce.mnOpenNow")) : t("commerce.mnClosed")}
            </span>
          )}
          {venue.prep_time_minutes > 0 && <span className={m.pill} data-kind="prep"><Icon name="clock" size="s" />{t("commerce.mnPrep", { n: number(venue.prep_time_minutes) })}</span>}
        </div>
        {venue.service_note && <p className={m.note} dir="auto">{venue.service_note}</p>}
        {!table.ordering && <p className={m.banner} role="status" data-view-only>{t("commerce.mnViewOnly")}</p>}
        {blocked && <p className={m.banner} role="status" data-closed-banner>{t("commerce.mnClosedBanner")}</p>}
        {chips.length > 1 && (
          <nav className={m.chips} aria-label={t("commerce.mnCategories")}>
            {chips.map((c) => (
              <button key={c.id} type="button" className={m.chip} aria-current={active === c.id ? "true" : undefined} onClick={() => jump(c.id)}>{c.label}</button>
            ))}
          </nav>
        )}
      </header>

      <main className={m.main}>
        {items.length === 0 && <p className={m.empty}>{t("commerce.mnEmpty")}</p>}
        {specials.length > 0 && (
          <section id={`mn-${SPECIALS}`} data-menu-group className={m.group}>
            <h2>{t("commerce.mnSpecials")}</h2>
            <ul className={m.list}>{specials.map(card)}</ul>
          </section>
        )}
        {groups.map((g) => (
          <section key={g.id} id={`mn-${g.id}`} data-menu-group className={m.group}>
            <h2 dir="auto">{g.name ?? (groups.length > 1 ? t("commerce.mnOther") : t("commerce.mnMenu"))}</h2>
            <ul className={m.list}>{g.items.map(card)}</ul>
          </section>
        ))}
        {venue.call_waiter_enabled && table.call_waiter && (
          <section className={m.service} aria-label={t("commerce.mnService")}>
            <button type="button" className={m.serviceBtn} disabled={!!sent.call_waiter} onClick={() => void ask("call_waiter")} data-ask="call_waiter"><Icon name="bell" size="s" />{sent.call_waiter ? t("commerce.mnWaiterSent") : t("commerce.mnCallWaiter")}</button>
            <button type="button" className={m.serviceBtn} disabled={!!sent.bill} onClick={() => void ask("bill")} data-ask="bill"><Icon name="doc" size="s" />{sent.bill ? t("commerce.mnBillSent") : t("commerce.mnBill")}</button>
            {error && <p className={m.error} role="alert">{error}</p>}
          </section>
        )}
      </main>
    </div>
  );
}
