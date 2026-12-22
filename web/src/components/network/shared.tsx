"use client";

// Small pieces the Network screens share: the gate (flag off: a calm "not available" screen), the two-link sub navigation,
// a person photo, and an accessible dialog.
import { Dialog as UiDialog } from "@/components/ui/Dialog";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef } from "react";
import { BrandDots } from "@/components/app/BrandDots";
import { Loading } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { useFlagsState } from "@/lib/flags";
import { tk, type MessageKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/client";
import { useCounters } from "@/lib/network/hooks";
import type { Industry, ReportReason } from "@/lib/network/types";
import s from "./network.module.css";

export const INDUSTRY_KEYS: Record<Industry, MessageKey> = {
  technology: tk("network.ind.technology"),
  finance: tk("network.ind.finance"),
  healthcare: tk("network.ind.healthcare"),
  "real-estate": tk("network.ind.real-estate"),
  retail: tk("network.ind.retail"),
  hospitality: tk("network.ind.hospitality"),
  media: tk("network.ind.media"),
  education: tk("network.ind.education"),
  construction: tk("network.ind.construction"),
  logistics: tk("network.ind.logistics"),
  energy: tk("network.ind.energy"),
  legal: tk("network.ind.legal"),
  consulting: tk("network.ind.consulting"),
  marketing: tk("network.ind.marketing"),
  government: tk("network.ind.government"),
  nonprofit: tk("network.ind.nonprofit"),
  manufacturing: tk("network.ind.manufacturing"),
  creative: tk("network.ind.creative"),
  sports: tk("network.ind.sports"),
  other: tk("network.ind.other"),
};

export const REASON_KEYS: Record<ReportReason, MessageKey> = {
  spam: tk("network.reason.spam"),
  harassment: tk("network.reason.harassment"),
  fake: tk("network.reason.fake"),
  inappropriate: tk("network.reason.inappropriate"),
  other: tk("network.reason.other"),
};

export function industryLabel(slug: string, t: (k: MessageKey) => string): string {
  const key = (INDUSTRY_KEYS as Record<string, MessageKey | undefined>)[slug];
  return key ? t(key) : slug;
}

/** Wraps a Network screen: waits for the switches, then shows the screen, or says the feature is not available yet. */
export function NetworkGate({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const { current } = useWs();
  const { flags, ready } = useFlagsState(current.id);
  if (!ready) return <Loading />;
  if (!flags.network) {
    return (
      <div className={`${s.wrap} ${s.narrow}`}>
        <div className={s.empty} role="status">
          <BrandDots size="l" />
          <b>{t("network.offTitle")}</b>
          <span>{t("network.offText")}</span>
          <Link className={s.btn} href="/app">{t("network.offBack")}</Link>
        </div>
      </div>
    );
  }
  return <>{children}</>;
}

/** Discover | My network, shown at the top of both screens. */
export function SubNav() {
  const { t } = useI18n();
  const path = usePathname();
  const counters = useCounters();
  const waiting = counters.unread_total + counters.pending_requests;
  return (
    <nav className={s.subnav} aria-label={t("network.navAria")}>
      <div className="seg">
        <Link href="/app/discover" aria-current={path.startsWith("/app/discover") ? "page" : undefined}>{t("network.tabDiscover")}</Link>
        <Link href="/app/network" aria-current={path.startsWith("/app/network") ? "page" : undefined}>
          {t("network.tabMine")}
          {waiting > 0 && <span className={s.pip} aria-hidden="true">{waiting > 99 ? "99+" : waiting}</span>}
        </Link>
      </div>
    </nav>
  );
}

export function Photo({ name, url, size }: { name: string; url: string | null; size?: number }) {
  const ini = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join("").toUpperCase() || "?";
  const style = size ? { inlineSize: size, blockSize: size, fontSize: Math.round(size / 3) } : undefined;
  return <span className={s.photo} style={style} aria-hidden="true">{url ? <img src={url} alt="" loading="lazy" /> : ini}</span>;
}

const FOCUSABLE = 'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])';

/** A dialog (centred) or a side sheet: Escape and the backdrop close it, Tab stays inside, focus returns where it came from. */
export function Dialog({ title, onClose, children, sheet = false, label, icon, tone, description }: { title?: string; onClose: () => void; children: React.ReactNode; sheet?: boolean; label?: string; icon?: string; tone?: "danger"; description?: string }) {
  // The centred dialog is the app's one popup; only the side sheet (the card preview) keeps its own frame below.
  if (!sheet) return <UiDialog title={title} label={label} icon={icon} tone={tone} description={description} onClose={onClose}>{children}</UiDialog>;
  return <SideSheet title={title} label={label} onClose={onClose}>{children}</SideSheet>;
}

function SideSheet({ title, onClose, children, label }: { title?: string; onClose: () => void; children: React.ReactNode; label?: string }) {
  const sheet = true;
  const ref = useRef<HTMLDivElement>(null);
  const headId = useId();
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const node = ref.current;
    const first = node?.querySelector<HTMLElement>("[data-autofocus]") ?? node?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? node)?.focus();
    const lock = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = lock;
      before?.focus?.();
    };
  }, []);
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== "Tab" || !ref.current) return;
    const items = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
    if (items.length === 0) return;
    const firstEl = items[0];
    const lastEl = items[items.length - 1];
    if (e.shiftKey && document.activeElement === firstEl) { e.preventDefault(); lastEl.focus(); }
    else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); firstEl.focus(); }
  };
  return (
    <div className={`${s.back} ${sheet ? "" : s.center}`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className={sheet ? s.sheet : s.dialog} role="dialog" aria-modal="true" aria-labelledby={title ? headId : undefined} aria-label={title ? undefined : label} tabIndex={-1} onKeyDown={onKey}>
        {title && !sheet && <h2 id={headId}>{title}</h2>}
        {children}
      </div>
    </div>
  );
}
