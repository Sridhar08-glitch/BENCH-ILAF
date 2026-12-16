"use client";

// The big, live preview of a company design: a dialog with a phone-sized frame at full height. The design runs for real (it can be
// scrolled and tried, with the person's own card data), nothing is saved, and links inside it are not followed. Used by the editor's
// Company designs tab and by the staff console.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Icon } from "@/components/Icon";
import { useFocusTrap } from "@/components/guide/useFocusTrap";
import { useI18n } from "@/lib/i18n/client";
import { isPackUrl, type BenchCardData } from "@/lib/packs/bridge";
import type { PackColors } from "@/lib/types";
import { PackFrame, Splash } from "./PackFrame";
import s from "./packs.module.css";

/** Whether the person asked their device for less motion. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const q = window.matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setReduced(q.matches);
    on();
    q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, []);
  return reduced;
}

export interface PackPreviewDialogProps {
  /** The dialog's title (the design and the company). */
  title: string;
  url: string;
  data: BenchCardData;
  colors?: Partial<PackColors>;
  logoUrl?: string | null;
  name?: string;
  onClose: () => void;
  /** Controls above the phone (the staff console's contacts and language choice). */
  top?: ReactNode;
  /** Buttons next to "Play again" and "Close" (the editor's "Use this design"). */
  actions?: ReactNode;
  /** Replaces the default hint under the title. */
  hint?: string;
}

export function PackPreviewDialog({ title, url, data, colors, logoUrl, name, onClose, top, actions, hint }: PackPreviewDialogProps) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  const [replay, setReplay] = useState(0);
  const [failed, setFailed] = useState(false);
  useFocusTrap(ref, onClose, "[data-initial]");

  // The page behind does not scroll while the preview is open.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);

  return (
    <div className={s.pvBackdrop} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className={s.pvDialog} role="dialog" aria-modal="true" aria-labelledby={id} data-pack-preview>
        <div className={s.pvHead}>
          <h2 id={id} dir="auto">{title}</h2>
          <button type="button" className={s.pvClose} data-initial aria-label={t("common.close")} onClick={onClose}><Icon name="x2" size="s" /></button>
        </div>
        <div className={s.pvBody}>
          <p className={`hint ${s.pvHint}`}>{hint ?? t("editor.packsPreviewHint")}</p>
          {top}
          <div className={s.pvPhone} dir="ltr">
            {isPackUrl(url) ? (
              <PackFrame
                key={url} url={url} data={data} title={t("editor.packsPreviewAria", { design: title })}
                colors={colors} logoUrl={logoUrl} name={name} replayKey={replay} onEscape={onClose} onState={(st) => setFailed(st === "failed")}
                fallback={<div className={s.pvFail}><Splash colors={colors} logoUrl={logoUrl} name={name} /><span>{t("editor.packsNoPreview")}</span></div>}
              />
            ) : <div className={s.pvFail}><span>{t("editor.packsNoPreview")}</span></div>}
          </div>
        </div>
        <div className={s.pvFoot}>
          <button type="button" className="btn ghost sm" disabled={failed} onClick={() => setReplay((n) => n + 1)}><Icon name="eye" size="s" />{t("editor.packsReplay")}</button>
          {actions}
          <button type="button" className="btn sm" onClick={onClose}>{t("common.close")}</button>
        </div>
      </div>
    </div>
  );
}
