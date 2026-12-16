import Link from "next/link";
import type { ReactNode } from "react";
import styles from "./legal.module.css";
import { ReadingProgress, Toc, type TocItem } from "./LegalNav";
import { BrandDots } from "@/components/app/BrandDots";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { Logo, Lockup } from "@/components/Logo";
import { APP_NAME, COMPANY_NAME } from "@/lib/config";
import { dirOf } from "@/lib/i18n/config";
import { getI18n } from "@/lib/i18n/server";
import type { Block, Inline } from "@/lib/legal/markdown";
import { legalSettings, loadLegal, type LegalDoc } from "@/lib/server/legal";

function inline(items: Inline[]): ReactNode[] {
  return items.map((i, n) =>
    i.kind === "bold" ? <strong key={n}>{i.text}</strong>
    : i.kind === "link" ? <Link key={n} href={i.href}>{i.text}</Link>
    : <span key={n}>{i.text}</span>,
  );
}

const plain = (items: Inline[]) => items.map((i) => i.text).join("");

/** The documents number their sections in the text ("1. The service"); the page draws its own number badge, so the one in the text is dropped. */
export const withoutNumber = (text: string): string => text.replace(/^\s*[\d٠-٩]+\s*[.)\-–]\s*/, "");

/** Words of the whole document, for the reading time (about 200 words a minute; at least 1). */
export function readingMinutes(list: Block[]): number {
  let words = 0;
  for (const b of list) {
    if (b.kind === "ul") for (const it of b.items) words += plain(it).split(/\s+/).filter(Boolean).length;
    else if ("inline" in b) words += plain(b.inline).split(/\s+/).filter(Boolean).length;
  }
  return Math.max(1, Math.round(words / 200));
}

/** The sections (the h2 headings) with the ids the contents list links to. */
export function tocOf(list: Block[]): TocItem[] {
  const out: TocItem[] = [];
  for (const b of list) if (b.kind === "h2") out.push({ id: `s${out.length + 1}`, label: withoutNumber(plain(b.inline)) });
  return out;
}

function blocks(list: Block[]): ReactNode[] {
  let section = 0;
  return list.map((b, n) => {
    if (b.kind === "h1") return null; // the title is drawn by the page itself
    if (b.kind === "h2") {
      section += 1;
      return (
        <h2 key={n} id={`s${section}`} data-c={(section - 1) % 3}>
          <span className={styles.mark} aria-hidden="true">{section}</span>
          {inline(b.inline.map((i, k) => (k === 0 ? { ...i, text: withoutNumber(i.text) } : i)))}
        </h2>
      );
    }
    if (b.kind === "h3") return <h3 key={n}>{inline(b.inline)}</h3>;
    if (b.kind === "ul") return <ul key={n}>{b.items.map((it, k) => <li key={k}>{inline(it)}</li>)}</ul>;
    return <p key={n}>{inline(b.inline)}</p>;
  });
}

/** The public privacy policy or terms page: draft banner (unless switched off), the document with a contents list and reading progress, links to the other page. */
export async function LegalPage({ doc }: { doc: LegalDoc }) {
  const { t, locale, number } = await getI18n();
  const settings = legalSettings();
  const content = loadLegal(doc, locale, t("legal.supportMissing"), settings);
  const title = t(doc === "privacy" ? "legal.privacyTitle" : "legal.termsTitle");
  const toc = tocOf(content);
  return (
    <div className={styles.page} lang={locale} dir={dirOf(locale)}>
      <header className={styles.top}>
        <Logo />
        <LanguageSwitcher />
      </header>
      <ReadingProgress label={t("legal.progress")} />
      <div className={styles.layout}>
        {toc.length > 1 && (
          <aside className={styles.side}>
            <Toc items={toc} title={t("legal.onThisPage")} />
          </aside>
        )}
        <main className={styles.main}>
          <nav aria-label={t("legal.navLabel")} className={styles.tabs}>
            <Link href="/terms" aria-current={doc === "terms" ? "page" : undefined}>{t("legal.termsTitle")}</Link>
            <Link href="/privacy" aria-current={doc === "privacy" ? "page" : undefined}>{t("legal.privacyTitle")}</Link>
          </nav>
          {settings.draftBanner && (
            <div className={styles.draft} role="note">
              <b>{t("legal.draftTitle")}</b>
              <span>{t("legal.draftText")}</span>
            </div>
          )}
          <h1>{title}</h1>
          <div className={styles.meta}>
            <span className={styles.chip}><BrandDots /> {t("legal.readTime", { n: number(readingMinutes(content)) })}</span>
          </div>
          <div className={styles.body}>{blocks(content)}</div>
        </main>
      </div>
      <footer className={styles.foot}>
        <nav aria-label={t("legal.navLabel")} className={styles.links}>
          <Link href="/privacy" aria-current={doc === "privacy" ? "page" : undefined}>{t("legal.privacyTitle")}</Link>
          <Link href="/terms" aria-current={doc === "terms" ? "page" : undefined}>{t("legal.termsTitle")}</Link>
          <Link href="/">{t("legal.backHome", { app: APP_NAME })}</Link>
        </nav>
        <Lockup />
        <span>&copy; {COMPANY_NAME}</span>
      </footer>
    </div>
  );
}
