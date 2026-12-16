"use client";

// Design templates in the Templates tab of the Brand center: a saved full design that owners and admins give to everyone or to one
// department and can lock, so employees cannot change the look of their card. List, make (copy a card or build one), change, delete and
// "apply to everyone". The server decides everything; this screen only asks and shows.
import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Icon } from "@/components/Icon";
import { ToggleRow } from "@/components/app/Switch";
import { Empty, ErrorBox, SkeletonBlocks, useToast } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { CardView } from "@/components/card/CardView";
import { DesignTab } from "@/components/editor/DesignTab";
import { Scaled } from "@/components/editor/design/Preview";
import type { EditorApi } from "@/components/editor/types";
import { Dialog } from "@/components/ops/shared";
import ops from "@/components/ops/ops.module.css";
import { ApiError, api } from "@/lib/api";
import { PEOPLE, SAMPLE_ITEMS, brandCardData } from "@/lib/brand/sample";
import { fullBrand } from "@/lib/brand/state";
import { useBrandInfo } from "@/lib/brand-info-client";
import { keys, useCards, useDepartments, useDesignTemplates, useWorkspaceDetail } from "@/lib/hooks";
import { apiErrorText, apiFirstFieldText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { normalizeDesign } from "@/lib/library";
import { toCompanyBrand } from "@/lib/library/company/brand";
import { audienceText, audiencesOffered, bodyOf, designOf, formOf, formProblems, sortTemplates, templateDesign, applyCount, type TemplateForm } from "@/lib/templates/logic";
import { tk, type MessageKey } from "@/lib/i18n";
import type { Card, DesignTemplate, TemplateAudience, WorkspaceDetail } from "@/lib/types";

const AUDIENCE_LABEL: Record<TemplateAudience, MessageKey> = {
  none: tk("brand.tplAudNone"), company: tk("brand.tplAudCompany"), department: tk("brand.tplAudDept"),
};

type View = { mode: "list" } | { mode: "edit"; template: DesignTemplate | null };

export function DesignTemplates() {
  const { current, has } = useWs();
  const { t } = useI18n();
  const ws = useWorkspaceDetail(current.id);
  const list = useDesignTemplates(current.id);
  const cards = useCards(current.id);
  const [view, setView] = useState<View>({ mode: "list" });
  const [applying, setApplying] = useState<DesignTemplate | null>(null);
  const [deleting, setDeleting] = useState<DesignTemplate | null>(null);
  const toast = useToast();
  const qc = useQueryClient();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: keys.designTemplates(current.id) });
    void qc.invalidateQueries({ queryKey: keys.cards(current.id) });
  };
  const apply = useMutation({
    mutationFn: (id: string) => api.applyDesignTemplate(current.id, id),
    onSuccess: (r) => { toast(t("brand.tplApplied", { n: r.applied })); setApplying(null); refresh(); },
    onError: (e) => { toast(apiErrorText(e, t, "brand.saveFailed")); setApplying(null); },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.deleteDesignTemplate(current.id, id),
    onSuccess: () => { toast(t("brand.tplDeleted")); setDeleting(null); refresh(); },
    onError: (e) => { toast(apiErrorText(e, t, "brand.saveFailed")); setDeleting(null); },
  });

  if (ws.isLoading || list.isLoading) return <SkeletonBlocks rows={2} />;
  if (ws.error || list.error || !ws.data) return <ErrorBox error={list.error ?? ws.error} onRetry={() => { void list.refetch(); void ws.refetch(); }} />;

  if (view.mode === "edit") {
    return (
      <TemplateEditor
        ws={ws.data} initial={view.template} others={list.data ?? []} cards={cards.data ?? []} departments={has("departments")}
        onSaved={() => { toast(t("brand.tplSaved")); setView({ mode: "list" }); refresh(); }}
        onCancel={() => setView({ mode: "list" })}
      />
    );
  }

  const rows = sortTemplates(list.data ?? []);
  const companyCards = (cards.data ?? []).filter((c) => !c.is_company).length;
  return (
    <section className="pane" aria-label={t("brand.tplDesignsTitle")}>
      <div className="top">
        <div>
          <h2 style={{ fontSize: 18 }}>{t("brand.tplDesignsTitle")}</h2>
          <p className="sub">{t("brand.tplSub")}</p>
        </div>
        <button type="button" className="btn" onClick={() => setView({ mode: "edit", template: null })}><Icon name="plus" size="s" />{t("brand.tplNew")}</button>
      </div>
      {rows.length === 0 && (
        <Empty title={t("brand.tplEmptyTitle")} action={<button type="button" className="btn" onClick={() => setView({ mode: "edit", template: null })}>{t("brand.tplNew")}</button>}>{t("brand.tplEmptyText")}</Empty>
      )}
      <div className="g3">
        {rows.map((tpl) => (
          <TemplateCard
            key={tpl.id} tpl={tpl} ws={ws.data!}
            onEdit={() => setView({ mode: "edit", template: tpl })} onApply={() => setApplying(tpl)} onDelete={() => setDeleting(tpl)}
          />
        ))}
      </div>

      {applying && (
        <Dialog
          title={t("brand.tplApplyTitle")} onClose={() => setApplying(null)}
          footer={
            <>
              <button type="button" className="btn ghost" onClick={() => setApplying(null)}>{t("common.cancel")}</button>
              <button type="button" className="btn" disabled={apply.isPending} onClick={() => apply.mutate(applying.id)}>
                {t("brand.tplApplyConfirm", { n: applyCount(applying, companyCards) })}
              </button>
            </>
          }
        >
          <p>{t("brand.tplApplyText", { n: applyCount(applying, companyCards), name: applying.name })}</p>
        </Dialog>
      )}
      {deleting && (
        <Dialog
          title={t("brand.tplDeleteTitle")} onClose={() => setDeleting(null)}
          footer={
            <>
              <button type="button" className="btn ghost" onClick={() => setDeleting(null)}>{t("common.cancel")}</button>
              <button type="button" className="btn danger" disabled={remove.isPending} onClick={() => remove.mutate(deleting.id)}>{t("brand.tplDelete")}</button>
            </>
          }
        >
          <p>{t("brand.tplDeleteText")}</p>
        </Dialog>
      )}
    </section>
  );
}

