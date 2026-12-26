// Two slow rows of real card designs, moving in opposite directions. Decoration only, so it is hidden from screen readers.
import { DESIGNS, IMG_SM, designImage } from "@/lib/landing/designs";
import s from "./landing.module.css";

function Row({ tops, reverse }: { tops: number[]; reverse?: boolean }) {
  return (
    <div className={`${s.mrow} ${reverse ? s.mrowRev : ""}`}>
      {[...tops, ...tops].map((top, i) => (
        <div className={s.mc} key={`${top}-${i}`}>
          <img src={designImage(top, "sm")} alt="" width={IMG_SM.width} height={IMG_SM.height} loading="eager" decoding="async" fetchPriority="low" />
        </div>
      ))}
    </div>
  );
}

export function Marquee() {
  const tops = DESIGNS.map((d) => d.top);
  const a = tops.filter((_, i) => i % 2 === 0).slice(0, 22);
  const b = tops.filter((_, i) => i % 2 === 1).slice(0, 22);
  return (
    <div className={s.marq} aria-hidden="true">
      <Row tops={a} />
      <Row tops={b} reverse />
    </div>
  );
}
