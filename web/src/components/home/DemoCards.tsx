"use client";

// Three real sample cards of one fictional company, drawn with the same card designs the app sells, for the
// "Grow with a Company plan" card. They only show what a team looks like: nothing is saved or sent from here.
import { useMemo } from "react";
import { Thumb } from "@/components/editor/design/Preview";
import { useI18n } from "@/lib/i18n/client";
import { SAMPLE_ITEMS } from "@/lib/brand/sample";
import { defaultDesign } from "@/lib/library";
import type { CardPageData } from "@/lib/library/types";
import s from "./home.module.css";

/** Names in both languages, each on a different Brand pages design that suits a business card. */
const TEAM = [
  { en: ["Layla Haddad", "Head of Sales"], ar: ["ليلى حداد", "رئيسة المبيعات"], top: 383 },
  { en: ["Omar Al Kuwari", "Operations Director"], ar: ["عمر الكواري", "مدير العمليات"], top: 413 },
  { en: ["Sara Al Naimi", "Marketing Lead"], ar: ["سارة النعيمي", "مسؤولة التسويق"], top: 406 },
] as const;

const WIDTH = 132;
const RATIO = 1.55;

export function DemoCards() {
  const { t, locale } = useI18n();
  const ar = locale === "ar";
  const d = useMemo(() => defaultDesign(), []);
  const cards = useMemo(
    () =>
      TEAM.map((p) => {
        const [name, title] = ar ? p.ar : p.en;
        const base: Omit<CardPageData, "design"> = {
          name, title, company: ar ? "مجموعة وردة الصحراء" : "Desert Rose Group", address: "", photoUrl: null, coverUrl: null,
          publicUrl: "https://example.com/c/sample", saveContact: true, items: SAMPLE_ITEMS, footer: false, locale: ar ? "ar" : "en",
        };
        return { base, top: p.top, key: p.en[0] };
      }),
    [ar],
  );
  return (
    <div className={s.demo} aria-hidden="true">
      <span className={s.demoChip}>{t("dash.planDemoChip")}</span>
      {cards.map((c, i) => (
        <div key={c.key} className={`${s.demoCard} ${i === 0 ? s.demoLeft : i === 1 ? s.demoMid : s.demoRight}`}>
          <Thumb base={c.base} face={d.face} colour={d.colour} top={c.top} below={d.below} photo brand_colors={false} foot={false} font={d.font} size={d.size} width={WIDTH} ratio={RATIO} />
        </div>
      ))}
      <span className={s.demoCaption}>{t("dash.planDemoCaption")}</span>
    </div>
  );
}
