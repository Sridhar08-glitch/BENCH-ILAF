"use client";

// The product overview popup of a public card: pictures, name, price, the long text, the option choices, the quantity and
// the two buttons "Buy now" and "Add to cart". Full screen on a phone, a centred dialog on a wide screen. The seller's own
// colours come from the card page (--pgbg, --pgfg, --pacc, --pon); the server prices the order again, so the totals shown
// here are only a help for the visitor.
import { productCategory } from "@/lib/commerce/catalog";
import { useEffect, useMemo, useRef, useState } from "react";
import c from "./ProductDialog.module.css";
import { Icon } from "@/components/Icon";
import { useFocusTrap } from "@/components/guide/useFocusTrap";
import {
  canBuy, clampQty, chosenValue, defaultSelection, galleryOf, groupsOf, inkOn, lineTotalMinor, maxQty, minQty, missingGroups,
  normaliseHex, optionsPayload, pictureFor, productSoldOut, select, unitMinor, valueSoldOut,
  type OptionGroup, type ProductDetail, type Selection,
} from "@/lib/commerce/product-options";
import { useI18n } from "@/lib/i18n/client";
import { RatingLine } from "./Stars";
import { fileSize, isDigitalKind, kindOf } from "@/lib/commerce/digital";

/** What the visitor settled on: the product, the chosen option values, how many and what one costs with them. */
export interface ProductChoice {
  product: ProductDetail;
  options?: Record<string, string>;
  qty: number;
  /** One unit in minor units, extra prices of the chosen values included. */
  unitMinor: number;
  /** The most that can be bought of this choice (for the basket's stepper). */
  max: number;
}

interface Props {
  product: ProductDetail;
  onClose: () => void;
  /** Drawn in the page instead of over it (the owner's preview in the editor): no backdrop, no focus trap, buttons do nothing. */
  inline?: boolean;
  onAdd: (choice: ProductChoice) => void;
  onBuyNow: (choice: ProductChoice) => void;
}

const LOW_STOCK = 5;