/** One saved template: a small card in its design, the lock badge, who it is for and its actions. */
function TemplateCard({ tpl, ws, onEdit, onApply, onDelete }: { tpl: DesignTemplate; ws: WorkspaceDetail; onEdit: () => void; onApply: () => void; onDelete: () => void }) {
  const { t, locale } = useI18n();
  const b = useMemo(() => fullBrand(ws.brand), [ws.brand]);
  const brandName = b.company_name || ws.name;
  const companyBrand = useMemo(() => toCompanyBrand({ ...b, company_name: brandName }), [b, brandName]);
  const brand = useBrandInfo(companyBrand) ?? companyBrand;
  const data = useMemo(() => ({ ...brandCardData(b, brandName, PEOPLE[0].id, brand, locale), design: designOf(tpl) }), [b, brandName, brand, locale, tpl]);
  const who = audienceText(tpl);
  return (
    <div className="panel" style={{ padding: 12, display: "grid", gap: 10 }}>
      <div style={{ pointerEvents: "none", justifySelf: "center" }} aria-hidden="true">
        <Scaled width={150} ratio={1.45}><CardView data={data} mode="preview" playKey={0} /></Scaled>
      </div>
      <div className="row" style={{ flexWrap: "wrap" }}>
        <b dir="auto">{tpl.name}</b>
        <span className="grow" />
        {tpl.locked ? <span className="pill dark"><Icon name="lock" size="s" />{t("brand.tplLocked")}</span> : <span className="pill">{t("brand.tplOpen")}</span>}
      </div>
      <div className="hint" dir="auto">
        {t(who.key, who.values)}
        {tpl.members !== null && <> &middot; {t("brand.tplCards", { n: tpl.members })}</>}
      </div>
      <div className="row" style={{ flexWrap: "wrap" }}>
        <button type="button" className="btn sm" onClick={onApply}>{t("brand.tplApply")}</button>
        <button type="button" className="btn ghost sm" onClick={onEdit}>{t("brand.tplEdit")}</button>
        <button type="button" className="btn ghost sm danger" onClick={onDelete}>{t("brand.tplDelete")}</button>
      </div>
    </div>
  );
}

