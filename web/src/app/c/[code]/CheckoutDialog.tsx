"use client";

// The checkout of a card's basket: what is in it, who is buying and how they will pay. The server prices every line
// again and reduces the stock, so this sheet only sends product ids and quantities.
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import c from "./Commerce.module.css";
import { ConsentLine, Finished, Honeypot, Sheet, emailOk, phoneOk } from "./CommerceShell";
import { Icon } from "@/components/Icon";
import { publicCommerce, type DiscountCheck, type LoyaltyCheck, type OrderPlaced, type OrderType, type PaymentMethod, type PublicStore, type PublicTable } from "@/lib/api-commerce";
import type { CardHours } from "./MenuPage";
import { pickupSlots, ticketLabel } from "@/lib/commerce/venue";
import { keyOf, orderItems, setQty, removeLine, toMinor, totals, type Cart } from "@/lib/commerce/cart";
import { cartHasPaidDigital, cartIsDigitalOnly, cartNeedsEmail } from "@/lib/commerce/digital";
import { orderLineText, whatsappLink } from "@/lib/commerce/whatsapp";
import { optionsSummary } from "@/lib/commerce/product-options";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import type { EventSource } from "@/lib/types";

interface Props {
  code: string;
  source: EventSource | null;
  sellerName: string;
  /** The seller's WhatsApp link (from the card's WhatsApp button), when the card has one. */
  whatsapp?: string | null;
  cart: Cart;
  onCart: (cart: Cart) => void;
  /** The order was accepted: the basket is emptied. */
  onPlaced: () => void;
  onClose: () => void;
  /** The owner's preview: the form works, but nothing is sent. */
  preview?: boolean;
  /** Restaurant mode: the table of the QR code the guest scanned (with its code for the order), and the card's opening hours. */
  table?: { code: string; info: PublicTable } | null;
  hours?: CardHours | null;
}

const METHODS: { id: PaymentMethod; on: boolean }[] = [
  { id: "cod", on: true },
  { id: "whatsapp", on: true },
  { id: "card_later", on: false },
];

