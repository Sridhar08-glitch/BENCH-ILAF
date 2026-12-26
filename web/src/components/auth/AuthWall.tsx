// A slow wall of real card designs in three columns that drift up and down. Decoration only: hidden from screen readers.
import { DESIGNS, IMG_SM, designImage } from "@/lib/landing/designs";
import styles from "./AuthShell.module.css";

function Column({ tops, up }: { tops: number[]; up?: boolean }) {
  return (
    <div className={`${styles.wallCol} ${up ? styles.wallUp : ""}`}>
      {[...tops, ...tops].map((top, i) => (
        <img key={`${top}-${i}`} src={designImage(top, "sm")} alt="" width={IMG_SM.width} height={IMG_SM.height} loading="lazy" decoding="async" />
      ))}
    </div>
  );
}

export function AuthWall() {
  const tops = DESIGNS.map((d) => d.top);
  const cols = [0, 1, 2].map((c) => tops.filter((_, i) => i % 3 === c).slice(0, 8));
  return (
    <div className={styles.wall} aria-hidden="true">
      <div className={styles.wallTilt}>
        <Column tops={cols[0]} />
        <Column tops={cols[1]} up />
        <Column tops={cols[2]} />
      </div>
    </div>
  );
}
