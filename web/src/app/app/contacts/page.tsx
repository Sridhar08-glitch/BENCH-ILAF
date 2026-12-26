"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Icon } from "@/components/Icon";
import { ErrorBox, PageHead, SkeletonBlocks, useToast } from "@/components/app/ui";
import Link from "next/link";
import { useWs } from "@/components/app/WorkspaceContext";
import { EmptyState } from "@/components/guide/EmptyState";
import { TourButton } from "@/components/guide/TourButton";
import { announce } from "@/lib/guide/api";
import { LeadDrawer } from "@/components/crm/LeadDrawer";
import { LEAD_TONE, LeadBoard } from "@/components/leads/LeadBoard";
import { StatStrip } from "@/components/leads/StatStrip";
import { PlacesView } from "@/components/leads/PlacesView";
import ls from "@/components/leads/leads.module.css";
import s from "@/components/crm/crm.module.css";
import { Check, Dialog } from "@/components/ops/shared";
import { ChipPick, FloatField } from "@/components/ui/FloatField";
import { quickDate, quickKeyOf } from "@/lib/crm/quickDates";
import { isolate } from "@/lib/crm/bidi";
import { crm } from "@/lib/crm/api";
import { FOLLOW_UPS, NO_FILTERS, SOURCES, STATUSES, bulkSummary, filterCount, followUpState, leadQuery, nextAction, rangeProblem, statusName, whatsappUrl, type LeadFilters, type Tab } from "@/lib/crm/leads";
import type { Person } from "@/lib/crm/types";
import { useDebounced } from "@/lib/icons-client";
import { useCards } from "@/lib/hooks";
import { ShareHint } from "@/components/app/ShareHint";
import { showSharedBadge } from "@/lib/sharing/contacts";
import { api } from "@/lib/api";
import { apiErrorText, apiFieldText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { reachedBy } from "@/lib/leads";
import { MAX_BULK, allSelected, pruneSelection, selectAll, toggleId } from "@/lib/ops/bulk";
import type { Lead, LeadStatus } from "@/lib/types";

const PAGE = 50;
const COLS = "26px minmax(0,1.6fr) minmax(0,.9fr) minmax(0,1fr) 200px";

type Pending = { kind: "assign"; to: Person | null } | { kind: "status"; status: LeadStatus };

export default function ContactsPage() {
  const { current, isManager, isCompany, permitted, role } = useWs();
  // Owners, admins and employees ticked "view leads" work the company's contacts: assign, filter by person, export. Notes stay with owners and admins.
  const canLeads = permitted("view_leads");
  const { t, number } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>("all");
  const [f, setF] = useState<LeadFilters>(NO_FILTERS);
  const [page, setPage] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [withNotes, setWithNotes] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [truncated, setTruncated] = useState(false);
  const [exportError, setExportError] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [view, setView] = useState<"table" | "board" | "map">("table");
  const [savingProfile, setSavingProfile] = useState(false);
  const dq = useDebounced(f.q.trim(), 300);

  // Links from e-mails: ?assignee=me, ?assignee=none and ?lead=<id>.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const a = p.get("assignee");
    if (a === "me") setTab("mine");
    else if (a === "none" && canLeads) setTab("unassigned");
    const id = p.get("lead");
    if (id) setOpenId(id);
    // The reminder e-mail links to ?follow_up=overdue.
    const fu = p.get("follow_up");
    if (fu === "overdue" || fu === "today" || fu === "pending" || fu === "none") setF((x) => ({ ...x, follow_up: fu }));
  }, [canLeads]);

  const filters = useMemo(() => ({ ...f, q: dq }), [f, dq]);
  const query = leadQuery(filters, tab, page, PAGE);
  const leads = useQuery({ queryKey: ["lead-list", current.id, query], queryFn: () => crm.leads(current.id, query), placeholderData: (p) => p });
  // The map view asks for the contacts that say where they were met (the newest 200), whatever page of the table is open.
  const mapOn = view === "map";
  const places = useQuery({ queryKey: ["lead-list", current.id, "map", { ...leadQuery(filters, tab, 0, 200), met: 1 }], queryFn: () => crm.leads(current.id, { ...leadQuery(filters, tab, 0, 200), met: 1 }), enabled: mapOn });
  const cards = useCards(current.id);
  const facets = useQuery({ queryKey: ["lead-facets", current.id], queryFn: () => crm.leadFacets(current.id), staleTime: 60_000 });
  const settings = useQuery({ queryKey: ["lead-settings", current.id], queryFn: () => api.leadSettings(current.id), enabled: isCompany && role === "employee", staleTime: 60_000 });
  const people = useQuery({ queryKey: ["lead-assignees", current.id], queryFn: () => crm.assignees(current.id), enabled: isCompany && canLeads, staleTime: 60_000 });
  // The number on every status tile: contacts with that status for the same tab, card, source, person and dates (the status filter itself is left out).
  const counts = useQueries({
    queries: STATUSES.map((st) => {
      const q = leadQuery({ ...f, q: dq, status: st.k }, tab, 0, 1);
      return { queryKey: ["lead-list", current.id, "count", st.k, q], queryFn: () => crm.leads(current.id, q), staleTime: 30_000 };
    }),
  });

  // Only owners and admins can ask for the internal notes; an employee's file never carries them.
  async function downloadCsv() {
    setExportError("");
    setTruncated(false);
    setDownloading(true);
    try {
      const r = await crm.downloadLeadsCsv(current.id, query, isManager && withNotes);
      if (r.truncated) setTruncated(true);
      else {
        setExporting(false);
        announce("export_done");
      }
    } catch (e) {
      setExportError(apiErrorText(e, t, "err.generic"));
    } finally {
      setDownloading(false);
    }
  }

  const rows = leads.data?.results ?? [];
  const total = leads.data?.count ?? 0;
  const ids = rows.map((l) => l.id);
  useEffect(() => setPicked((p) => pruneSelection(p, ids)), [leads.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["lead-list", current.id] });
    void qc.invalidateQueries({ queryKey: ["leads", current.id] });
  };
  const change = useMutation({
    mutationFn: (v: { id: string; status: LeadStatus }) => crm.patchLead(v.id, { status: v.status }),
    onSuccess: refresh,
    onError: () => toast(t("contacts.statusFailed")),
  });
  const bulk = useMutation({
    mutationFn: (p: Pending) =>
      p.kind === "assign"
        ? crm.bulkLeads(current.id, { action: "assign", ids: picked, assignee_id: p.to?.id ?? null })
        : crm.bulkLeads(current.id, { action: "status", ids: picked, status: p.status }),
    onSuccess: (r) => {
      toast(bulkSummary(r, t));
      setPending(null);
      setPicked([]);
      refresh();
    },
    onError: (e) => {
      setPending(null);
      toast(apiErrorText(e, t, "contacts.bulkFailed"));
    },
  });

  function set<K extends keyof LeadFilters>(k: K, v: LeadFilters[K]) {
    setF((x) => ({ ...x, [k]: v }));
    setPage(0);
  }
  const problem = rangeProblem(f, t);
  const nFilters = filterCount(f);
  const filtered = !!dq || nFilters > 0 || tab !== "all";
  const emptyTitle = filtered ? t("contacts.emptyFiltered") : t("contacts.emptyNone");
  const peopleList = people.data ?? [];
  const pickedCount = t("contacts.count", { n: picked.length });
  // The board takes the place of the table rows; loading, errors and the empty state stay in the table panel.
  const boardOn = view === "board" && !leads.isLoading && !leads.error && rows.length > 0;

  return (
    <div className="view">
      <PageHead title={canLeads ? t("contacts.title") : t("contacts.titleMine")} sub={t("contacts.sub")}>
        <TourButton />
        <AddContactMenu onSaveProfile={() => setSavingProfile(true)} />
        {canLeads && <button type="button" className="btn ghost" data-guide="contacts-export" onClick={() => { setTruncated(false); setExportError(""); setExporting(true); }}><Icon name="download" size="s" />{t("contacts.exportCsv")}</button>}
      </PageHead>

      <ShareHint />
      {role === "employee" && isCompany && settings.data?.admin_sees_all && (
        <div className="notice" role="note"><Icon name="lock" /><div className="grow">{t("contacts.adminAllNotice")}</div></div>
      )}

      <StatStrip
        label={t("contacts.statsAria")}
        stats={(() => {
          const n = (i: number) => counts[i]?.data?.count ?? 0;
          const sum = STATUSES.reduce((a, _, i) => a + n(i), 0);
          return STATUSES.map((st, i) => ({
            key: st.k, label: t(st.t), value: n(i), tone: LEAD_TONE[st.k], share: sum > 0 ? (n(i) / sum) * 100 : 0,
            pressed: f.status === st.k, onClick: () => set("status", f.status === st.k ? "" : st.k),
          }));
        })()}
      />

      {isCompany && (
        <div className="seg" role="group" aria-label={t("contacts.view")} style={{ alignSelf: "flex-start" }} data-guide="contacts-tabs">
          <button type="button" aria-pressed={tab === "all"} onClick={() => { setTab("all"); setPage(0); }}>{canLeads ? t("contacts.tabAll") : t("contacts.tabAllMine")}</button>
          <button type="button" aria-pressed={tab === "mine"} onClick={() => { setTab("mine"); setPage(0); }}>{canLeads ? t("contacts.tabMine") : t("contacts.tabGiven")}</button>
          {canLeads && <button type="button" aria-pressed={tab === "unassigned"} onClick={() => { setTab("unassigned"); setPage(0); }}>{t("contacts.tabUnassigned")}</button>}
        </div>
      )}

      <div className={s.filters} data-guide="contacts-filters">
        <label className={`search ${s.grow2}`} style={{ flexDirection: "row" }}>
          <Icon name="search" size="s" />
          <input value={f.q} onChange={(e) => set("q", e.target.value)} placeholder={t("contacts.searchPlaceholder")} aria-label={t("contacts.searchAria")} dir="auto" />
        </label>
        <label>{t("contacts.status")}
          <select value={f.status} onChange={(e) => set("status", e.target.value)}>
            <option value="">{t("contacts.allStatuses")}</option>
            {STATUSES.map((st) => <option key={st.k} value={st.k}>{t(st.t)}</option>)}
          </select>
        </label>
        {canLeads && isCompany && tab === "all" && (
          <label>{t("contacts.assignedTo")}
            <select value={f.assignee} onChange={(e) => set("assignee", e.target.value)}>
              <option value="">{t("contacts.anyone")}</option>
              {peopleList.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        )}
        <label>{t("contacts.source")}
          <select value={f.source} onChange={(e) => set("source", e.target.value)}>
            <option value="">{t("contacts.allSources")}</option>
            {SOURCES.map((x) => <option key={x.k} value={x.k}>{t(x.t)}</option>)}
          </select>
        </label>
        {(facets.data?.categories.length ?? 0) > 0 && (
          <label>{t("contacts.category")}
            <select value={f.category} onChange={(e) => set("category", e.target.value)}>
              <option value="">{t("contacts.allCategories")}</option>
              {facets.data?.categories.map((c) => <option key={c.name} value={c.name}>{c.name} ({c.count})</option>)}
            </select>
          </label>
        )}
        <label>{t("contacts.followUpFilter")}
          <select value={f.follow_up} onChange={(e) => set("follow_up", e.target.value as LeadFilters["follow_up"])}>
            <option value="">{t("contacts.fuAny")}</option>
            {FOLLOW_UPS.map((x) => <option key={x.k} value={x.k}>{t(x.t)}</option>)}
          </select>
        </label>
        {(cards.data?.length ?? 0) > 1 && (
          <label>{t("contacts.card")}
            <select value={f.card} onChange={(e) => set("card", e.target.value)}>
              <option value="">{t("contacts.allCards")}</option>
              {cards.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        )}
        <label className={s.dateLabel}>{t("contacts.from")}<input type="date" value={f.from} max={f.to || undefined} onChange={(e) => set("from", e.target.value)} /></label>
        <label className={s.dateLabel}>{t("contacts.to")}<input type="date" value={f.to} min={f.from || undefined} onChange={(e) => set("to", e.target.value)} /></label>
        {(nFilters > 0 || f.q) && <button type="button" className="btn ghost sm" onClick={() => { setF(NO_FILTERS); setPage(0); }}>{t("contacts.clearFilters")}</button>}
      </div>
      {problem && <span className="err" role="alert">{problem}</span>}

      {picked.length > 0 && (
        <div className={s.bulk} role="region" aria-label={t("contacts.selectionActions")}>
          <b aria-live="polite">{t("contacts.nSelected", { n: picked.length })}</b>
          <span style={{ flex: 1 }} />
          {canLeads && isCompany && (
            <select aria-label={t("contacts.assignSelectedAria")} value="" onChange={(e) => e.target.value && setPending({ kind: "assign", to: e.target.value === "none" ? null : (peopleList.find((p) => p.id === e.target.value) ?? null) })}>
              <option value="">{t("contacts.assignTo")}</option>
              <option value="none">{t("contacts.nobodyUnassign")}</option>
              {peopleList.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
          <select aria-label={t("contacts.setStatusAria")} value="" onChange={(e) => e.target.value && setPending({ kind: "status", status: e.target.value as LeadStatus })}>
            <option value="">{t("contacts.setStatus")}</option>
            {STATUSES.map((st) => <option key={st.k} value={st.k}>{t(st.t)}</option>)}
          </select>
          <button type="button" className={s.link} onClick={() => setPicked([])}>{t("contacts.clear")}</button>
        </div>
      )}

      <div className={ls.viewRow}>
        <div className="seg" role="group" aria-label={t("contacts.viewAria")}>
          <button type="button" aria-pressed={view === "table"} onClick={() => setView("table")}>{t("contacts.viewTable")}</button>
          <button type="button" aria-pressed={view === "board"} onClick={() => setView("board")}>{t("contacts.viewBoard")}</button>
          <button type="button" aria-pressed={mapOn} onClick={() => setView("map")}>{t("contacts.viewMap")}</button>
        </div>
        <span className="hint">{t("contacts.count", { n: mapOn ? (places.data?.count ?? 0) : total })}</span>
      </div>

      {mapOn && <PlacesView rows={places.data?.results ?? []} total={places.data?.count ?? 0} loading={places.isLoading} error={places.error} onRetry={() => void places.refetch()} onOpen={setOpenId} />}

      {boardOn && (
        <LeadBoard rows={rows} onOpen={setOpenId} onStatus={(id, status) => change.mutate({ id, status })} />
      )}

      <div className="panel card" data-guide="contacts-list" hidden={mapOn || (boardOn && total <= PAGE)}>
        <div className="trow h" style={{ ["--cols" as string]: COLS }} hidden={boardOn}>
          <Check checked={allSelected(picked, ids)} indeterminate={picked.length > 0 && !allSelected(picked, ids)} onChange={(on) => setPicked(selectAll(ids, on))} label={t("contacts.selectAllPage")} />
          <span>{t("contacts.colContact")}</span><span className="hide-sm">{t("contacts.colReachedBy")}</span><span className="hide-sm">{t("contacts.assignedTo")}</span><span>{t("contacts.colNext")}</span>
        </div>
        {leads.isLoading ? (
          <SkeletonBlocks rows={4} />
        ) : leads.error ? (
          <ErrorBox error={leads.error} onRetry={() => void leads.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState
            title={emptyTitle}
            helpSlug={filtered ? undefined : "exchange-contacts-and-leads"}
            action={filtered ? undefined : <Link className="btn sm" href="/app/share">{t("guide.empty.contactsAction")}</Link>}
          >{filtered ? t("contacts.emptyFilteredText") : t("contacts.emptyNoneText")}</EmptyState>
        ) : boardOn ? null : (
          rows.map((l) => (
            <LeadRow
              key={l.id}
              lead={l}
              checked={picked.includes(l.id)}
              onCheck={() => setPicked((p) => (p.length >= MAX_BULK && !p.includes(l.id) ? p : toggleId(p, l.id)))}
              onOpen={() => setOpenId(l.id)}
              onStatus={(st) => change.mutate({ id: l.id, status: st })}
            />
          ))
        )}
        {total > PAGE && (
          <div className="row" style={{ justifyContent: "space-between" }}>
            <span className="hint">{t("contacts.pageRange", { from: number(page * PAGE + 1), to: number(Math.min(total, (page + 1) * PAGE)), total: number(total) })}</span>
            <div className="row">
              <button type="button" className="btn ghost sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>{t("common.previous")}</button>
              <button type="button" className="btn ghost sm" disabled={(page + 1) * PAGE >= total} onClick={() => setPage((p) => p + 1)}>{t("common.next")}</button>
            </div>
          </div>
        )}
      </div>

      {savingProfile && <SaveProfileDialog ws={current.id} onClose={() => setSavingProfile(false)} onSaved={(id) => { refresh(); void qc.invalidateQueries({ queryKey: ["lead-facets", current.id] }); setSavingProfile(false); setOpenId(id); }} />}

      {openId && <LeadDrawer id={openId} ws={current.id} canAssign={canLeads && isCompany} people={peopleList} onClose={() => setOpenId(null)} />}

      {pending && (
        <Dialog
          title={pending.kind === "assign"
            ? (pending.to ? t("contacts.assignTitle", { count: pickedCount, name: isolate(pending.to.name) }) : t("contacts.unassignTitle", { count: pickedCount }))
            : t("contacts.statusTitle", { count: pickedCount, status: statusName(pending.status, t) })}
          onClose={() => setPending(null)}
          footer={
            <>
              <button type="button" className="btn ghost" onClick={() => setPending(null)}>{t("common.cancel")}</button>
              <button type="button" className="btn" disabled={bulk.isPending} onClick={() => bulk.mutate(pending)}>{bulk.isPending ? t("contacts.working") : t("common.confirm")}</button>
            </>
          }
        >
          <p>{pending.kind === "assign" && pending.to ? t("contacts.assignNote", { name: isolate(pending.to.name) }) : t("contacts.skippedNote")}</p>
        </Dialog>
      )}

      {exporting && (
        <Dialog title={t("contacts.exportTitle")} icon="download" onClose={() => setExporting(false)} footer={
          <>
            <button type="button" className="btn ghost" onClick={() => setExporting(false)}>{t("common.close")}</button>
            <button type="button" className="btn" disabled={downloading} onClick={() => void downloadCsv()}>{downloading ? t("contacts.working") : t("common.download")}</button>
          </>
        }>
          <p>{t("contacts.exportText", { count: t("contacts.count", { n: total }) })}</p>
          {isManager && <label className="chkrow"><input type="checkbox" className="chk" checked={withNotes} onChange={(e) => setWithNotes(e.target.checked)} />{t("contacts.includeNotes")}</label>}
          {truncated && <div className="notice warn" role="status"><Icon name="alert" /><div className="grow">{t("contacts.exportTruncated")}</div></div>}
          {exportError && <span className="err" role="alert">{exportError}</span>}
        </Dialog>
      )}
    </div>
  );
}

const initials = (name: string) => name.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase();

/** "Add contact": the ways to put a contact in the list by hand. For now: scan a paper card (it opens inside Contacts). */
function AddContactMenu({ onSaveProfile }: { onSaveProfile: () => void }) {
  const { t } = useI18n();
  return (
    <details className="addmenu" style={{ position: "relative" }}>
      <summary className="btn" style={{ listStyle: "none", cursor: "pointer" }} data-guide="contacts-add"><Icon name="adduser" size="s" />{t("contacts.addMenu")}</summary>
      <div className="panel card" style={{ position: "absolute", insetInlineEnd: 0, zIndex: 20, minWidth: 260, marginBlockStart: 6, padding: 8 }}>
        <button type="button" className="btn ghost block" style={{ justifyContent: "flex-start", textAlign: "start" }} onClick={onSaveProfile}>
          <Icon name="qr" size="s" />
          <span><b style={{ display: "block" }}>{t("contacts.saveProfileMenu")}</b><small className="hint">{t("contacts.saveProfileHint")}</small></span>
        </button>
        <Link href="/app/contacts/scan" className="btn ghost block" style={{ justifyContent: "flex-start", textAlign: "start" }}>
          <Icon name="scan" size="s" />
          <span><b style={{ display: "block" }}>{t("contacts.addScan")}</b><small className="hint">{t("contacts.addScanHint")}</small></span>
        </Link>
      </div>
    </details>
  );
}

function LeadRow({ lead: l, checked, onCheck, onOpen, onStatus }: { lead: Lead; checked: boolean; onCheck: () => void; onOpen: () => void; onStatus: (s: LeadStatus) => void }) {
  const { t, date } = useI18n();
  const { role, isCompany } = useWs();
  const meta = [
    l.card_name,
    date(l.created_at, { day: "numeric", month: "short" }),
    (l.note_count ?? 0) > 0 ? t("contacts.nNotes", { n: l.note_count ?? 0 }) : "",
  ].filter(Boolean);
  return (
    <div className="trow" style={{ ["--cols" as string]: COLS }}>
      <Check checked={checked} onChange={onCheck} label={t("contacts.selectName", { name: l.name })} />
      <div className="who2">
        <span className="ini">{initials(l.name) || "?"}</span>
        <div style={{ minWidth: 0 }}>
          <button type="button" className={s.rowBtn} onClick={onOpen} aria-label={t("contacts.openName", { name: l.name })}><b dir="auto">{l.name}</b></button>
          <div className="hint"><bdi>{meta[0]}</bdi>{meta.slice(1).map((m) => <span key={m}> &middot; {m}</span>)}</div>
          <div className="only-sm hint" style={{ overflowWrap: "anywhere" }} dir="auto">{[l.company, l.email, l.phone].filter(Boolean).join(" · ")}</div>
          {l.assignee && <div className="only-sm hint">{t("contacts.assignedToName", { name: l.assignee.name })}</div>}
          <RowPills lead={l} />
          {showSharedBadge(l, role, isCompany) && <div style={{ marginBlockStart: 2 }}><span className="pill accent" title={t("contacts.sharedBadgeTip")}>{t("contacts.sharedBadge")}</span></div>}
          {l.note && <div className="hint" style={{ overflowWrap: "anywhere" }} dir="auto">{t("contacts.quoted", { text: l.note })}</div>}
        </div>
      </div>
      <span className="via hide-sm">{reachedBy(l, t)}</span>
      <span className="hide-sm">
        {l.assignee ? (
          <span className={s.assignee}><span className="ini">{initials(l.assignee.name)}</span><span dir="auto">{l.assignee.name}</span></span>
        ) : <span className="hint">{t("contacts.nobody")}</span>}
      </span>
      <RowAction lead={l} onOpen={onOpen} onStatus={onStatus} />
    </div>
  );
}

/** The one next step of a contact as its button, with the status select and the rest behind "More". */
function RowAction({ lead: l, onOpen, onStatus }: { lead: Lead; onOpen: () => void; onStatus: (s: LeadStatus) => void }) {
  const { t } = useI18n();
  const next = nextAction(l);
  const primary = next.href ? (
    <a className="btn sm" href={next.href} target="_blank" rel="noopener noreferrer" data-next={next.kind}><Icon name="chat" size="s" />{t(next.label)}</a>
  ) : (
    <button type="button" className="btn sm" data-next={next.kind} onClick={() => (next.kind === "markWon" ? onStatus("won") : onOpen())}>
      <Icon name={next.kind === "markWon" ? "check" : next.kind === "setFollowUp" ? "clock" : "arrow"} size="s" />{t(next.label)}
    </button>
  );
  return (
    <div className={s.rowAct}>
      {primary}
      <details className="addmenu" style={{ position: "relative" }}>
        <summary className="btn ghost sm" style={{ listStyle: "none", cursor: "pointer" }} aria-label={t("contacts.moreFor", { name: l.name })}>{t("contacts.more")}</summary>
        <div className="panel card" style={{ position: "absolute", insetInlineEnd: 0, zIndex: 20, minWidth: 220, marginBlockStart: 6, padding: 8, display: "grid", gap: 8 }}>
          <button type="button" className="btn ghost block" style={{ justifyContent: "flex-start" }} onClick={onOpen}><Icon name="user" size="s" />{t("contacts.nextOpen")}</button>
          <label className="hint" style={{ display: "grid", gap: 4 }}>
            {t("contacts.status")}
            <select value={l.status} onChange={(e) => onStatus(e.target.value as LeadStatus)} aria-label={t("contacts.statusFor", { name: l.name })}>
              {STATUSES.map((st) => <option key={st.k} value={st.k}>{t(st.t)}</option>)}
            </select>
          </label>
        </div>
      </details>
    </div>
  );
}

/** The category, the follow-up date and a WhatsApp link under a contact's name. */
function RowPills({ lead: l }: { lead: Lead }) {
  const { t, date } = useI18n();
  const wa = whatsappUrl(l.phone);
  const state = l.status === "won" || l.status === "lost" ? "none" : followUpState(l.follow_up_at);
  if (!l.category && state === "none" && !wa) return null;
  const day = l.follow_up_at ? date(l.follow_up_at, { day: "numeric", month: "short" }) : "";
  return (
    <div className={s.pills}>
      {l.category && <span className="pill accent" dir="auto">{l.category}</span>}
      {state === "overdue" && <span className="pill bad">{t("contacts.fuPillOverdue", { date: day })}</span>}
      {state === "today" && <span className="pill warn">{t("contacts.fuPillToday")}</span>}
      {state === "later" && <span className="pill">{t("contacts.fuPillDue", { date: day })}</span>}
      {wa && <a className={s.wa} href={wa} target="_blank" rel="noopener noreferrer" aria-label={t("contacts.whatsapp")}><Icon name="chat" size="s" />{t("contacts.whatsapp")}</a>}
    </div>
  );
}

/** Save a BENCH profile (its link or code) as a contact, with an optional category and follow-up date. */
function SaveProfileDialog({ ws, onClose, onSaved }: { ws: string; onClose: () => void; onSaved: (id: string) => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [card, setCard] = useState("");
  const [category, setCategory] = useState("");
  const [followUp, setFollowUp] = useState("");
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => crm.saveProfile(ws, { card: card.trim(), ...(category.trim() ? { category: category.trim() } : {}), ...(followUp ? { follow_up_at: followUp } : {}) }),
    onSuccess: (lead) => {
      toast(t("contacts.saveProfileDone"));
      onSaved(lead.id);
    },
    onError: (e) => setError(apiFieldText(e, "card", t) ?? apiFieldText(e, "follow_up_at", t) ?? apiErrorText(e, t, "contacts.saveFailed")),
  });
  const cats = [t("contacts.catPotential"), t("contacts.catPartner"), t("contacts.catSupplier"), t("contacts.catFriend")];
  const quick = quickKeyOf(followUp);
  return (
    <Dialog
      title={t("contacts.saveProfileTitle")}
      description={t("contacts.saveProfileHelp")}
      icon="qr"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>{t("common.cancel")}</button>
          <button type="button" className="btn" disabled={save.isPending || !card.trim()} onClick={() => { setError(""); save.mutate(); }}>{save.isPending ? t("contacts.working") : t("contacts.saveProfileAction")}</button>
        </>
      }
    >
      <FloatField label={t("contacts.saveProfileField")} error={error}>
        <input value={card} onChange={(e) => setCard(e.target.value)} placeholder={t("contacts.saveProfilePlaceholder")} className="ltr" dir="ltr" autoComplete="off" data-autofocus />
      </FloatField>
      <ChipPick label={t("contacts.category")} value={category} options={cats.map((x) => ({ key: x, label: x }))} onPick={setCategory} />
      <ChipPick
        label={t("contacts.followUp")}
        value={quick}
        options={[{ key: "tomorrow" as const, label: t("contacts.whenTomorrow") }, { key: "week" as const, label: t("contacts.whenWeek") }, { key: "two_weeks" as const, label: t("contacts.whenTwoWeeks") }]}
        onPick={(k) => setFollowUp(k ? quickDate(k) : "")}
      />
    </Dialog>
  );
}
