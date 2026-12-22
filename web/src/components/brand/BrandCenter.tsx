"use client";

// The Brand center: one page for what makes the company's cards look and behave like the company. Four tabs, kept in the address
// (?tab=look|domain|rules|templates, and &view=approvals inside Rules):
//   Look       the brand steps with their live card (the old Brand page)
//   Domain     the company's own web address, in four visible steps
//   Rules      field rules and the changes waiting for approval (the old Fields page)
//   Templates  design requests and the company's own designs (the old Design requests page)
// Rules and Templates show the company's saved brand on a sample card beside them, and the Rules tab marks the fields employees cannot
// change freely. Leaving the Look tab with unsaved changes asks first, in the page.
import { useCallback, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Icon } from "@/components/Icon";
import { ErrorBox, PageHead, SkeletonBlocks } from "@/components/app/ui";
import { PreviewDock } from "@/components/app/PreviewDock";
import { useWs } from "@/components/app/WorkspaceContext";
import { DomainTab } from "@/components/brand/DomainTab";
import { LookTab, type LookGuard } from "@/components/brand/LookTab";
import { RulesPanel } from "@/components/brand/RulesPanel";
import { TemplatesPanel } from "@/components/brand/TemplatesPanel";
import { VerifiedBadgeCard } from "@/components/brand/VerifiedBadgeCard";
import { Dialog } from "@/components/ops/shared";
import { BrandDots } from "@/components/app/BrandDots";
import { BRAND_TABS, availableTabs, fieldMarks, parseBrandTab, tabHref, type BrandTab, type RulesView } from "@/lib/brand/center";
import { PEOPLE, brandCardData } from "@/lib/brand/sample";
import { fullBrand } from "@/lib/brand/state";
import { useBrandInfo } from "@/lib/brand-info-client";
import { keys, useChangeRequests, useFieldRules, useWorkspaceDetail } from "@/lib/hooks";
import { useI18n } from "@/lib/i18n/client";
import { fieldWordIn } from "@/lib/ops/fields";
import { toCompanyBrand } from "@/lib/library/company/brand";
import { tk, type MessageKey } from "@/lib/i18n";
import type { FieldRules, WorkspaceDetail } from "@/lib/types";
import s from "./brand-center.module.css";

const TAB_LABEL: Record<BrandTab, MessageKey> = {
  look: tk("brand.tabLook"), domain: tk("brand.tabDomain"), rules: tk("brand.tabRules"), templates: tk("brand.tabTemplates"),
};

export function BrandCenter() {
  const { current } = useWs();
  const ws = useWorkspaceDetail(current.id);
  if (ws.isLoading) return <div className="view"><SkeletonBlocks rows={3} /></div>;
  if (ws.error) return <div className="view"><ErrorBox error={ws.error} onRetry={() => void ws.refetch()} /></div>;
  if (!ws.data) return null;
  return <Center key={ws.data.id} ws={ws.data} />;
}

