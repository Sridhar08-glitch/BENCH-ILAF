"use client";

// The "Company designs" tab of the Design step: ready-made designs of named companies. Anyone can look; the server only lets
// employees of that company apply one (the buttons show the lock). Previews are the real designs, fed with this card's data.
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { useToast } from "@/components/app/ui";
import { PackFrame, Splash } from "@/components/packs/PackFrame";
import { PackPreviewDialog, useReducedMotion } from "@/components/packs/PackPreview";
import { PackLogo } from "@/components/packs/PackLogo";
import s from "@/components/packs/packs.module.css";
import { useCompanyPacks } from "@/lib/hooks";
import { useI18n } from "@/lib/i18n/client";
import type { Locale } from "@/lib/i18n/config";
import { cardI18n } from "@/lib/card/labels";
import { buildBench, defaultLabel, isPackUrl, type BenchCardData } from "@/lib/packs/bridge";
import type { CompanyPack, CompanyPackDesign } from "@/lib/types";
import type { EditorApi } from "../types";

const PHONE_W = 390;
const THUMB_W = 240;

/** The name of a pack or design in the viewer's language (Arabic when there is one). */
export function nameIn(locale: string, en: string, ar: string): string {
  return locale === "ar" && ar ? ar : en;
}

function useOrigin(): string {
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  return origin;
}

/** What a design is given for this card (the owner's draft, in the card's language), plus the pack's colours and logo. */
export function usePackData(ed: EditorApi, lang: Locale, pack: Pick<CompanyPack, "colors" | "logo_url"> | null): BenchCardData | null {
  const origin = useOrigin();
  const { draft, card } = ed;
  return useMemo(() => {
    if (!pack) return null;
    const i18n = cardI18n(lang);
    return buildBench(
      { name: draft.name, title: draft.title, company: draft.company, photoUrl: card.photo_url, items: draft.items },
      lang,
      { origin, vcardUrl: card.public_url, saveLabel: i18n.t("card.save"), labelOf: (k) => defaultLabel(k, i18n.t), logoUrl: pack.logo_url, colors: pack.colors },
    ).data;
  }, [pack, draft.name, draft.title, draft.company, draft.items, card.photo_url, card.public_url, lang, origin]);
}

/** How long a thumbnail that stays in view waits before it plays its opening again. */
const LOOP_MS = 14000;

/** Calls `on(true)` when the element is within `margin` of the screen (or, with a margin of 0, mostly on it) and `on(false)` when it leaves. */
function useSeen(ref: React.RefObject<Element | null>, margin: string, threshold: number): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") { setSeen(true); return; }
    const io = new IntersectionObserver((list) => { const e = list[list.length - 1]; if (e) setSeen(e.isIntersecting); }, { rootMargin: margin, threshold });
    io.observe(el);
    return () => io.disconnect();
  }, [ref, margin, threshold]);
  return seen;
}

/**
 * A phone-shaped thumbnail of one design: the real file runs at phone size and is scaled down, so its first screen (name, logo, brand
 * colours) shows. It only runs while it is on or near the screen (a frame that is far away is not loaded, which also keeps the page
 * light), plays its opening again when it comes into view, when the person points at it (`replay` changes) and now and then while it
 * stays in view. With "reduce motion" on, it is drawn once and left alone.
 */
export function PackThumb({ design, pack, data, width, label, replay = 0 }: { design: CompanyPackDesign; pack: Pick<CompanyPack, "colors" | "logo_url" | "name" | "name_ar">; data: BenchCardData; width: number; label: string; replay?: number }) {
  const { t, locale } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const near = useSeen(box, "300px", 0);
  const inView = useSeen(box, "0px", 0.4);
  const reduced = useReducedMotion();
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!inView || reduced) return;
    setAgain((n) => n + 1);
    const id = window.setInterval(() => { if (!document.hidden) setAgain((n) => n + 1); }, LOOP_MS);
    return () => window.clearInterval(id);
  }, [inView, reduced]);
  const fail = (
    <div className={s.phoneFail} style={{ "--stripe": pack.colors.primary } as React.CSSProperties}>
      <PackLogo logoUrl={pack.logo_url} name={nameIn(locale, pack.name, pack.name_ar)} colors={pack.colors} />
      <span>{t("editor.packsNoPreview")}</span>
    </div>
  );
  return (
    <div ref={box} className={s.phone} role="img" aria-label={label} style={{ "--w": `${width}px`, "--k": width / PHONE_W } as React.CSSProperties}>
      <div className={s.phoneInner} dir="ltr">
        {isPackUrl(design.url) ? (
          near
            ? <PackFrame url={design.url} data={data} title={label} colors={pack.colors} logoUrl={pack.logo_url} name={pack.name} preview replayKey={reduced ? 0 : again + replay} fallback={fail} />
            : <Splash colors={pack.colors} logoUrl={pack.logo_url} name={pack.name} />
        ) : fail}
      </div>
    </div>
  );
}

