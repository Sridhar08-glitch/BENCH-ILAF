"use client";

// "Rate your order": shown on the status page once an order was delivered. Stars for the order, a few words and, if the buyer wants,
// stars for each item. The buyer's first name is shown with the review; the server allows one review per order, changeable for 7 days.
import { useRef, useState, type FormEvent } from "react";
import s from "./order.module.css";
import { Honeypot } from "../../c/[code]/CommerceShell";
import { Stars } from "@/components/commerce/Stars";
import { publicCommerce, type OrderStatusView } from "@/lib/api-commerce";
import { draftOf, draftProblem, MAX_TEXT, MAX_TITLE, ratableProducts, reviewBody, type BuyerReview } from "@/lib/commerce/reviews";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";

function StarPicker({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  const { t } = useI18n();
  return (
    <div className={s.picker} role="radiogroup" aria-label={label}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={t("commerce.rvStarsOf", { n: String(n) })} data-on={n <= value} onClick={() => onChange(n)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6 6.6.8-4.9 4.5 1.3 6.5L12 17l-5.9 3.3 1.3-6.5L2.5 9.3l6.6-.8z" /></svg>
        </button>
      ))}
    </div>
  );
}

export function ReviewForm({ order, number, phone, onSaved }: { order: OrderStatusView; number: string; phone: string; onSaved: (r: BuyerReview) => void }) {
  const { t } = useI18n();
  const review = order.review ?? null;
  const [draft, setDraft] = useState(() => draftOf(review));
  const [spam, setSpam] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const opened = useRef(Date.now());
  const products = ratableProducts(order.items);

  if (review && !review.can_edit) {
    return (
      <section className={s.review} data-review-done>
        <h2>{t("commerce.rvYours")}</h2>
        <Stars value={review.rating} label={t("commerce.rvStarsOf", { n: String(review.rating) })} big />
        {review.title && <b dir="auto">{review.title}</b>}
        {review.text && <p dir="auto">{review.text}</p>}
        {review.owner_reply && <p className={s.reply} dir="auto"><small>{t("commerce.rvSellerReplied")}</small>{review.owner_reply}</p>}
      </section>
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const problem = draftProblem(draft);
    if (problem) return setError(t(problem === "rvNeedRating" ? "commerce.rvNeedRating" : "commerce.rvTooLong"));
    setBusy(true);
    setError("");
    try {
      const res = await publicCommerce.rateOrder(number, reviewBody(draft, phone, opened.current, spam));
      setSaved(true);
      onSaved(res.review);
    } catch (err) {
      setError(apiErrorText(err, t, "commerce.rvFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className={s.review} onSubmit={submit} noValidate data-review-form>
      <h2>{review ? t("commerce.rvEditTitle") : t("commerce.rvRateTitle")}</h2>
      <p className={s.sub}>{t("commerce.rvLead")}</p>
      <StarPicker value={draft.rating} onChange={(n) => setDraft((d) => ({ ...d, rating: n }))} label={t("commerce.rvYourRating")} />
      <label>
        <span>{t("commerce.rvTitleLabel")}</span>
        <input value={draft.title} maxLength={MAX_TITLE} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))} dir="auto" />
      </label>
      <label>
        <span>{t("commerce.rvTextLabel")}</span>
        <textarea rows={3} value={draft.text} maxLength={MAX_TEXT} onChange={(e) => setDraft((d) => ({ ...d, text: e.target.value }))} dir="auto" />
      </label>
      {products.length > 0 && (
        <fieldset className={s.items}>
          <legend>{t("commerce.rvItems")}</legend>
          {products.map((p) => (
            <div key={p.product_id} className={s.itemRate}>
              <span dir="auto">{p.title}</span>
              <StarPicker value={draft.products[p.product_id] ?? 0} onChange={(n) => setDraft((d) => ({ ...d, products: { ...d.products, [p.product_id]: n } }))} label={p.title} />
            </div>
          ))}
        </fieldset>
      )}
      <Honeypot value={spam} onChange={setSpam} />
      {error && <p className={s.error} role="alert">{error}</p>}
      {saved && <p className={s.thanks} role="status">{t("commerce.rvThanks")}</p>}
      <button type="submit" className="btn" disabled={busy}>{busy ? t("commerce.sending") : review ? t("commerce.rvUpdate") : t("commerce.rvSubmit")}</button>
      <p className={s.fine}>{t("commerce.rvNote")}</p>
    </form>
  );
}
