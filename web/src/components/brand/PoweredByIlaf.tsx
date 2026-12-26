// "Powered by" and the real iLAF logo, linking to the company's technology page. Light lettering for dark backgrounds (`tone="white"`);
// `adaptive` draws both and lets the app theme (html[data-bd]) pick, like the product logo does. The size is fixed so nothing jumps.
import { COMPANY_LOGO, COMPANY_LOGO_WHITE, COMPANY_NAME, COMPANY_TECH_URL } from "@/lib/config";
import s from "./powered-by.module.css";

export function PoweredByIlaf({ text, tone = "ink", adaptive = false, height = 22 }: { text: string; tone?: "ink" | "white"; adaptive?: boolean; height?: number }) {
  const width = Math.round((height * COMPANY_LOGO.width) / COMPANY_LOGO.height);
  const img = (src: string, cls: string) => <img className={cls} src={src} alt={COMPANY_NAME} width={width} height={height} />;
  return (
    <a className={`${s.by} ${tone === "white" ? s.white : ""}`} href={COMPANY_TECH_URL} target="_blank" rel="noopener noreferrer">
      <span>{text}</span>
      {adaptive ? (
        <>
          {img(COMPANY_LOGO.src, s.light)}
          {img(COMPANY_LOGO_WHITE.src, s.dark)}
        </>
      ) : img(tone === "white" ? COMPANY_LOGO_WHITE.src : COMPANY_LOGO.src, s.one)}
    </a>
  );
}