/** One design of a company: the moving thumbnail, its name, the Preview button and the button that applies it. */
function DesignCard({ des, pack, data, usable, on, onPreview, onUse }: { des: CompanyPackDesign; pack: CompanyPack; data: BenchCardData; usable: boolean; on: boolean; onPreview: () => void; onUse: () => void }) {
  const { t, locale } = useI18n();
  const [point, setPoint] = useState(0);
  const name = nameIn(locale, des.name, des.name_ar);
  const text = nameIn(locale, des.description, des.description_ar);
  const company = nameIn(locale, pack.name, pack.name_ar);
  return (
    <div className={s.design} data-design={des.key} onPointerEnter={() => setPoint((n) => n + 1)} onFocus={() => setPoint((n) => n + 1)}>
      <div className={s.thumbHit} onClick={onPreview}>
        <PackThumb design={des} pack={pack} data={data} width={THUMB_W} label={t("editor.packsPhoneAria", { design: name })} replay={point} />
      </div>
      <b>{name}</b>
      {text && <p>{text}</p>}
      <div className={s.designBtns}>
        <button type="button" className="btn ghost sm" onClick={onPreview} aria-label={t("editor.packsPreviewOf", { design: name, company })}><Icon name="eye" size="s" />{t("editor.packsPreview")}</button>
        {on ? (
          <span className={s.chip} aria-live="polite"><Icon name="check" size="s" /> {t("editor.packsUsingBadge", { design: name })}</span>
        ) : (
          <button type="button" className="btn sm" disabled={!usable} title={usable ? undefined : t("editor.packsOnly", { company })} onClick={onUse}>
            {!usable && <Icon name="lock" size="s" />}{t("editor.packsUse")}
          </button>
        )}
      </div>
    </div>
  );
}

/** The bar that says the card uses a company design and offers the way back. */
export function PackNotice({ packs, current, onBack }: { packs: CompanyPack[] | undefined; current: string | null | undefined; onBack?: () => void }) {
  const { t, locale } = useI18n();
  if (!current) return null;
  const [slug, key] = current.split("/");
  const pack = packs?.find((p) => p.slug === slug);
  const design = pack?.designs.find((x) => x.key === key);
  const designName = design ? nameIn(locale, design.name, design.name_ar) : key;
  const company = pack ? nameIn(locale, pack.name, pack.name_ar) : slug;
  return (
    <div className={s.using} role="status">
      <Icon name="check" size="s" />
      <span><b>{t("editor.packsUsingBadge", { design: designName })}</b> {t("editor.packsOnCard", { design: designName, company })}</span>
      {onBack && <button type="button" className="btn ghost sm" onClick={onBack}>{t("editor.packsBackNormal")}</button>}
    </div>
  );
}

