"use client";

// A receipt that prints on one page: the shop, the order, the buyer, the lines and the sums. Used by the owner (orders/[number]/receipt)
// and by the buyer (status page). When printing, only the sheet is shown.
import s from "./receipt.module.css";
import { lineOptions } from "@/lib/commerce/orders";
import { METHOD_NAME, PAYMENT_NAME } from "@/lib/commerce/names";
import { minor, type ReceiptData } from "@/lib/commerce/receipt";
import { useI18n } from "@/lib/i18n/client";

export function Receipt({ r }: { r: ReceiptData }) {
  const { t, dir, dateTime, money, number } = useI18n();
  const m = (v: string) => money(minor(v), r.currency);
  const discount = Number(r.discount_amount) > 0;
  const fee = Number(r.delivery_fee) > 0;
  return (
    <article className={s.sheet} dir={dir} data-receipt>
      <header className={s.head}>
        <div>
          <h1 dir="auto">{r.shop}</h1>
          <p>{t("commerce.receiptTitle")}</p>
        </div>
        <div className={s.meta}>
          <b>{t("commerce.orderNumber", { number: r.number })}</b>
          <span>{dateTime(r.created_at)}</span>
        </div>
      </header>

      <section className={s.buyer}>
        <h2>{t("commerce.receiptBuyer")}</h2>
        {r.customer_name && <b dir="auto">{r.customer_name}</b>}
        {r.customer_phone && <span className="ltr">{r.customer_phone}</span>}
        {r.address && <span dir="auto">{t("commerce.receiptAddress", { address: r.address })}</span>}
      </section>

      <table className={s.lines}>
        <thead>
          <tr><th>{t("commerce.receiptItem")}</th><th className={s.num}>{t("commerce.receiptQty")}</th><th className={s.num}>{t("commerce.receiptPrice")}</th><th className={s.num}>{t("commerce.receiptAmount")}</th></tr>
        </thead>
        <tbody>
          {r.items.map((i, n) => (
            <tr key={`${i.product_id}-${n}`} data-receipt-line>
              <td dir="auto">{i.title}{lineOptions(i) && <small> · {lineOptions(i)}</small>}{i.sku && <small> · {i.sku}</small>}</td>
              <td className={s.num}>{i.qty}</td>
              <td className={s.num}>{money(minor(i.unit_price), i.currency)}</td>
              <td className={s.num}>{money(minor(i.unit_price) * i.qty, i.currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <dl className={s.sums}>
        <div><dt>{t("commerce.subtotal")}</dt><dd>{m(r.subtotal)}</dd></div>
        {discount && <div data-receipt-discount><dt dir="auto">{t("commerce.discountLine", { code: r.discount_code })}</dt><dd>{"−"}{m(r.discount_amount)}</dd></div>}
        {fee && <div data-receipt-fee><dt>{t("commerce.deliveryFee")}</dt><dd>{m(r.delivery_fee)}</dd></div>}
        <div className={s.total}><dt>{t("commerce.total")}</dt><dd>{m(r.total)}</dd></div>
      </dl>

      <p className={s.pay}>
        {t("commerce.paidBy", { method: t(METHOD_NAME[r.payment_method]) })} · {t("commerce.statusPayment", { status: t(PAYMENT_NAME[r.payment_status]) })}
      </p>
      {r.points_earned ? <p className={s.pay} data-receipt-points>{t("commerce.pointsEarnedLine", { points: number(r.points_earned) })}</p> : r.points_pending ? <p className={s.pay} data-receipt-points>{t("commerce.pointsPendingLine", { points: number(r.points_pending) })}</p> : null}
      {r.note && <p className={s.note} dir="auto">{t("contacts.quoted", { text: r.note })}</p>}
      <p className={s.thanks}>{t("commerce.receiptThanks")}</p>
    </article>
  );
}
