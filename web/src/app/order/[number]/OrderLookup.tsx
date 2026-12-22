"use client";

// Where is my order? The buyer proves it is theirs with the phone number they gave when ordering.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import s from "./order.module.css";
import { phoneOk } from "../../c/[code]/CommerceShell";
import { Receipt } from "@/components/commerce/Receipt";
import receiptStyle from "@/components/commerce/receipt.module.css";
import { fromStatus } from "@/lib/commerce/receipt";
import { BrandDots } from "@/components/app/BrandDots";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { Logo } from "@/components/Logo";
import { orderDownloadUrl, publicCommerce, type OrderStatus, type OrderStatusView } from "@/lib/api-commerce";
import { GRANT_STATE_NAME, fileSize } from "@/lib/commerce/digital";
import { ApiError } from "@/lib/api";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { ORDER_STATUS_NAME as STATUS_NAME, PAYMENT_NAME as PAY_NAME } from "@/lib/commerce/names";
import { lineOptions } from "@/lib/commerce/orders";
import { progressPct } from "@/lib/commerce/orderProgress";
import { RESTAURANT_STATUS, ticketLabel } from "@/lib/commerce/venue";
import { ReviewForm } from "./ReviewForm";

const STEPS: OrderStatus[] = ["new", "confirmed", "ready", "delivered"];