/** The tab itself. `current` is the card's design.pack ("slug/key") and `onApply` sets or clears it. */
export function CompanyDesigns({ ed, lang, current, onApply }: { ed: EditorApi; lang: Locale; current: string | null | undefined; onApply: (pack: string | null) => void }) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const q = useCompanyPacks(ed.card.workspace_id);
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string | null>(() => current?.split("/")[0] ?? null);
  const [previewKey, setPreviewKey] = useState<string | null>(null);
  const packs = q.data?.packs;
  const pack = packs?.find((p) => p.slug === open) ?? null;
  const data = usePackData(ed, lang, pack);

  const shown = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!packs) return [];
    if (!needle) return packs;
    return packs.filter((p) => [p.name, p.name_ar, p.sector].some((x) => x.toLowerCase().includes(needle)));
  }, [packs, search]);

  if (q.isLoading) return <p className="hint" role="status">{t("editor.packsLoading")}</p>;
  if (q.error || !packs) {
    return (
      <div className="notice warn" role="alert">
        <div className="grow">{t("editor.packsLoadFailed")} <button type="button" className="btn ghost sm" onClick={() => void q.refetch()}>{t("common.retry")}</button></div>
      </div>
    );
  }

  const missing = (
    <p className={`hint ${s.note}`}>{t("editor.packsMissing")} <Link href="/contact">{t("editor.packsContact")}</Link></p>
  );

  // One company: its designs.
  if (pack && data) {
    const company = nameIn(locale, pack.name, pack.name_ar);
    const usable = pack.can_use === true;
    const previewing = pack.designs.find((x) => x.key === previewKey) ?? null;
    const why = pack.reason === "signed_out" ? t("editor.packsReasonSignedOut") : pack.reason === "no_workspace" ? t("editor.packsReasonNoWorkspace") : t("editor.packsReasonNotMember", { company });
    return (
      <div>
        <div className={s.back}><button type="button" className="btn ghost sm" onClick={() => setOpen(null)}>
          {t("editor.packsBack")}
        </button></div>
        <div className={s.head}>
          <PackLogo className={s.headLogo} logoUrl={pack.logo_url} name={company} colors={pack.colors} />
          <div className={s.headText}>
            <h4 style={{ margin: 0 }}>{t("editor.packsDesignsOf", { company })}</h4>
            <div className={s.chips}>
              {pack.sector && <span className={s.chip}>{pack.sector}</span>}
              <span className={s.chip}>{t("editor.packsDesigns", { n: pack.designs.length })}</span>
            </div>
          </div>
        </div>
        {!usable && (
          <div className={`notice ${s.lock}`} role="note">
            <Icon name="lock" />
            <div className="grow"><b>{t("editor.packsOnly", { company })}</b> {why}</div>
          </div>
        )}
        <div className={s.designs}>
          {pack.designs.map((des) => {
            const value = `${pack.slug}/${des.key}`;
            const name = nameIn(locale, des.name, des.name_ar);
            return (
              <DesignCard
                key={des.key} des={des} pack={pack} data={data} usable={usable} on={current === value}
                onPreview={() => setPreviewKey(des.key)}
                onUse={() => { onApply(value); toast(t("editor.packsApplied", { design: name })); }}
              />
            );
          })}
        </div>
        {missing}
        {previewing && (
          <PackPreviewDialog
            title={t("editor.packsPreviewOf", { design: nameIn(locale, previewing.name, previewing.name_ar), company })}
            url={previewing.url} data={data} colors={pack.colors} logoUrl={pack.logo_url} name={pack.name}
            onClose={() => setPreviewKey(null)}
            actions={current !== `${pack.slug}/${previewing.key}` && (
              <button type="button" className="btn sm" disabled={!usable} title={usable ? undefined : t("editor.packsOnly", { company })} onClick={() => {
                onApply(`${pack.slug}/${previewing.key}`);
                toast(t("editor.packsApplied", { design: nameIn(locale, previewing.name, previewing.name_ar) }));
                setPreviewKey(null);
              }}>{!usable && <Icon name="lock" size="s" />}{t("editor.packsUse")}</button>
            )}
          />
        )}
      </div>
    );
  }

  if (packs.length === 0) {
    return (
      <div>
        <p className={`hint ${s.note}`} role="note">{t("editor.packsNone")}</p>
        {missing}
      </div>
    );
  }

  // All companies.
  return (
    <div>
      <p className={`hint ${s.note}`} role="note">{t("editor.packsNote")}</p>
      <input
        type="search" className={s.search} value={search} onChange={(e) => setSearch(e.target.value)}
        placeholder={t("editor.packsSearch")} aria-label={t("editor.packsSearch")}
      />
      {shown.length === 0 ? (
        <p className="hint" role="status">{t("editor.packsNoMatch", { q: search.trim() })}</p>
      ) : (
        <div className={s.grid}>
          {shown.map((p) => (
            <button key={p.slug} type="button" className={s.tile} onClick={() => setOpen(p.slug)}>
              <PackLogo className={s.tileLogo} logoUrl={p.logo_url} name={nameIn(locale, p.name, p.name_ar)} colors={p.colors} />
              <span className={s.tileBody}>
                <span className={s.tileName}>{nameIn(locale, p.name, p.name_ar)}</span>
                <span className={s.chips}>
                  {p.sector && <span className={s.chip}>{p.sector}</span>}
                  <span className={s.chip}>{p.can_use === true && <Icon name="check" size="s" />}{t("editor.packsDesigns", { n: p.designs.length })}</span>
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
      {missing}
    </div>
  );
}