export function CheckoutDialog({ code, source, sellerName, whatsapp, cart, onCart, onPlaced, onClose, preview, table, hours }: Props) {
  const { t, money, number } = useI18n();
  const [form, setForm] = useState({ name: "", phone: "", email: "", address: "", note: "", website_url: "" });
  const [method, setMethod] = useState<PaymentMethod>("cod");
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [placed, setPlaced] = useState<OrderPlaced | null>(null);
  const [waUrl, setWaUrl] = useState<string | null>(null);
  const [previewDone, setPreviewDone] = useState(false);
  const [placedKinds, setPlacedKinds] = useState({ free: false, paid: false });
  const opened = useRef(Date.now());
  const sum = totals(cart);
  // The shop's delivery fee, minimum order, note and closed switch. The server enforces them again; this only tells the buyer first.
  const [store, setStore] = useState<PublicStore | null>(null);
  useEffect(() => {
    let alive = true;
    publicCommerce.storeInfo(code).then((s) => alive && setStore(s)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [code]);
  // Digital goods and memberships are not delivered: a basket of only those has no address and no delivery fee.
  const digitalOnly = cartIsDigitalOnly(cart.lines);
  const needsEmail = cartNeedsEmail(cart.lines);
  // A restaurant or cafe: the guest picks dine-in (only with a table), pickup or delivery, as far as the venue offers them.
  const venue = store?.venue ?? null;
  const [chosenType, setChosenType] = useState<OrderType | null>(null);
  const [pickupTime, setPickupTime] = useState("");
  const types: OrderType[] = venue
    ? [
        ...(table && table.info.ordering && venue.dine_in_enabled && venue.table_ordering ? (["dine_in"] as const) : []),
        ...(venue.pickup_enabled ? (["pickup"] as const) : []),
        ...(venue.delivery_enabled && !digitalOnly ? (["delivery"] as const) : []),
      ]
    : [];
  const type: OrderType = !venue ? "delivery" : chosenType && types.includes(chosenType) ? chosenType : types[0] ?? "delivery";
  const dine = type === "dine_in";
  const pickup = type === "pickup";
  const shipping = venue ? type === "delivery" && !digitalOnly : !store?.pickup_only && !digitalOnly;
  const feeMinor = store && shipping ? toMinor(store.delivery_fee) ?? 0 : 0;
  const minMinor = store && !dine ? toMinor(store.min_order) ?? 0 : 0;
  const slots = pickup && hours ? pickupSlots(hours.days, hours.timezone, new Date(), venue?.prep_time_minutes ?? 0) : [];
  // A discount code the buyer applied. The server works the discount out again when the order is placed.
  const [codeText, setCodeText] = useState("");
  const [applied, setApplied] = useState<DiscountCheck | null>(null);
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeError, setCodeError] = useState("");
  // Loyalty points: the buyer checks their balance by phone, then may spend one reward (never together with a code).
  const [marketing, setMarketing] = useState(false);
  const [loyalty, setLoyalty] = useState<LoyaltyCheck | null>(null);
  const [pointsOn, setPointsOn] = useState(false);
  const [pointsBusy, setPointsBusy] = useState(false);
  const [pointsError, setPointsError] = useState("");
  const [basketMsg, setBasketMsg] = useState("");
  const [basketBusy, setBasketBusy] = useState(false);
  const codeMinor = applied ? Math.min(toMinor(applied.discount) ?? 0, sum.minor) : 0;
  const pointsMinor = pointsOn && loyalty ? Math.min(toMinor(loyalty.reward_value) ?? 0, sum.minor) : 0;
  const discountMinor = codeMinor + pointsMinor;
  const grand = sum.minor - discountMinor + feeMinor;
  const basketKey = JSON.stringify(orderItems(cart));
  const appliedCode = applied?.code ?? "";

  async function applyPoints() {
    if (!phoneOk(form.phone)) return setPointsError(t("commerce.errPhone"));
    setPointsBusy(true);
    setPointsError("");
    try {
      const r = await publicCommerce.loyaltyCheck(code, form.phone.trim(), opened.current, form.website_url);
      setLoyalty(r);
      if (r.can_redeem) setPointsOn(true);
      else setPointsError(t("commerce.pointsNotEnough", { balance: number(r.balance), need: number(r.reward_points) }));
    } catch (err) {
      setPointsError(apiErrorText(err, t, "commerce.sendFailed"));
    } finally {
      setPointsBusy(false);
    }
  }

  async function mailBasket() {
    if (!emailOk(form.email) || cart.lines.length === 0) return setBasketMsg(t("card.errEmail"));
    if (preview) return setBasketMsg(t("commerce.basketSaved"));
    setBasketBusy(true);
    try {
      await publicCommerce.saveBasket(code, { email: form.email.trim(), items: orderItems(cart), consent: true, opened_at: opened.current, website_url: form.website_url });
      setBasketMsg(t("commerce.basketSaved"));
    } catch (err) {
      setBasketMsg(apiErrorText(err, t, "commerce.sendFailed"));
    } finally {
      setBasketBusy(false);
    }
  }

  async function applyCode(text: string) {
    const typed = text.trim();
    if (!typed) return;
    setCodeBusy(true);
    setCodeError("");
    try {
      setApplied(await publicCommerce.checkDiscount(code, typed, orderItems(cart)));
    } catch (err) {
      setApplied(null);
      setCodeError(apiErrorText(err, t, "commerce.sendFailed"));
    } finally {
      setCodeBusy(false);
    }
  }
  // The basket changed after the code was applied: ask again, so the discount shown is the one the order will get.
  useEffect(() => {
    if (appliedCode && cart.lines.length > 0) void applyCode(appliedCode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [basketKey]);
  const venueClosed = !!venue && venue.enforce_hours && venue.open_now === false && (dine || pickup);
  const shopProblem = !store ? null : store.closed ? (store.closed_message || t("commerce.shopClosed")) : venueClosed ? t("commerce.vnClosedNow") : minMinor > 0 && sum.minor < minMinor
    ? t("commerce.belowMin", { more: money(minMinor - sum.minor, sum.currency), min: money(minMinor, sum.currency) }) : null;
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  function problem(): string | null {
    if (cart.lines.length === 0) return t("commerce.basketEmpty");
    if (shopProblem) return shopProblem;
    if (!dine && !form.name.trim()) return t("card.errName");
    if ((!dine || form.phone.trim()) && !phoneOk(form.phone)) return t("commerce.errPhone");
    if (pickup && pickupTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(pickupTime)) return t("commerce.vnPickupBad");
    if ((needsEmail || form.email.trim()) && !emailOk(form.email)) return t("card.errEmail");
    if (!consent) return t("card.errConsent");
    return null;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const stop = problem();
    if (stop) return setError(stop);
    if (preview) return setPreviewDone(true);
    setBusy(true);
    setError("");
    try {
      const done = await publicCommerce.placeOrder(code, {
        items: orderItems(cart),
        name: form.name.trim(),
        phone: form.phone.trim(),
        email: form.email.trim() || undefined,
        address: shipping ? form.address.trim() || undefined : undefined,
        note: form.note.trim() || undefined,
        payment_method: dine ? "cod" : method,
        ...(venue ? { order_type: type, table: dine ? table?.code : undefined, pickup_time: pickup ? pickupTime || undefined : undefined } : {}),
        discount_code: applied?.code,
        use_points: pointsOn || undefined,
        marketing_ok: marketing || undefined,
        consent: true,
        opened_at: opened.current,
        source,
        website_url: form.website_url,
      });
      const sumNow = totals(cart);
      const money1 = (minor: number) => money(minor, sumNow.currency);
      setWaUrl(dine ? null : whatsappLink(whatsapp, t("commerce.waMessage", {
        name: sellerName, number: done.number, items: cart.lines.map((l) => orderLineText(l, money1)).join("\n"),
        delivery: (codeMinor > 0 && applied ? t("commerce.waDiscount", { code: applied.code, amount: money1(codeMinor) }) : "")
          + (feeMinor > 0 ? t("commerce.waDelivery", { fee: money1(feeMinor) }) : ""),
        total: money1(sumNow.minor - discountMinor + feeMinor), buyer: form.name.trim(), phone: form.phone.trim(),
      })));
      setPlacedKinds({ free: cart.lines.some((l) => l.kind === "free_download"), paid: cartHasPaidDigital(cart.lines) });
      setPlaced(done);
      onPlaced();
    } catch (err) {
      setError(apiErrorText(err, t, "commerce.sendFailed"));
      setBusy(false);
    }
  }

  if (previewDone) {
    return (
      <Finished title={t("commerce.previewTitle")} onClose={onClose}>
        <p>{t("commerce.previewOrderText")}</p>
      </Finished>
    );
  }

  if (placed) {
    return (
      <Finished title={t("commerce.placedTitle")} onClose={onClose}>
        {placed.ticket_number ? <p className={c.ticket} data-ticket>{t("commerce.vnTicket", { n: ticketLabel(placed.ticket_number) })}</p> : null}
        {placed.order_type === "dine_in" && placed.table_name ? <p data-placed-table>{t("commerce.vnPlacedTable", { table: placed.table_name })}</p> : null}
        {venue && venue.prep_time_minutes > 0 && placed.order_type !== "delivery" && <p data-placed-prep>{t("commerce.mnPrep", { n: number(venue.prep_time_minutes) })}</p>}
        <p>{t("commerce.placedText", { number: placed.number, name: sellerName })}</p>
        {placedKinds.free && <p data-placed-free>{t("commerce.dgPlacedFree")}</p>}
        {placedKinds.paid && <p data-placed-digital>{t("commerce.dgNotePaid")}</p>}
        {waUrl && (
          <>
            <p>{t("commerce.waHint", { name: sellerName })}</p>
            <a className="btn" href={waUrl} target="_blank" rel="noopener noreferrer" data-testid="wa-send">{t("commerce.waSend")}</a>
          </>
        )}
        <Link className="btn ghost" href={`/order/${encodeURIComponent(placed.number)}${form.phone.trim() ? `?phone=${encodeURIComponent(form.phone.trim())}` : ""}`}>{t("commerce.trackOrder")}</Link>
      </Finished>
    );
  }

  return (
    <Sheet id="checkout-title" title={t("commerce.checkoutTitle")} onClose={onClose} onSubmit={submit}>
      {venue && types.length > 1 && (
        <fieldset className={c.pays} data-order-types>
          <legend>{t("commerce.vnHow")}</legend>
          {types.map((ty) => (
            <label key={ty} className={c.pay} data-on={type === ty}>
              <input type="radio" name="order-type" value={ty} checked={type === ty} onChange={() => setChosenType(ty)} />
              {t(ty === "dine_in" ? "commerce.vnTypeDine" : ty === "pickup" ? "commerce.vnTypePickup" : "commerce.vnTypeDelivery")}
            </label>
          ))}
        </fieldset>
      )}
      {dine && table && <p className="hint" data-table-line>{t("commerce.vnAtTable", { table: table.info.name })}</p>}
      {venue && venue.prep_time_minutes > 0 && !shipping && <p className="hint" data-prep-line>{t("commerce.mnPrep", { n: number(venue.prep_time_minutes) })}</p>}
      {cart.lines.length === 0 ? (
        <p>{t("commerce.basketEmpty")}</p>
      ) : (
        <>
          <ul className={c.lines}>
            {cart.lines.map((l) => (
              <li key={keyOf(l)} className={c.line}>
                <span className={c.thumb} aria-hidden="true">{l.image_url ? <img src={l.image_url} alt="" /> : <Icon name="gem" size="s" />}</span>
                <span className={c.lineName}>
                  <b dir="auto">{l.title}</b>
                  {l.options && <small dir="auto">{optionsSummary(l.options)}</small>}
                  <small>{money(l.minor, l.currency)}</small>
                </span>
                <span className={c.qty}>
                  <button type="button" aria-label={t("commerce.lessOf", { title: l.title })} onClick={() => onCart(setQty(cart, keyOf(l), l.qty - 1))}>−</button>
                  <span aria-live="polite">{number(l.qty)}</span>
                  <button type="button" aria-label={t("commerce.moreOf", { title: l.title })} onClick={() => onCart(setQty(cart, keyOf(l), l.qty + 1))}>+</button>
                  <button type="button" aria-label={t("commerce.removeOf", { title: l.title })} onClick={() => onCart(removeLine(cart, keyOf(l)))}><Icon name="trash" size="s" /></button>
                </span>
              </li>
            ))}
          </ul>
          {store && (
            <>
              <div className={c.sum}><span>{t("commerce.subtotal")}</span><b>{money(sum.minor, sum.currency)}</b></div>
              {shipping && <div className={c.sum}><span>{t("commerce.deliveryFee")}</span><b>{feeMinor > 0 ? money(feeMinor, sum.currency) : t("commerce.deliveryFree")}</b></div>}
            </>
          )}
          {codeMinor > 0 && applied && (
            <div className={c.sum} data-discount-line><span dir="auto">{t("commerce.discountLine", { code: applied.code })}</span><b>{"−"}{money(codeMinor, sum.currency)}</b></div>
          )}
          {pointsMinor > 0 && loyalty && (
            <div className={c.sum} data-points-line><span>{t("commerce.pointsLine", { points: number(loyalty.reward_points) })}</span><b>{"−"}{money(pointsMinor, sum.currency)}</b></div>
          )}
          <div className={c.sum}><span>{t("commerce.total")}</span><b>{money(grand, sum.currency)}</b></div>
          <div className={c.codeRow} data-discount-field>
            <label>
              <span>{t("commerce.discountLabel")}</span>
              <input className="ltr" value={codeText} maxLength={20} autoCapitalize="characters" autoComplete="off" disabled={!!applied || codeBusy || pointsOn}
                onChange={(e) => setCodeText(e.target.value.replace(/[^A-Za-z0-9]/g, ""))}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void applyCode(codeText); } }} />
            </label>
            {applied ? (
              <button type="button" className="btn ghost" onClick={() => { setApplied(null); setCodeText(""); }}>{t("commerce.discountRemove")}</button>
            ) : (
              <button type="button" className="btn ghost" disabled={codeBusy || !codeText.trim() || pointsOn} onClick={() => void applyCode(codeText)}>{codeBusy ? t("commerce.discountChecking") : t("commerce.discountApply")}</button>
            )}
          </div>
          {codeError && <p className={c.error} role="alert" data-discount-error>{codeError}</p>}
          {applied && <p className="hint" data-discount-ok>{t("commerce.discountApplied", { code: applied.code })}</p>}
          {store?.loyalty && (
            <div className={c.codeRow} data-points-field>
              {pointsOn && loyalty ? (
                <>
                  <p className="hint" data-points-ok>{t("commerce.pointsApplied", { balance: number(loyalty.balance), points: number(loyalty.reward_points) })}</p>
                  <button type="button" className="btn ghost" onClick={() => setPointsOn(false)}>{t("commerce.pointsRemove")}</button>
                </>
              ) : (
                <button type="button" className="btn ghost" disabled={pointsBusy || !!applied} onClick={() => void applyPoints()}>{pointsBusy ? t("commerce.discountChecking") : t("commerce.pointsUse")}</button>
              )}
            </div>
          )}
          {pointsError && <p className={c.error} role="alert" data-points-error>{pointsError}</p>}
          {cartHasPaidDigital(cart.lines) && <p className="hint" data-digital-checkout-note>{t("commerce.dgNotePaid")}</p>}
          {cart.lines.some((l) => l.kind === "free_download") && <p className="hint" data-free-checkout-note>{t("commerce.dgNoteFree")}</p>}
          {!venue && store?.pickup_only && !digitalOnly && <p className="hint" data-pickup-note>{t("commerce.pickupOnlyNote")}</p>}
          {store && minMinor > 0 && <p className="hint" data-min-note>{t("commerce.minOrderNote", { min: money(minMinor, sum.currency) })}</p>}
          {store?.note && <p className="hint" dir="auto" data-store-note>{store.note}</p>}
        </>
      )}

      <label>
        <span>{dine ? t("commerce.vnNameOptional") : <>{t("card.formName")}<span aria-hidden="true"> *</span></>}</span>
        <input value={form.name} onChange={set("name")} autoComplete="name" required={!dine} />
      </label>
      <div className="two">
        <label>
          <span>{dine ? t("commerce.vnPhoneOptional") : <>{t("commerce.phoneLabel")}<span aria-hidden="true"> *</span></>}</span>
          <input className="ltr" type="tel" inputMode="tel" value={form.phone} onChange={(e) => { set("phone")(e); setPointsOn(false); setLoyalty(null); }} autoComplete="tel" required={!dine} />
        </label>
        <label>
          <span>{needsEmail ? t("commerce.emailRequiredLabel") : t("commerce.emailLabel")}{needsEmail && <span aria-hidden="true"> *</span>}</span>
          <input className="ltr" type="email" value={form.email} onChange={set("email")} autoComplete="email" required={needsEmail} />
        </label>
      </div>
      {cart.lines.length > 0 && emailOk(form.email) && (
        <div data-basket-save>
          <button type="button" className="btn ghost sm" disabled={basketBusy} onClick={() => void mailBasket()}>{t("commerce.basketMail")}</button>
          <p className="hint">{basketMsg || t("commerce.basketMailHint")}</p>
        </div>
      )}
      {pickup && (
        <label>
          <span>{t("commerce.vnPickupTime")}</span>
          {slots.length > 0 ? (
            <select value={pickupTime} onChange={(e) => setPickupTime(e.target.value)} data-pickup-time>
              <option value="">{t("commerce.vnAsap")}</option>
              {slots.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          ) : (
            <input className="ltr" type="time" value={pickupTime} onChange={(e) => setPickupTime(e.target.value)} data-pickup-time />
          )}
          <span className="hint">{t("commerce.vnPickupHint")}</span>
        </label>
      )}
      {shipping && (
        <label>
          <span>{t("commerce.addressLabel")}</span>
          <textarea dir="auto" rows={2} maxLength={300} value={form.address} onChange={set("address")} autoComplete="street-address" />
        </label>
      )}
      <label>
        <span>{dine ? t("commerce.vnNoteDine") : t("commerce.noteLabel")}</span>
        <textarea dir="auto" rows={2} maxLength={500} value={form.note} onChange={set("note")} />
      </label>

      {dine ? <p className="hint" data-pay-at-table>{t("commerce.vnPayAtTable")}</p> : (
      <fieldset className={c.pays}>
        <legend>{t("commerce.payHead")}</legend>
        {METHODS.map((m) => (
          <label key={m.id} className={c.pay} data-on={method === m.id} aria-disabled={!m.on}>
            <input type="radio" name="pay" value={m.id} checked={method === m.id} disabled={!m.on} onChange={() => setMethod(m.id)} />
            {t(m.id === "cod" ? "commerce.payCod" : m.id === "whatsapp" ? "commerce.payWhatsapp" : "commerce.payCard")}
          </label>
        ))}
      </fieldset>
      )}

      <Honeypot value={form.website_url} onChange={(v) => setForm((f) => ({ ...f, website_url: v }))} />
      <label className={c.pay} htmlFor="order-offers" data-offers>
        <input id="order-offers" type="checkbox" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} />
        {t("commerce.offersConsent", { name: sellerName })}
      </label>
      <ConsentLine id="order-consent" text={t("commerce.consent", { name: sellerName })} checked={consent} onChange={setConsent} />
      {shopProblem && <p className={c.error} role="alert" data-shop-problem>{shopProblem}</p>}
      {error && error !== shopProblem && <p className={c.error} role="alert">{error}</p>}
      <button type="submit" className="btn" disabled={busy || cart.lines.length === 0 || !!shopProblem}>{busy ? t("commerce.sending") : t("commerce.placeOrder", { total: money(grand, sum.currency) })}</button>
      <button type="button" className="btn ghost" onClick={onClose}>{t("commerce.keepShopping")}</button>
    </Sheet>
  );
}