function Center({ ws }: { ws: WorkspaceDetail }) {
  const { t } = useI18n();
  const router = useRouter();
  const params = useSearchParams();
  const { has, isManager } = useWs();
  const company = ws.kind === "company";
  const tabs = useMemo(() => availableTabs({ company }), [company]);
  const state = parseBrandTab(params.get("tab"), params.get("view"), tabs);
  const guard = useRef<LookGuard | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [problem, setProblem] = useState(false);
  const waiting = useChangeRequests(ws.id, "pending", isManager && company && has("field_rules")).data?.pending_count ?? 0;
  const tablist = useRef<HTMLDivElement>(null);

  const go = useCallback((href: string) => router.push(href), [router]);

  /** Switch tab; from the Look tab with unsaved changes the center asks first. */
  function open(next: { tab: BrandTab; view: RulesView }) {
    const href = tabHref(next);
    if (next.tab === state.tab && next.view === state.view) return;
    if (state.tab === "look" && next.tab !== "look" && guard.current?.dirty) {
      setProblem(false);
      setAsking(href);
      return;
    }
    go(href);
  }

  function onKeys(e: KeyboardEvent<HTMLDivElement>) {
    const keysUsed = ["ArrowLeft", "ArrowRight", "Home", "End"];
    if (!keysUsed.includes(e.key)) return;
    const rtl = tablist.current ? getComputedStyle(tablist.current).direction === "rtl" : false;
    const i = tabs.indexOf(state.tab);
    let n = i;
    if (e.key === "Home") n = 0;
    else if (e.key === "End") n = tabs.length - 1;
    else n = (i + (e.key === "ArrowRight" ? 1 : -1) * (rtl ? -1 : 1) + tabs.length) % tabs.length;
    e.preventDefault();
    open({ tab: tabs[n], view: "rules" });
    window.setTimeout(() => tablist.current?.querySelector<HTMLElement>(`[data-tab="${tabs[n]}"]`)?.focus(), 0);
  }

  async function saveAndGo() {
    const ok = (await guard.current?.save()) ?? true;
    if (ok && asking) {
      go(asking);
      setAsking(null);
    } else setProblem(true);
  }

  const askedTab = asking ? parseBrandTab(new URL(asking, "https://x.test").searchParams.get("tab"), null, BRAND_TABS) : null;

  return (
    <div className="view">
      <PageHead title={t("brand.centerTitle")} sub={t("brand.centerSub")} />

      {company && isManager && <VerifiedBadgeCard wsId={ws.id} />}

      {tabs.length > 1 && (
        <div className={s.tabwrap}>
          <div ref={tablist} className={s.tablist} role="tablist" aria-label={t("brand.tabsLabel")} onKeyDown={onKeys}>
            {tabs.map((id) => (
              <button
                key={id} type="button" role="tab" id={`brand-tab-${id}`} data-tab={id} className={s.tab}
                aria-selected={state.tab === id} aria-controls="brand-panel" tabIndex={state.tab === id ? 0 : -1}
                onClick={() => open({ tab: id, view: "rules" })}
              >
                {t(TAB_LABEL[id])}
                {id === "domain" && !has("custom_domain") && <span className="pill accent">{t("brand.tabEnterprise")}</span>}
                {id === "rules" && waiting > 0 && <span className="pill warn" aria-label={t("brand.tabWaiting", { n: waiting })}>{waiting}</span>}
              </button>
            ))}
          </div>
        </div>
      )}

      <div id="brand-panel" role="tabpanel" aria-labelledby={`brand-tab-${state.tab}`} tabIndex={-1}>
        {state.tab === "look" && <LookTab ws={ws} embedded guard={guard} />}
        {state.tab === "domain" && <DomainTab wsId={ws.id} />}
        {state.tab === "rules" && (
          <WithPreview ws={ws} marks>
            {(onDraft) => <RulesPanel view={state.view} onView={(view) => open({ tab: "rules", view })} onDraft={onDraft} />}
          </WithPreview>
        )}
        {state.tab === "templates" && <WithPreview ws={ws}>{() => <TemplatesPanel />}</WithPreview>}
      </div>

      {asking && askedTab && (
        <Dialog
          title={t("brand.unsavedTitle")}
          onClose={() => setAsking(null)}
          footer={
            <>
              <button type="button" className="btn ghost" onClick={() => setAsking(null)}>{t("brand.unsavedStay")}</button>
              <button type="button" className="btn ghost danger" onClick={() => { go(asking); setAsking(null); }}>{t("brand.unsavedDiscard")}</button>
              <button type="button" className="btn" onClick={() => void saveAndGo()}>{t("brand.unsavedSave")}</button>
            </>
          }
        >
          <div className="notice warn" role="note"><Icon name="alert" /><div className="grow">{t("brand.unsavedText", { tab: t(TAB_LABEL[askedTab.tab]) })}</div></div>
          {problem && <div className="notice bad" role="alert"><Icon name="alert" /><div className="grow">{t("brand.unsavedFailed")}</div></div>}
        </Dialog>
      )}
    </div>
  );
}

/**
 * A tab's content with the company's saved brand on a sample card beside it, drawn by the app's own card renderer. The Rules tab also marks
 * the fields employees cannot change freely, from the rules being edited (or the saved ones).
 */
function WithPreview({ ws, marks = false, children }: { ws: WorkspaceDetail; marks?: boolean; children: (onDraft: (r: FieldRules | null) => void) => React.ReactNode }) {
  const { t, locale } = useI18n();
  const [replay, setReplay] = useState(0);
  const [person, setPerson] = useState(PEOPLE[0].id);
  const [draft, setDraft] = useState<FieldRules | null>(null);
  const saved = useFieldRules(ws.id, marks).data;
  const company = ws.kind === "company";
  const b = useMemo(() => fullBrand(ws.brand), [ws.brand]);
  const brandName = b.company_name || ws.name;
  const companyBrand = useMemo(() => (company ? toCompanyBrand({ ...b, company_name: brandName }) : null), [b, brandName, company]);
  const brand = useBrandInfo(companyBrand) ?? companyBrand;
  const data = useMemo(() => brandCardData(b, brandName, person, brand, locale), [b, brandName, person, brand, locale]);
  const onDraft = useCallback((r: FieldRules | null) => setDraft(r), []);
  const list = marks ? fieldMarks(draft ?? saved) : [];

  return (
    <div className="split">
      <div className="formcol">{children(onDraft)}</div>
      <PreviewDock
        data={data}
        shareKey="brand"
        href="/app/preview/brand"
        playKey={replay}
        onReplay={() => setReplay((n) => n + 1)}
        top={
          <div className={s.marks}>
            <div className="people" role="group" aria-label={t("brand.sampleEmployee")} style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {PEOPLE.map((p) => (
                <button key={p.id} type="button" className="chipb" aria-pressed={person === p.id} onClick={() => setPerson(p.id)}>{p.labelKey ? t(p.labelKey) : p.label}</button>
              ))}
            </div>
            {marks && (
              <>
                <h3><BrandDots /> {t("brand.pvLocksTitle")}</h3>
                {list.length === 0 ? <span className={s.pvnote}>{t("brand.pvNoLocks")}</span> : (
                  <div className={s.markrow}>
                    {list.map((m) => (
                      <span key={m.field} className={`pill ${m.permission === "locked" ? "dark" : "warn"}`}>
                        <Icon name={m.permission === "locked" ? "lock" : "clock"} size="s" />
                        {t(m.permission === "locked" ? "brand.pvLocked" : "brand.pvApproval", { field: fieldWordIn(m.field, t) })}
                      </span>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        }
        hint={`${t("brand.pvLabel")}. ${marks && draft ? t("brand.pvDraft") : t("brand.pvSaved")}`}
      />
    </div>
  );
}

// The keys the center reads, for cache refreshes done elsewhere.
export const BRAND_QUERY_KEYS = { workspace: keys.workspace };