/** Make or change a template: its name, who it is for, the lock and the design (the same picker the card editor uses). */
function TemplateEditor({ ws, initial, others, cards, departments, onSaved, onCancel }: {
  ws: WorkspaceDetail;
  initial: DesignTemplate | null;
  others: DesignTemplate[];
  cards: Card[];
  departments: boolean;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const deptList = useDepartments(ws.id, departments);
  const [form, setForm] = useState<TemplateForm>(() => formOf(initial));
  const [source, setSource] = useState<"scratch" | "card">("scratch");
  const [fromCard, setFromCard] = useState("");
  const [design, setDesign] = useState(() => (initial ? designOf(initial) : normalizeDesign(ws.brand.design)));
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [replay, setReplay] = useState(0);
  void replay;

  const problems = formProblems(form);
  const taken = others.some((o) => o.id !== initial?.id && o.name.toLowerCase() === form.name.trim().toLowerCase());
  const companyBrand = useMemo(() => toCompanyBrand(ws.brand), [ws.brand]);
  const who = PEOPLE[0];
  const sampleCard = useMemo<Card>(
    () => ({
      id: "template", workspace_id: ws.id, owner: null, public_code: "sample", public_url: "", slug: null, status: "draft",
      name: who.name, title: who.title, company: ws.brand.company_name || ws.name, address: "", photo_url: null,
      save_contact: true, vc: { company: true, photo: true, phones: true, emails: true, urls: true, social: true, addr: true, note: "" },
      design, items: SAMPLE_ITEMS as Card["items"], created_at: "", updated_at: "", stats: { views: 0, scans: 0, saves: 0, leads: 0 },
    }),
    [design, who, ws.brand.company_name, ws.id, ws.name],
  );
  const ed: EditorApi = {
    card: sampleCard,
    draft: { name: sampleCard.name, title: sampleCard.title, company: sampleCard.company, address: "", save_contact: true, vc: sampleCard.vc, design, items: sampleCard.items },
    update: (p) => p.design && setDesign(normalizeDesign(p.design)),
    patchNow: () => undefined,
    locked: false,
    icons: [],
    setPhoto: () => undefined,
    setCover: () => undefined,
    canCover: false,
    brand: companyBrand,
    replay: () => setReplay((n) => n + 1),
  };
  const set = (patch: Partial<TemplateForm>) => setForm((f) => ({ ...f, ...patch }));
  const copying = !initial && source === "card";

  async function save() {
    setTried(true);
    if (Object.keys(problems).length || taken || (copying && !fromCard)) return;
    setBusy(true);
    setErr(null);
    try {
      const body = bodyOf(form, copying ? null : templateDesign(design as unknown as Record<string, unknown>), copying ? fromCard : undefined);
      if (initial) await api.updateDesignTemplate(ws.id, initial.id, body);
      else await api.createDesignTemplate(ws.id, body);
      onSaved();
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  }

  const title = initial ? t("brand.tplEditTitle") : t("brand.tplNewTitle");
  return (
    <section className="panel card" aria-label={title}>
      <div className="head">
        <h2>{title}</h2>
        <button type="button" className="btn ghost sm" onClick={onCancel}>{t("brand.tplBack")}</button>
      </div>

      <label>
        {t("brand.tplName")}
        <input dir="auto" value={form.name} maxLength={60} onChange={(e) => set({ name: e.target.value })} aria-invalid={tried && (!!problems.name || taken)} />
        <span className="hint">{t("brand.tplNameHint")}</span>
        {tried && problems.name && <span className="err" role="alert">{t(problems.name)}</span>}
        {tried && !problems.name && taken && <span className="err" role="alert">{t("brand.tplNameTaken")}</span>}
      </label>

      <label>
        {t("brand.tplAudience")}
        <select value={form.audience} onChange={(e) => set({ audience: e.target.value as TemplateAudience, locked: e.target.value === "none" ? false : form.locked })}>
          {audiencesOffered(departments).map((a) => <option key={a} value={a}>{t(AUDIENCE_LABEL[a])}</option>)}
        </select>
        {!departments && <span className="hint">{t("brand.tplDeptEnterprise")}</span>}
        {form.audience !== "none" && <span className="hint">{t("brand.tplAudNote")}</span>}
      </label>
      {form.audience === "department" && (
        <label>
          {t("brand.tplDept")}
          <select value={form.department_id} onChange={(e) => set({ department_id: e.target.value })} aria-invalid={tried && !!problems.department}>
            <option value="">{t("brand.tplDeptPick")}</option>
            {(deptList.data ?? []).map((d) => <option key={d.id} value={d.id} dir="auto">{d.name}</option>)}
          </select>
          {tried && problems.department && <span className="err" role="alert">{t(problems.department)}</span>}
        </label>
      )}

      <div className="pane">
        <ToggleRow first title={t("brand.tplLock")} hint={form.audience === "none" ? t("brand.tplLockNeedsAudience") : t("brand.tplLockHint")} checked={form.locked} disabled={form.audience === "none"} onChange={(v) => set({ locked: v })} />
      </div>

      {!initial && (
        <div className="seg" role="group" aria-label={t("brand.tplDesign")}>
          <button type="button" aria-pressed={source === "scratch"} onClick={() => setSource("scratch")}>{t("brand.tplFromScratch")}</button>
          <button type="button" aria-pressed={source === "card"} onClick={() => setSource("card")}>{t("brand.tplFromCard")}</button>
        </div>
      )}
      {copying ? (
        <label>
          {t("brand.tplPickCard")}
          <select value={fromCard} onChange={(e) => setFromCard(e.target.value)} aria-invalid={tried && !fromCard}>
            <option value="">{t("brand.tplPickCard")}</option>
            {cards.map((c) => <option key={c.id} value={c.id} dir="auto">{c.name || c.public_code}</option>)}
          </select>
          <span className="hint">{cards.length === 0 ? t("brand.tplNoCards") : t("brand.tplPickCardHint")}</span>
        </label>
      ) : (
        <div className="pane">
          <div className="sechead">{t("brand.tplDesign")}</div>
          <div className={ops.wizardBox}><DesignTab ed={ed} /></div>
        </div>
      )}

      {err !== null && err !== undefined && (err instanceof ApiError ? <div className="notice bad" role="alert"><div className="grow">{apiFirstFieldText(err, t)}</div></div> : <ErrorBox error={err} />)}
      <div className="row">
        <button type="button" className="btn" disabled={busy} onClick={() => void save()}>{busy ? t("common.saving") : initial ? t("brand.tplSaveChanges") : t("brand.tplCreate")}</button>
        <button type="button" className="btn ghost" disabled={busy} onClick={onCancel}>{t("common.cancel")}</button>
      </div>
    </section>
  );
}
