"use client";

// Section 03: the phone a customer holds (a small storefront) next to the owner's live feed. Tap Add, use the code, pay: the owner's side reacts.
// Nothing is sent anywhere.
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n/client";
import { CARD_HOST } from "@/lib/landing/designs";
import { PRODUCTS, SHOP_COVER, SHOP_HANDLE } from "@/lib/landing/shop";
import l from "./landing.module.css";
import s from "./sections.module.css";

type Kind = "cart" | "code" | "order" | "wa" | "booking" | "review";
interface Note { id: number; kind: Kind; text: string }
const DOT: Record<Kind, string> = { cart: "#3B82F6", code: "#FF6B35", order: "#10B981", wa: "#10B981", booking: "#3B82F6", review: "#FF6B35" };

export function StoreDemo() {
  const { t, number } = useI18n();
  const [qty, setQty] = useState<number[]>(() => PRODUCTS.map(() => 0));
  const [disc, setDisc] = useState(false);
  const [paid, setPaid] = useState<number | null>(null);
  const [msg, setMsg] = useState("");
  const [sales, setSales] = useState(0);
  const [feed, setFeed] = useState<Note[]>([]);
  const next = useRef(1);
  const timer = useRef<number>(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const count = qty.reduce((a, b) => a + b, 0);
  const total = qty.reduce((a, q, i) => a + q * PRODUCTS[i].price, 0);
  const due = disc ? Math.round(total * 0.9) : total;
  const push = (kind: Kind, text: string) => setFeed((f) => [{ id: next.current++, kind, text }, ...f].slice(0, 5));

  const add = (i: number) => {
    setQty((q) => q.map((n, k) => (k === i ? n + 1 : n)));
    setPaid(null);
    setMsg("");
    push("cart", t("home.store.nCart", { name: t(PRODUCTS[i].name) }));
  };
  const code = () => {
    if (!count) return setMsg(t("home.store.addFirst"));
    setDisc(true);
    setMsg(t("home.store.discount"));
    push("code", t("home.store.nCode"));
  };
  const pay = () => {
    if (!count) return setMsg(t("home.store.addFirst"));
    setPaid(due);
    setSales((x) => x + due);
    setMsg(t("home.store.alert"));
    push("order", t("home.store.nOrder", { total: number(due) }));
    push("wa", t("home.store.nWa"));
    qty.forEach((q, i) => { if (q > 0 && PRODUCTS[i].booking) push("booking", t("home.store.nBooking", { name: t(PRODUCTS[i].name) })); });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => push("review", t("home.store.nReview")), 1500);
    setQty(PRODUCTS.map(() => 0));
    setDisc(false);
  };

  return (
    <section id="store" className={`${l.block} ${l.gr}`} aria-labelledby="home-store-title">
      <div className={l.container}>
        <div className={l.secHead}>
          <span className={l.eyebrow}>{t("home.store.eyebrow")}</span>
          <h2 className={l.title} id="home-store-title">{t("home.store.title")}</h2>
          <p className={l.desc}>{t("home.store.lead")}</p>
        </div>
        <div className={s.storeGrid}>
          <div className={s.storeCol}>
            <div className={s.storeLabel}>{t("home.store.customer")}</div>
            <div className={l.bigphone} style={{ inlineSize: 290 }}>
              <div className={l.notch} aria-hidden="true" />
              <div className={`${l.bscreen} ${s.sf}`}>
                <img className={s.sfCover} src={SHOP_COVER} alt="" width={640} height={320} loading="lazy" decoding="async" />
                <div className={s.sfHead}>
                  <b>{t("home.store.shop")}</b>
                  <small>{t("home.store.shopTag")}</small>
                  <em dir="ltr">{CARD_HOST}/{SHOP_HANDLE}</em>
                </div>
                <div className={s.sfGrid}>
                  {PRODUCTS.map((p, i) => (
                    <div className={s.sfItem} key={p.id}>
                      <img src={p.img} alt="" width={320} height={320} loading="lazy" decoding="async" />
                      <b>{t(p.name)}</b>
                      <span>{t("home.store.price", { price: number(p.price) })}{p.booking ? ` · ${t("home.store.p4tag")}` : ""}</span>
                      <button type="button" aria-label={t("home.store.addAria", { name: t(p.name) })} onClick={() => add(i)}>
                        {qty[i] > 0 ? `${t("home.store.add")} · ${number(qty[i])}` : t("home.store.add")}
                      </button>
                    </div>
                  ))}
                </div>
                <div className={s.sfBag}>
                  <div className={s.sfBagTop} aria-live="polite">
                    {paid !== null ? t("home.store.paid", { total: number(paid) }) : count ? t("home.store.bag", { n: number(count), total: number(due) }) : t("home.store.cartEmpty")}
                  </div>
                  <div className={s.sfBagActs}>
                    <button type="button" onClick={code}>{t("home.store.code")}</button>
                    <button type="button" className={s.sfPay} onClick={pay}>{t("home.store.pay")}</button>
                  </div>
                  <div className={s.sfMsg} role="status">{msg}</div>
                </div>
              </div>
            </div>
          </div>
          <div className={s.storeCol}>
            <div className={s.storeLabel}>{t("home.store.owner")}</div>
            <div className={`${s.hardBox} ${s.owner}`}>
              <div className={s.ownerTop}>
                <b>{t("home.store.ownerTitle")}</b>
                <span className={s.liveDot}><i aria-hidden="true" />{t("home.store.live")}</span>
              </div>
              <div className={s.sales}>
                <small>{t("home.store.sales")}</small>
                <div className={s.salesN}>{t("home.store.price", { price: number(sales) })}</div>
              </div>
              <ol className={s.feed} aria-live="polite" aria-label={t("home.store.feedAria")}>
                {feed.length === 0 && <li className={s.feedEmpty}>{t("home.store.feedEmpty")}</li>}
                {feed.map((n) => (
                  <li key={n.id} className={s.note}><i style={{ background: DOT[n.kind] }} aria-hidden="true" />{n.text}</li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
