import { averageText, filledStars, type RatingSummary } from "@/lib/commerce/reviews";
import s from "./stars.module.css";

const STAR = "M12 2.5l2.9 6 6.6.8-4.9 4.5 1.3 6.5L12 17l-5.9 3.3 1.3-6.5L2.5 9.3l6.6-.8z";

/** Five stars with `value` of them filled. The label says the rating in words for a screen reader. */
export function Stars({ value, label, big }: { value: number; label: string; big?: boolean }) {
  const full = filledStars(value);
  return (
    <span className={big ? `${s.stars} ${s.big}` : s.stars} role="img" aria-label={label}>
      {[1, 2, 3, 4, 5].map((n) => (
        <svg key={n} viewBox="0 0 24 24" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
          <path className={n <= full ? s.on : s.off} d={STAR} />
        </svg>
      ))}
    </span>
  );
}

/** Stars, the average and the count: "★★★★★ 4.6 (12)". Nothing when nobody rated. `label` is the full sentence for screen readers. */
export function RatingLine({ rating, label, count }: { rating: RatingSummary | undefined; label: string; count: string }) {
  const avg = averageText(rating);
  if (!rating || !avg) return null;
  return (
    <span className={s.line} data-rating-line>
      <Stars value={rating.average} label={label} />
      <b aria-hidden="true">{avg}</b>
      <small aria-hidden="true">({count})</small>
    </span>
  );
}
