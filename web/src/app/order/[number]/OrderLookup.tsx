"use client";

// Where is my order? The buyer proves it is theirs with the phone number they gave when ordering.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import s from "./order.module.css";
import { phoneOk } from "../../c/[code]/CommerceShell";
import { BrandDots } from "@/components/app/BrandDots";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { Logo } from "@/components/Logo";
import { publicCommerce, type OrderStatus, type OrderStatusView } from "@/lib/api-commerce";
import { ApiError } from "@/lib/api";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { ORDER_STATUS_NAME as STATUS_NAME, PAYMENT_NAME as PAY_NAME } from "@/lib/commerce/names";
import { lineOptions } from "@/lib/commerce/orders";
import { progressPct } from "@/lib/commerce/orderProgress";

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
  const { t, money, date } = useI18n();
  const [phone, setPhone] = useState(initialPhone);
  const [order, setOrder] = useState<OrderStatusView | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const look = useCallback(
    async (p: string) => {
      setBusy(true);
      setError("");
      try {
        setOrder(await publicCommerce.orderStatus(number, p.trim()));
      } catch (e) {
        setOrder(null);
        setError(e instanceof ApiError && e.status === 404 ? t("commerce.statusNotFound") : apiErrorText(e, t, "commerce.statusFailed"));
      } finally {
        setBusy(false);
      }
    },
    [number, t],
  );

  // A link from the thank-you screen carries the phone: show the order straight away.
  useEffect(() => {
    if (phoneOk(initialPhone)) void look(initialPhone);
  }, [initialPhone, look]);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!phoneOk(phone)) return setError(t("commerce.errPhone"));
    void look(phone);
  }

  const at = order ? STEPS.indexOf(order.status) : -1;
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
              <span className={s.badge} data-tone={order.status === "cancelled" ? "bad" : order.status === "delivered" ? "good" : undefined}>{t(STATUS_NAME[order.status])}</span>
              {order.status !== "cancelled" && (
                <div className={s.track} style={{ "--w": `${progressPct(at, STEPS.length)}%` } as React.CSSProperties}>
                  <div className={s.rail} aria-hidden="true">
                    <i className={s.fill} />
                    <span className={s.truck}><TruckIcon /></span>
                  </div>
                  <ol className={s.steps} aria-label={t("commerce.statusSteps")}>
                    {STEPS.map((st, i) => (
                      <li key={st} data-done={i < at} data-now={i === at} aria-current={i === at ? "step" : undefined}>{t(STATUS_NAME[st])}</li>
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
              <div className={s.sum}><span>{t("commerce.total")}</span><b>{money(Math.round(Number(order.total) * 100), order.currency)}</b></div>
              <div className={s.pay}>
                <span>{t("commerce.statusPayment", { status: t(PAY_NAME[order.payment_status] ?? PAY_NAME.unpaid) })}</span>
                {order.pay_url && order.payment_status === "unpaid" && <a className="btn sm" href={order.pay_url} rel="noopener noreferrer">{t("commerce.payNow")}</a>}
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
