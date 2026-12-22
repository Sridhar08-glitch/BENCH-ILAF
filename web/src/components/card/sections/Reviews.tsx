import { Stars } from "@/components/commerce/Stars";
import { averageText, type PublicReviews } from "@/lib/commerce/reviews";
import { SectionHead } from "./Head";
import type { SectionContext } from "./types";
import s from "./sections.module.css";

/** What buyers say: the shop's average and its latest visible reviews with the buyer's first name, the stars, the words and the
 *  seller's reply. Drawn on the server; nothing is drawn when there are no reviews or the reviews could not be loaded. */
export function Reviews({ data, ctx }: { data: PublicReviews | null; ctx: SectionContext }) {
  if (!data || data.reviews.length === 0 || data.rating.count < 1) return null;
  const { t } = ctx;
  const avg = averageText(data.rating);
  return (
    <div className={s.list} data-reviews>
      <section className={s.sec} data-section="reviews">
        <SectionHead
          title={t("commerce.rvPublicTitle")}
          big
          right={
            <span className={s.count}>
              <Stars value={data.rating.average} label={t("commerce.rvAria", { avg, n: String(data.rating.count) })} />
              <b>{avg}</b>
              <span>({data.rating.count})</span>
            </span>
          }
        />
        <ul className={s.rvList}>
          {data.reviews.map((r) => (
            <li key={r.id} className={`${s.panel} ${s.rvItem}`} data-review>
              <div className={s.rvTop}>
                <Stars value={r.rating} label={t("commerce.rvStarsOf", { n: String(r.rating) })} />
                <b dir="auto">{r.name}</b>
                <small>{t("commerce.rvVerified")}</small>
              </div>
              {r.title && <b className={s.rvHead} dir="auto">{r.title}</b>}
              {r.text && <p className={s.rvText} dir="auto">{r.text}</p>}
              {r.owner_reply && (
                <div className={s.rvReply}>
                  <small>{t("commerce.rvReplyFrom", { name: ctx.name })}</small>
                  <p dir="auto">{r.owner_reply}</p>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