function TruckIcon() {
  return (
    <svg viewBox="0 0 34 22" fill="none" aria-hidden="true">
      <rect x="1" y="3" width="20" height="13" rx="2.5" fill="currentColor" />
      <path d="M21 7h6l5 5v4H21z" fill="currentColor" opacity=".8" />
      <circle cx="8" cy="18" r="3" fill="var(--surface)" stroke="currentColor" strokeWidth="2" />
      <circle cx="26" cy="18" r="3" fill="var(--surface)" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

export function OrderLookup({ number, initialPhone }: { number: string; initialPhone: string }) {
  const { t, money, date, number: fmt } = useI18n();
  const [phone, setPhone] = useState(initialPhone);
  const [order, setOrder] = useState<OrderStatusView | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState(false);

  const look = useCallback(
    async (p: string, quiet = false) => {
      setBusy(true);
      setError("");
      try {
        setOrder(await publicCommerce.orderStatus(number, p.trim()));
      } catch (e) {
        setOrder(null);
        if (!quiet) setError(e instanceof ApiError && e.status === 404 ? t("commerce.statusNotFound") : apiErrorText(e, t, "commerce.statusFailed"));
      } finally {
        setBusy(false);
      }
    },
    [number, t],
  );

  // A link from the thank-you screen carries the phone: show the order straight away.
  // An order at a restaurant table may have no phone: it opens by its number alone (a quiet try; the phone form follows when it is refused).
  useEffect(() => {
    if (phoneOk(initialPhone)) void look(initialPhone);
    else void look("", true);
  }, [initialPhone, look]);

  // A restaurant ticket follows the kitchen: ask again every 10 seconds while the page is in view and the order is not finished.
  const live = !!order?.restaurant && order.status !== "delivered" && order.status !== "cancelled";
  useEffect(() => {
    if (!live) return;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      publicCommerce.orderStatus(number, phone.trim()).then(setOrder).catch(() => undefined);
    }, 10_000);
    return () => window.clearInterval(id);
  }, [live, number, phone]);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!phoneOk(phone)) return setError(t("commerce.errPhone"));
    void look(phone);
  }

  const at = order ? STEPS.indexOf(order.status) : -1;
  // A restaurant ticket at a table or for pickup speaks of received, preparing, ready and served.
  const words = order?.restaurant && (order.order_type === "dine_in" || order.order_type === "pickup") ? RESTAURANT_STATUS : STATUS_NAME;
  const waiting = !!order && order.restaurant && (order.status === "new" || order.status === "confirmed") && (order.prep_time_minutes ?? 0) > 0 && order.order_type !== "delivery";
  if (order && receipt) {
    return (
      <div className={s.page}>
        <main className={s.main}>
          <div style={{ width: "min(720px, 100%)" }}>
          <div className={receiptStyle.bar}>
            <button type="button" className="btn ghost" onClick={() => setReceipt(false)}>{t("common.back")}</button>
            <button type="button" className="btn" onClick={() => window.print()}>{t("commerce.receiptPrint")}</button>
          </div>
          <Receipt r={fromStatus(order, phone.trim())} />
          </div>
        </main>
      </div>
    );
  }
  return (
    <div className={s.page}>
      <header className={s.top}>
        <Logo />
        <LanguageSwitcher />
      </header>
      <main className={s.main}>
        <div className={s.card}>
          <div className={s.head}>
            <h1><BrandDots size="m" />{t("commerce.orderNumber", { number })}</h1>
            {order && <p className={s.sub}>{t("commerce.statusFrom", { name: order.card_name, date: date(order.created_at) })}</p>}
          </div>
          {!order && (
            <form onSubmit={submit} noValidate className={s.form}>
              <p className={s.sub}>{t("commerce.statusLead")}</p>
              <label>
                <span>{t("commerce.phoneLabel")}</span>
                <input className="ltr" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" aria-invalid={!!error} />
              </label>
              {error && <p className={s.error} role="alert">{error}</p>}
              <button type="submit" className="btn" disabled={busy}>{busy ? t("commerce.sending") : t("commerce.statusLookup")}</button>
            </form>
          )}
          {order && (
            <>
              {order.restaurant && order.ticket_number ? (
                <div className={s.ticket} data-ticket>
                  <small>{t("commerce.vnTicketLabel")}</small>
                  <b>{ticketLabel(order.ticket_number)}</b>
                  <span>{order.order_type === "dine_in" ? t("commerce.vnAtTable", { table: order.table_name ?? "" }) : order.order_type === "pickup" ? t("commerce.vnPickupAt", { time: order.pickup_time || t("commerce.vnAsap") }) : t("commerce.vnTypeDelivery")}</span>
                </div>
              ) : null}
              <span className={s.badge} aria-live="polite" data-tone={order.status === "cancelled" ? "bad" : order.status === "delivered" ? "good" : undefined}>{t(words[order.status])}</span>
              {waiting && <p className={s.sub} data-prep>{t("commerce.mnPrep", { n: fmt(order.prep_time_minutes ?? 0) })}</p>}
              {order.status !== "cancelled" && (
                <div className={s.track} style={{ "--w": `${progressPct(at, STEPS.length)}%` } as React.CSSProperties}>
                  <div className={s.rail} aria-hidden="true">
                    <i className={s.fill} />
                    <span className={s.truck}><TruckIcon /></span>
                  </div>
                  <ol className={s.steps} aria-label={t("commerce.statusSteps")}>
                    {STEPS.map((st, i) => (
                      <li key={st} data-done={i < at} data-now={i === at} aria-current={i === at ? "step" : undefined}>{t(words[st])}</li>
                    ))}
                  </ol>
                </div>
              )}
              <ul className={s.lines}>
                {order.items.map((i, n) => (
                  <li key={`${i.product_id}-${n}`} className={s.line}>
                    <span className={s.lineName}><b dir="auto">{i.title}</b>{lineOptions(i) && <small dir="auto" data-line-options>{lineOptions(i)}</small>}<small>{i.qty} × {money(Math.round(Number(i.unit_price) * 100), i.currency)}</small></span>
                  </li>
                ))}
              </ul>
              {Number(order.discount_amount ?? 0) > 0 && (
                <div className={s.sum} data-discount-line><span dir="auto">{t("commerce.discountLine", { code: order.discount_code ?? "" })}</span><b>{"−"}{money(Math.round(Number(order.discount_amount) * 100), order.currency)}</b></div>
              )}
              {Number(order.delivery_fee ?? 0) > 0 && (
                <div className={s.sum} data-delivery-fee><span>{t("commerce.deliveryFee")}</span><b>{money(Math.round(Number(order.delivery_fee) * 100), order.currency)}</b></div>
              )}
              <div className={s.sum}><span>{t("commerce.total")}</span><b>{money(Math.round(Number(order.total) * 100), order.currency)}</b></div>
              <div className={s.pay}>
                <span>{t("commerce.statusPayment", { status: t(PAY_NAME[order.payment_status] ?? PAY_NAME.unpaid) })}</span>
                {order.pay_url && order.payment_status === "unpaid" && <a className="btn sm" href={order.pay_url} rel="noopener noreferrer">{t("commerce.payNow")}</a>}
              </div>
              {((order.downloads?.length ?? 0) > 0 || (order.waiting_digital?.length ?? 0) > 0) && (
                <div data-downloads>
                  <b>{t("commerce.dgYourDownloads")}</b>
                  <ul className={s.lines}>
                    {order.downloads?.map((g) => (
                      <li key={g.id} className={s.line} data-grant={g.state}>
                        <span className={s.lineName}>
                          <b dir="auto">{g.file_name || g.title}</b>
                          <small>{fileSize(g.file_size)} · {g.state === "ready" ? t("commerce.dgLeft", { n: fmt(g.downloads_left), date: date(g.expires_at) }) : t(GRANT_STATE_NAME[g.state])}</small>
                        </span>
                        {g.state === "ready" && <a className="btn sm" href={orderDownloadUrl(order.number, g.id, phone.trim())} rel="noopener noreferrer">{t("commerce.dgDownload")}</a>}
                      </li>
                    ))}
                  </ul>
                  {(order.waiting_digital?.length ?? 0) > 0 && <p className="hint" data-waiting-digital>{t("commerce.dgWaiting", { items: order.waiting_digital?.join(", ") ?? "" })}</p>}
                </div>
              )}
              {order.points && (order.points.earned || order.points.pending || order.points.used > 0) && (
                <div className={s.pay} data-points>
                  {order.points.used > 0 && <span>{t("commerce.pointsUsedLine", { points: fmt(order.points.used) })}</span>}
                  {order.points.earned ? <span>{t("commerce.pointsEarnedLine", { points: fmt(order.points.earned) })}</span> : order.points.pending ? <span>{t("commerce.pointsPendingLine", { points: fmt(order.points.pending) })}</span> : null}
                  <span>{t("commerce.pointsBalanceLine", { balance: fmt(order.points.balance) })}</span>
                </div>
              )}
              <button type="button" className="btn ghost sm" onClick={() => setReceipt(true)} data-print-receipt>{t("commerce.receiptPrint")}</button>
              {order.status === "delivered" && <ReviewForm order={order} number={number} phone={phone.trim()} onSaved={(review) => setOrder((o) => (o ? { ...o, review } : o))} />}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
