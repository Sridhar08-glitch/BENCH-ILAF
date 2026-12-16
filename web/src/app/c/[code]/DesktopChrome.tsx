"use client";

// The extra parts of the public card page on a wide window (top bar and the side panel with the actions and the QR code).
// On a phone or a small window they are hidden by the stylesheet, so the page there is the one column it always was.
import Link from "next/link";
import { useEffect, useState } from "react";
import styles from "./PublicCard.module.css";
import { BrandMark } from "@/components/Logo";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/lib/i18n/client";

/** Is the text colour of the card light? Then the page is dark and the white logo is the readable one. */
export function lightText(hex: string | undefined): boolean {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((hex ?? "").trim());
  if (!m) return false;
  const h = m[1].length === 3 ? m[1].split("").map((c) => c + c).join("") : m[1];
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.5;
}

/** The top bar: the Bench logo (the picture already has its three dots) and a small link to make a card. */
export function DesktopTop({ light }: { light: boolean }) {
  const { t } = useI18n();
  return (
    <header className={styles.deskTop}>
      <BrandMark tone={light ? "dark" : "light"} height={28} />
      <Link className={styles.deskMake} href="/">{t("card.deskMake")}</Link>
    </header>
  );
}

function initialsOf(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => Array.from(w)[0] ?? "")
    .join("")
    .toUpperCase();
}

/** The QR code of the card link, drawn in the page. It is made only when the window is wide, so phones never load it. */
function Qr({ text, label }: { text: string; label: string }) {
  const [svg, setSvg] = useState("");
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 900px)");
    let live = true;
    const make = () => {
      if (!mq.matches) return;
      import("qrcode")
        .then((m) => m.default.toString(text, { type: "svg", margin: 1, errorCorrectionLevel: "Q", color: { dark: "#070707", light: "#ffffff" } }))
        .then((s) => live && setSvg(s))
        .catch(() => live && setSvg(""));
    };
    make();
    mq.addEventListener("change", make);
    return () => {
      live = false;
      mq.removeEventListener("change", make);
    };
  }, [text]);
  return <span className={styles.deskQr} role="img" aria-label={label} dangerouslySetInnerHTML={{ __html: svg }} />;
}

interface SideProps {
  name: string;
  title: string;
  company: string;
  photoUrl: string | null;
  publicUrl: string;
  vcardUrl: string;
  exchangeOn: boolean;
  onSave: () => void;
  onShare: () => void;
  onExchange: () => void;
}

/** The side panel: who the card is, Save contact, Share, and a QR code to take the card to a phone. */
export function DesktopSide({ name, title, company, photoUrl, publicUrl, vcardUrl, exchangeOn, onSave, onShare, onExchange }: SideProps) {
  const { t } = useI18n();
  const line = [title, company].filter(Boolean).join(" - ");
  return (
    <aside className={styles.deskSide} aria-label={t("card.deskAside")}>
      <div className={styles.deskId}>
        {photoUrl ? <img className={styles.deskAv} src={photoUrl} alt="" /> : <span className={styles.deskAv} aria-hidden="true">{initialsOf(name)}</span>}
        <div className={styles.deskWho}>
          <p className={styles.deskName}>{name}</p>
          {line && <p className={styles.deskRole}>{line}</p>}
        </div>
      </div>
      <div className={styles.deskActs}>
        <a className={styles.deskPrimary} href={vcardUrl} download onClick={(e) => { e.preventDefault(); onSave(); }}>
          <Icon name="adduser" size="s" /> {t("card.save")}
        </a>
        <button type="button" className={styles.tool} onClick={onShare}>
          <Icon name="share" size="s" /> {t("card.share")}
        </button>
        {exchangeOn && (
          <button type="button" className={styles.tool} onClick={onExchange}>
            <Icon name="adduser" size="s" /> {t("card.shareDetails")}
          </button>
        )}
      </div>
      <div className={styles.deskScan}>
        <Qr text={publicUrl} label={t("card.deskQrFor", { name })} />
        <p>{t("card.deskScan")}</p>
      </div>
    </aside>
  );
}