export function ProductDialog({ product, onClose, onAdd, onBuyNow, inline }: Props) {
  const { t, money, number, dir } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const idle = useRef<HTMLDivElement>(null);
  useFocusTrap(inline ? idle : ref, onClose, "[data-initial]");

  const pics = useMemo(() => galleryOf(product), [product]);
  const groups = useMemo(() => groupsOf(product), [product]);
  const [sel, setSel] = useState<Selection>(() => defaultSelection(product));
  const [idx, setIdx] = useState(() => {
    const first = pictureFor(product, defaultSelection(product));
    return Math.max(0, pics.findIndex((p) => p.id === first?.id));
  });
  const [qty, setQtyState] = useState(() => minQty(product));
  const [tried, setTried] = useState(false);

  // The page behind does not scroll while the popup is open.
  useEffect(() => {
    if (inline) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [inline]);

  const kind = kindOf(product);
  const digital = isDigitalKind(kind);
  const soldOut = !digital && productSoldOut(product);
  const max = maxQty(product, sel);
  const lo = minQty(product);
  const buyable = canBuy(product, sel);
  const missing = missingGroups(product, sel);
  const unit = unitMinor(product, sel);
  const total = lineTotalMinor(product, sel, qty);
  const shownQty = Math.min(Math.max(qty, lo), Math.max(max, lo));

  function choose(group: OptionGroup, label: string) {
    const next = select(product, sel, group.name, label);
    if (next === sel) return;
    setSel(next);
    const v = group.values.find((x) => x.label === label);
    if (v?.image_id) {
      const i = pics.findIndex((p) => p.id === v.image_id);
      if (i >= 0) setIdx(i);
    }
    setQtyState((q) => clampQty(product, next, q) || lo);
  }

  function step(delta: number) {
    setQtyState(clampQty(product, sel, shownQty + delta) || lo);
  }

  const go = (to: number) => pics.length > 0 && setIdx((to + pics.length) % pics.length);
  const swipe = useRef<number | null>(null);
  // In a right-to-left page "next" is to the left.
  const forward = dir === "rtl" ? -1 : 1;

  function choice(): ProductChoice | null {
    if (!buyable || unit === null) return null;
    const q = clampQty(product, sel, qty);
    if (q < 1) return null;
    return { product, options: optionsPayload(product, sel), qty: q, unitMinor: unit, max };
  }
  function submit(kind: "add" | "buy") {
    const ch = choice();
    if (!ch) return setTried(true);
    (kind === "add" ? onAdd : onBuyNow)(ch);
  }

  const money1 = (minor: number | null) => (minor === null ? "" : money(minor, product.currency));
  const reason = soldOut ? t("commerce.pdSoldOut") : missing.length > 0 && tried ? t("commerce.pdChoose", { names: missing.join(", ") }) : !buyable && !tried ? "" : !buyable ? t("commerce.pdUnavailable") : "";
  const shown = pics[idx] ?? null;
  const long = (product.long_description ?? "").trim();
  const short = (product.description ?? "").trim();

  return (
    <div className={inline ? c.inlineWrap : c.modal} onClick={(e) => !inline && e.target === e.currentTarget && onClose()}>
      <div ref={ref} className={inline ? `${c.dialog} ${c.inline}` : c.dialog} role={inline ? "group" : "dialog"} aria-modal={inline ? undefined : "true"} aria-labelledby={inline ? undefined : "pd-title"} data-product-dialog={product.id}>
        {!inline && (
          <button type="button" className={c.close} onClick={onClose} aria-label={t("commerce.pdClose")} data-initial>
            <Icon name="x2" />
          </button>
        )}

        <div className={c.gallery} role="group" aria-roledescription="carousel" aria-label={t("commerce.pdGallery")}>
          <div
            className={c.stage}
            tabIndex={pics.length > 1 ? 0 : -1}
            onKeyDown={(e) => {
              if (pics.length < 2) return;
              if (e.key === "ArrowRight") { e.preventDefault(); go(idx + forward); }
              if (e.key === "ArrowLeft") { e.preventDefault(); go(idx - forward); }
            }}
            onPointerDown={(e) => { swipe.current = e.clientX; }}
            onPointerUp={(e) => {
              const from = swipe.current;
              swipe.current = null;
              if (from === null || pics.length < 2) return;
              const d = e.clientX - from;
              if (Math.abs(d) > 40) go(idx + (d < 0 ? forward : -forward));
            }}
            onPointerCancel={() => { swipe.current = null; }}
          >
            {shown ? (
              <img key={shown.id} src={shown.url} alt={pics.length > 1 ? t("commerce.pdPicture", { n: number(idx + 1), total: number(pics.length) }) : product.title} draggable={false} />
            ) : (
              <span className={c.none}><Icon name="gem" size="l" /><span>{t("commerce.pdNoPicture")}</span></span>
            )}
            {product.badge && <span className={c.badge}>{product.badge}</span>}
            {pics.length > 1 && (
              <>
                <button type="button" className={`${c.arrow} ${c.prev}`} onClick={() => go(idx - 1)} aria-label={t("commerce.pdPrev")}><Icon name="chev" /></button>
                <button type="button" className={`${c.arrow} ${c.next}`} onClick={() => go(idx + 1)} aria-label={t("commerce.pdNext")}><Icon name="chev" /></button>
              </>
            )}
          </div>
          {pics.length > 1 && (
            <ul className={c.thumbs}>
              {pics.map((p, i) => (
                <li key={p.id}>
                  <button type="button" onClick={() => setIdx(i)} aria-label={t("commerce.pdPicture", { n: number(i + 1), total: number(pics.length) })} aria-current={i === idx ? "true" : undefined}>
                    <img src={p.url} alt="" draggable={false} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className={c.info}>
          {productCategory(product) && <small className={c.cat} dir="auto" data-pd-category>{productCategory(product)}</small>}
          <h2 id="pd-title" dir="auto" className={c.title}>{product.title}</h2>
          {product.rating && product.rating.count > 0 && (
            <RatingLine rating={product.rating} label={t("commerce.rvAria", { avg: (Math.round(product.rating.average * 10) / 10).toFixed(1), n: String(product.rating.count) })} count={String(product.rating.count)} />
          )}
          {digital && (
            <p className={c.note} data-kind-badge={kind}>
              <span>
                {kind === "membership" ? t("commerce.dgBadgeMembership", { n: number(product.duration_days ?? 0) }) : t("commerce.dgBadgeDigital")}
                {kind !== "membership" && product.file_name ? ` · ${product.file_name}${product.file_size ? ` (${fileSize(product.file_size)})` : ""}` : ""}
              </span>
            </p>
          )}
          <p className={c.price} aria-live="polite">
            <b>{money1(unit)}</b>
            {product.sku && <small>{t("commerce.pdSku", { sku: product.sku })}</small>}
          </p>
          {short && !long && <p className={c.text} dir="auto">{short}</p>}
          {long && <p className={c.text} dir="auto">{long}</p>}

          {groups.map((g) => {
            const picked = chosenValue(g, sel);
            return (
              <fieldset key={g.name} className={c.group} data-type={g.type}>
                <legend>
                  <span dir="auto">{g.name}</span>
                  {picked && <b dir="auto">{picked.label}</b>}
                </legend>
                <div className={c.values} role="radiogroup" aria-label={g.name}>
                  {g.values.map((v) => {
                    const out = valueSoldOut(v);
                    const on = picked?.label === v.label;
                    const hex = g.type === "colour" ? normaliseHex(v.hex) : null;
                    const label = out ? t("commerce.pdSoldOutValue", { label: v.label }) : v.label;
                    return (
                      <button
                        key={v.label}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        aria-label={hex ? label : undefined}
                        title={label}
                        disabled={out}
                        data-on={on}
                        data-sold={out}
                        className={hex ? c.swatch : c.chip}
                        style={hex ? ({ "--sw": hex, "--ink": inkOn(hex) } as React.CSSProperties) : undefined}
                        onClick={() => choose(g, v.label)}
                      >
                        {hex ? <>{on && <Icon name="check" size="s" />}</> : <span dir="auto">{v.label}</span>}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            );
          })}

          {!digital && <div className={c.qtyRow}>
            <span id="pd-qty-l">{t("commerce.pdQty")}</span>
            <span className={c.qty} role="group" aria-labelledby="pd-qty-l">
              <button type="button" onClick={() => step(-1)} disabled={!buyable || shownQty <= lo} aria-label={t("commerce.pdLess")}>−</button>
              <output aria-live="polite">{number(shownQty)}</output>
              <button type="button" onClick={() => step(1)} disabled={!buyable || shownQty >= max} aria-label={t("commerce.pdMore")}>+</button>
            </span>
          </div>}
          {digital ? (
            <p className={c.note} data-digital-note><span>{kind === "free_download" ? t("commerce.dgNoteFree") : t("commerce.dgNotePaid")}</span></p>
          ) : (
          <p className={c.note}>
            {lo > 1 && <span>{t("commerce.pdMinNote", { n: number(lo) })}</span>}
            {product.max_qty ? <span>{t("commerce.pdMaxNote", { n: number(product.max_qty) })}</span> : null}
            {max > 0 && max <= LOW_STOCK && <span className={c.low}>{t("commerce.pdLeft", { n: number(max) })}</span>}
          </p>
          )}

          <div className={c.total}>
            <span>{t("commerce.pdTotal")}</span>
            <b aria-live="polite">{money1(total)}</b>
          </div>
          {reason && <p className={c.problem} role="alert">{reason}</p>}
        </div>

        <div className={c.actions}>
          <button type="button" className={c.primary} onClick={() => submit("buy")} disabled={soldOut} aria-disabled={!buyable}>
            {soldOut ? t("commerce.pdSoldOutTag") : t("commerce.pdBuyNow")}
          </button>
          <button type="button" className={c.secondary} onClick={() => submit("add")} disabled={soldOut} aria-disabled={!buyable}>
            <Icon name="plus" size="s" />{t("commerce.pdAddCart")}
          </button>
        </div>
      </div>
    </div>
  );
}
