"use client";

// Replaces the whole page when even the root layout fails, so it cannot rely on the app's CSS, fonts or translator: it draws its own
// <html> and <body> with inline styles and an inline logo. The language comes from the browser (or the saved language cookie), read here on the client.
import { useEffect, useSyncExternalStore } from "react";
import { benchTexts, isRtlLang } from "@/components/brand/texts";

const subscribe = () => () => {};
function readLang(): string {
  try {
    const m = document.cookie.match(/(?:^|; )bench_lang=([a-z]{2})/i);
    return m ? m[1].toLowerCase() : navigator.language || "en";
  } catch {
    return "en";
  }
}
// "dark" when the device asks for it (the app's own choice is not available here).
function readDark(): boolean {
  try {
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  } catch {
    return false;
  }
}

const CSS = `
@keyframes bgeRoll{0%,100%{transform:translateX(0)}50%{transform:translateX(7px)}}
@keyframes bgeIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
.bge-rtl .bge-rolled{animation-name:bgeRollR}
@keyframes bgeRollR{0%,100%{transform:translateX(0)}50%{transform:translateX(-7px)}}
.bge-rolled{animation:bgeRoll 7s ease-in-out infinite;transform-box:fill-box}
.bge-box{animation:bgeIn .4s ease both}
.bge-btn:hover{background:#3B82F6!important;border-color:#3B82F6!important;color:#fff!important}
.bge-btn:focus-visible,.bge-link:focus-visible{outline:3px solid #3B82F6;outline-offset:2px}
@media (prefers-reduced-motion:reduce){.bge-rolled,.bge-box{animation:none!important}}
`;

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") console.error(error);
  }, [error]);
  const lang = useSyncExternalStore(subscribe, readLang, () => "en");
  const dark = useSyncExternalStore(subscribe, readDark, () => false);
  const tx = benchTexts(lang);
  const rtl = isRtlLang(lang);
  const code = rtl ? "ar" : "en";
  const bg = dark ? "#0D0E11" : "#FFFFFF";
  const ink = dark ? "#F3F4F6" : "#101114";
  const mute = dark ? "#A4A9B3" : "#666B75";
  const line = dark ? "#2B2E36" : "#E8E9ED";
  const pill = { display: "inline-flex", alignItems: "center", justifyContent: "center", minHeight: 44, padding: "0 22px", borderRadius: 999, fontSize: 14, fontWeight: 600, textDecoration: "none", cursor: "pointer", fontFamily: "inherit", boxSizing: "border-box" } as const;
  return (
    <html lang={code} dir={rtl ? "rtl" : "ltr"} className={rtl ? "bge-rtl" : undefined}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{`${tx.errTitle} | Bench`}</title>
        <style dangerouslySetInnerHTML={{ __html: CSS }} />
      </head>
      <body style={{ margin: 0, background: bg, color: ink, fontFamily: "Poppins, 'IBM Plex Sans Arabic', 'Segoe UI', Tahoma, Arial, system-ui, sans-serif" }}>
        <main role="alert" style={{ minHeight: "100vh", display: "grid", placeItems: "center", textAlign: "center", padding: 24, boxSizing: "border-box", background: `radial-gradient(circle 320px at 35% 42%, rgba(255,107,53,${dark ? ".14" : ".08"}), transparent 70%), radial-gradient(circle 340px at 66% 44%, rgba(59,130,246,${dark ? ".14" : ".08"}), transparent 70%), ${bg}` }}>
          <div className="bge-box" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14, maxWidth: 520 }}>
            <svg width="150" height="37" viewBox="0 0 102.61 25.39" aria-hidden="true" focusable="false" style={{ marginBottom: 6 }}>
              <path fill={ink} d="M21.77 17.57Q21.77 20.36 19.92 21.87Q18.08 23.39 14.62 23.39H3.5V2.15H14.33Q17.57 2.15 19.43 3.56Q21.29 4.97 21.29 7.67Q21.29 9.53 20.31 10.80Q19.34 12.08 17.72 12.50Q19.64 12.95 20.70 14.34Q21.77 15.74 21.77 17.57ZM10.16 10.43H12.74Q13.63 10.43 14.07 10.07Q14.51 9.71 14.51 8.96Q14.51 8.18 14.07 7.80Q13.63 7.43 12.74 7.43H10.16ZM14.95 16.58Q14.95 15.05 13.19 15.05H10.16V18.05H13.19Q14.09 18.05 14.52 17.70Q14.95 17.36 14.95 16.58Z" />
              <path fill={ink} d="M28.88 7.46V10.07H35.48V15.08H28.88V18.08H36.37V23.39H22.22V2.15H36.37V7.46Z" />
              <path fill={ink} d="M57.46 23.39H50.80L43.75 12.71V23.39H37.09V2.15H43.75L50.80 13.01V2.15H57.46Z" />
              <path fill="#FF6B35" d="M68.57 1.94Q71.32 1.94 73.50 2.97Q75.67 4.01 77.04 5.90Q78.40 7.79 78.85 10.31H71.83Q71.35 9.26 70.47 8.67Q69.58 8.09 68.44 8.09Q66.76 8.09 65.79 9.35Q64.82 10.61 64.82 12.74Q64.82 14.87 65.79 16.13Q66.76 17.39 68.44 17.39Q69.58 17.39 70.47 16.80Q71.35 16.22 71.83 15.17H78.85Q78.40 17.69 77.04 19.58Q75.67 21.47 73.50 22.50Q71.32 23.54 68.57 23.54Q65.35 23.54 62.98 22.17Q60.61 20.81 59.34 18.35Q58.06 15.89 58.06 12.74Q58.06 9.59 59.34 7.13Q60.61 4.67 62.98 3.30Q65.35 1.94 68.57 1.94Z" />
              <path fill="#FF6B35" d="M99.10 2.15V23.39H92.44V15.11H86.11V23.39H79.45V2.15H86.11V9.8H92.44V2.15Z" />
            </svg>
            <svg width="200" height="88" viewBox="0 0 220 96" aria-hidden="true" focusable="false" style={{ overflow: "visible" }}>
              <ellipse cx="168" cy="82" rx="16" ry="3.5" fill={ink} opacity=".1" />
              <path d="M102 36 Q128 20 150 54" fill="none" stroke={mute} strokeWidth="1.6" strokeDasharray="2 7" strokeLinecap="round" opacity=".55" />
              <circle cx="36" cy="36" r="14" fill="#FF6B35" />
              <circle cx="76" cy="36" r="14" fill="#3B82F6" />
              <circle className="bge-rolled" cx="168" cy="66" r="14" fill="#10B981" />
            </svg>
            <h1 style={{ margin: "6px 0 0", fontSize: 28, fontWeight: 700, lineHeight: 1.2 }}>{tx.errTitle}</h1>
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.6, color: mute, maxWidth: "42ch" }}>{tx.errBody}</p>
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 10, marginTop: 10 }}>
              <button type="button" className="bge-btn" onClick={reset} style={{ ...pill, background: ink, color: bg, border: `1.5px solid ${ink}` }}>{tx.retry}</button>
              {/* A plain link on purpose: this page replaces the whole app, so the router may not exist. */}
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a className="bge-link" href="/" style={{ ...pill, background: "transparent", color: ink, border: `1.5px solid ${line}` }}>{tx.home}</a>
              <a className="bge-link" href="/contact" style={{ ...pill, background: "transparent", color: ink, border: `1.5px solid ${line}` }}>{tx.support}</a>
            </div>
            {error.digest && (
              <p style={{ margin: "8px 0 0", fontSize: 12, color: mute }}>{tx.refWord}: <bdi dir="ltr" style={{ fontFamily: "ui-monospace, Menlo, Consolas, monospace" }}>{error.digest}</bdi></p>
            )}
          </div>
        </main>
      </body>
    </html>
  );
}
