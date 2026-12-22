"use client";

// The list view of the People page: seats, search and filters, selectable rows and the floating bulk bar.
// Every action of the old Team page is here (role, department, status, resend, reassign, remove, bulk) and the bulk bar gains "Resend invites".
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Icon } from "@/components/Icon";
import { DotsLoader } from "@/components/app/BrandDots";
import { Empty, ErrorBox, SkeletonBlocks, useToast } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { EmptyState } from "@/components/guide/EmptyState";
import { BulkActionDialog, type BulkOptions } from "@/components/ops/BulkActionDialog";
import { ReassignDialog } from "@/components/ops/ReassignDialog";
import { RemoveDialog } from "@/components/ops/RemoveDialog";
import { Check, ResultsDialog } from "@/components/ops/shared";
import ops from "@/components/ops/ops.module.css";
import { api } from "@/lib/api";
import { isolateLtr } from "@/lib/crm/bidi";
import { keys, useCards, useDepartments, useMembers } from "@/lib/hooks";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { tk, type MessageKey } from "@/lib/i18n";
import { allSelected, memberActions, memberSelectable, pruneSelection, selectAll, toggleId, type MemberAction } from "@/lib/ops/bulk";
import type { DepartmentFilter } from "@/lib/ops/departments";
import { NO_FILTERS, cardViews, filterPeople, resendResult, roleCounts, splitResend, type PeopleFilters, type RoleFilter } from "@/lib/people/people";
import { cardState, freeSeats, statusCounts, type StatusFilter } from "@/lib/team/team";
import type { BulkResult, Member, Role } from "@/lib/types";
import { AccessDialog } from "./AccessDialog";
import { FloatingBar } from "./FloatingBar";
import { COLS, MemberRow } from "./MemberRow";
import { ResendDialog } from "./ResendDialog";

const STATUS_FILTERS: { id: StatusFilter; label: MessageKey }[] = [
  { id: "all", label: tk("team.statusAll") },
  { id: "invited", label: tk("team.statusInvited") },
  { id: "active", label: tk("team.statusActive") },
  { id: "suspended", label: tk("team.statusSuspended") },
];
const ROLE_FILTERS: { id: RoleFilter; label: MessageKey }[] = [
  { id: "all", label: tk("team.roleAll") },
  { id: "admin", label: tk("team.roleAdmin") },
  { id: "employee", label: tk("team.roleEmployee") },
];

export function PeopleList({ initialDept = "all", onInvite }: { initialDept?: DepartmentFilter; onInvite: () => void }) {
  const { current, isManager, has, permitted } = useWs();
  const { t, number } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const members = useMembers(current.id, permitted("manage_team"));
  const cards = useCards(isManager ? current.id : "");
  const departments = useDepartments(current.id, isManager && current.kind === "company" && has("departments"));
  const sub = current.subscription;
  const isOwner = current.role === "owner";
  const [filters, setFilters] = useState<PeopleFilters>({ ...NO_FILTERS, dept: initialDept });
  const [err, setErr] = useState<unknown>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [bulk, setBulk] = useState<MemberAction | "resend" | null>(null);
  const [resending, setResending] = useState(false);
  const [bulkResult, setBulkResult] = useState<BulkResult | null>(null);
  const [removing, setRemoving] = useState<Member | null>(null);
  const [reassigning, setReassigning] = useState<Member | null>(null);
  const [accessing, setAccessing] = useState<Member | null>(null);
  const [dialogErr, setDialogErr] = useState<unknown>(null);

  const list = useMemo(() => members.data ?? [], [members.data]);
  const deptList = useMemo(() => departments.data ?? [], [departments.data]);
  const shown = useMemo(() => filterPeople(list, filters), [list, filters]);
  const counts = useMemo(() => statusCounts(list), [list]);
  const roles = useMemo(() => roleCounts(list), [list]);
  const selectableIds = useMemo(() => shown.filter((m) => memberSelectable(m, isOwner)).map((m) => m.id), [shown, isOwner]);
  const picked = useMemo(() => list.filter((m) => selected.includes(m.id)), [list, selected]);
  const set = (patch: Partial<PeopleFilters>) => setFilters((f) => ({ ...f, ...patch }));

  // Keep the selection to people who are still there and still match the filters.
  useEffect(() => {
    setSelected((sel) => {
      const next = pruneSelection(sel, selectableIds);
      return next.length === sel.length ? sel : next;
    });
  }, [selectableIds]);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: keys.members(current.id) });
    void qc.invalidateQueries({ queryKey: keys.cards(current.id) });
    void qc.invalidateQueries({ queryKey: keys.workspaces });
    void qc.invalidateQueries({ queryKey: keys.departments(current.id) });
    void qc.invalidateQueries({ queryKey: ["audit", current.id] });
  };

  const update = useMutation({
    mutationFn: (v: { id: string; role?: Role; status?: "active" | "suspended" }) => api.updateMember(current.id, v.id, { role: v.role, status: v.status }),
    onSuccess: () => { setErr(null); refresh(); },
    onError: setErr,
  });
  const setDept = useMutation({
    mutationFn: (v: { id: string; dept: string | null }) => api.updateMemberDepartment(current.id, v.id, v.dept),
    onSuccess: () => { setErr(null); refresh(); },
    onError: setErr,
  });
  const resend = useMutation({
    mutationFn: (id: string) => api.resendInvite(current.id, id),
    onSuccess: (m) => { toast(t("team.resentTo", { email: isolateLtr(m.email) })); setErr(null); refresh(); },
    onError: (e) => toast(apiErrorText(e, t, "team.resendFailed")),
  });
  const remove = useMutation({
    mutationFn: (v: { id: string; card: "keep" | "reassign" | "delete"; reassign_to: string | null }) => api.removeMember(current.id, v.id, { card: v.card, reassign_to: v.reassign_to }),
    onSuccess: (_r, v) => {
      toast(v.card === "delete" ? t("team.removedDeleted") : v.card === "reassign" ? t("team.removedReassigned") : t("team.removedKept"));
      setRemoving(null); setDialogErr(null); setErr(null); refresh();
    },
    onError: setDialogErr,
  });
  const reassign = useMutation({
    mutationFn: (v: { card: string; member: string | null; reset: boolean }) => api.reassignCard(v.card, v.member, v.reset),
    onSuccess: () => { toast(t("team.handedOver")); setReassigning(null); setDialogErr(null); refresh(); },
    onError: setDialogErr,
  });
  const runBulk = useMutation({
    mutationFn: (o: BulkOptions & { action: MemberAction; ids: string[] }) => api.bulkMembers(current.id, o),
    onSuccess: (r) => { setBulk(null); setDialogErr(null); setBulkResult(r); setSelected([]); refresh(); },
    onError: setDialogErr,
  });

  // Bulk "resend invites": one request per person (there is no bulk endpoint), each answer is kept so every refusal can be reported.
  async function resendMany(ready: Member[]) {
    setResending(true);
    setDialogErr(null);
    const split = splitResend(picked, Date.now());
    const outcomes: { id: string; ok: boolean; reason: string | null; code: string | null }[] = [];
    for (const m of ready) {
      try {
        await api.resendInvite(current.id, m.id);
        outcomes.push({ id: m.id, ok: true, reason: null, code: null });
      } catch (e) {
        outcomes.push({ id: m.id, ok: false, reason: apiErrorText(e, t, "team.resendFailed"), code: null });
      }
    }
    setResending(false);
    setBulk(null);
    setBulkResult(resendResult({ ...split, ready }, outcomes, { waiting: t("team.reasonWait"), skipped: t("team.reasonNotInvited") }));
    setSelected([]);
    refresh();
  }

  const free = freeSeats(sub);
  const pct = sub.seats_total ? Math.min(100, (sub.seats_used / sub.seats_total) * 100) : 0;
  const choices = memberActions(isOwner);
  const bulkDef = choices.find((c) => c.id === bulk);
  const bar = [
    ...choices.filter((c) => c.id === "department").map((c) => ({ id: c.id as string, label: c.label })),
    ...choices.filter((c) => c.id === "role").map((c) => ({ id: c.id as string, label: c.label })),
    { id: "resend", label: t("team.actResend") },
    ...choices.filter((c) => !["department", "role"].includes(c.id)).map((c) => ({ id: c.id as string, label: c.label, danger: c.danger })),
  ];
  const onBar = (id: string) => { setDialogErr(null); setBulk(id as MemberAction | "resend"); };

  return (
    <>
      <div className="g2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))" }}>
        <div className="panel card">
          <div className="head"><h2><span className="chip accent"><Icon name="crown" size="s" /></span>{t("team.seats")}</h2>{isManager && <Link className="btn ghost sm" href="/app/billing">{t("team.buySeats")}</Link>}</div>
          <div className="usage">
            <div className="l"><span>{t("team.seatsUsed")}</span><b>{t("team.seatsOf", { used: number(sub.seats_used), total: number(sub.seats_total) })}</b></div>
            <div className="t"><i style={{ width: `${pct}%` }} /></div>
          </div>
          <div className="hint">
            {sub.live ? (free > 0 ? t("team.freeSeatsHint", { seats: t("team.freeSeatsShort", { n: free }) }) : t("team.noFreeSeats")) : t("team.seatsNote")}
          </div>
          {!sub.live && <div className="notice warn"><Icon name="alert" /><div className="grow">{t("team.needPlan")} <Link href="/app/billing" style={{ fontWeight: 700 }}>{t("team.seePlans")}</Link></div></div>}
        </div>
      </div>

      {err !== null && <ErrorBox error={err} />}

      <div className="row" style={{ alignItems: "center" }} data-guide="team-filters">
        <label className="search" style={{ flex: "1 1 240px" }}>
          <Icon name="search" size="s" />
          <input type="search" value={filters.query} onChange={(e) => set({ query: e.target.value })} placeholder={t("team.searchPlaceholder")} aria-label={t("team.searchAria")} dir="auto" />
        </label>
        {deptList.length > 0 && (
          <select value={filters.dept} onChange={(e) => set({ dept: e.target.value })} aria-label={t("team.filterDeptAria")} style={{ width: "auto", maxWidth: 220 }}>
            <option value="all">{t("team.allDepartments")}</option>
            <option value="none">{t("team.noDepartment")}</option>
            {deptList.map((d) => <option key={d.id} value={d.id}>{t("team.filterCount", { label: d.name, n: number(d.member_count) })}</option>)}
          </select>
        )}
        <div className="seg" role="group" aria-label={t("team.filterRoleAria")}>
          {ROLE_FILTERS.map((f) => (
            <button key={f.id} type="button" aria-pressed={filters.role === f.id} onClick={() => set({ role: f.id })}>{t("team.filterCount", { label: t(f.label), n: number(roles[f.id]) })}</button>
          ))}
        </div>
        <div className="seg" role="group" aria-label={t("team.filterStatusAria")}>
          {STATUS_FILTERS.map((f) => (
            <button key={f.id} type="button" aria-pressed={filters.status === f.id} onClick={() => set({ status: f.id })}>{t("team.filterCount", { label: t(f.label), n: number(counts[f.id]) })}</button>
          ))}
        </div>
      </div>

      <div className="panel card" data-guide="team-list">
        <div className="trow h" style={{ ["--cols" as string]: COLS }}>
          <span className={ops.who}>
            <Check
              checked={allSelected(selected, selectableIds)}
              indeterminate={selected.length > 0}
              disabled={selectableIds.length === 0}
              label={t("team.selectAllShown")}
              onChange={(on) => setSelected(selectAll(selectableIds, on))}
            />
            {t("team.colMember")}
          </span>
          <span className="hide-sm">{t("team.colRole")}</span><span className="hide-sm">{t("team.department")}</span><span className="hide-sm">{t("team.colStatus")}</span><span className="hide-sm">{t("team.colCard")}</span><span className="hide-sm">{t("team.colViews")}</span><span>{t("team.colActions")}</span>
        </div>
        {members.isLoading ? (
          <><DotsLoader label={t("team.loading")} /><SkeletonBlocks rows={3} /></>
        ) : members.error ? <ErrorBox error={members.error} onRetry={() => void members.refetch()} /> : list.length === 0 ? (
          <EmptyState
            title={t("team.noMembers")}
            helpSlug="invite-your-team"
            action={<button type="button" className="btn sm" onClick={onInvite}>{t("guide.empty.teamAction")}</button>}
          >{t("team.noMembersText")}</EmptyState>
        ) : shown.length === 0 ? (
          <Empty title={t("team.noMatch")}>{t("team.noMatchText")}</Empty>
        ) : shown.map((m, i) => (
          <MemberRow
            key={m.id}
            m={m}
            index={i}
            card={cardState(m, cards.data)}
            views={cardViews(m, cards.data)}
            canChangeRole={isOwner}
            canManage={isManager && (isOwner || m.role !== "admin")}
            selectable={isManager && memberSelectable(m, isOwner)}
            checked={selected.includes(m.id)}
            departments={deptList}
            resending={resend.isPending && resend.variables === m.id}
            onCheck={() => setSelected((sel) => toggleId(sel, m.id))}
            onRole={(r) => update.mutate({ id: m.id, role: r })}
            onDepartment={(id) => setDept.mutate({ id: m.id, dept: id })}
            onStatus={(st) => update.mutate({ id: m.id, status: st })}
            onResend={() => resend.mutate(m.id)}
            onAccess={isManager && m.role === "employee" && current.kind === "company" ? () => setAccessing(m) : undefined}
            onReassign={() => { setDialogErr(null); setReassigning(m); }}
            onRemove={() => { setDialogErr(null); setRemoving(m); }}
          />
        ))}
      </div>

      {accessing && <AccessDialog member={accessing} onClose={() => setAccessing(null)} onSaved={() => { setAccessing(null); refresh(); }} />}
      <FloatingBar count={selected.length} actions={bar} onAction={onBar} onClear={() => setSelected([])} />

      {bulk === "resend" && (
        <ResendDialog picked={picked} pending={resending} error={dialogErr} onCancel={() => setBulk(null)} onRun={(ready) => void resendMany(ready)} />
      )}
      {bulk && bulk !== "resend" && bulkDef && (
        <BulkActionDialog
          kind="members"
          action={bulk}
          actionLabel={bulkDef.label}
          count={selected.length}
          members={list}
          picked={picked}
          departments={deptList}
          danger={bulkDef.danger}
          pending={runBulk.isPending}
          error={dialogErr}
          onCancel={() => setBulk(null)}
          onRun={(o) => runBulk.mutate({ ...o, action: bulk, ids: selected })}
        />
      )}
      {bulkResult && <ResultsDialog result={bulkResult} onClose={() => setBulkResult(null)} />}
      {removing && (
        <RemoveDialog member={removing} members={list} pending={remove.isPending} error={dialogErr} onCancel={() => setRemoving(null)} onConfirm={(o) => remove.mutate({ id: removing.id, ...o })} />
      )}
      {reassigning && reassigning.card_id && (
        <ReassignDialog
          member={reassigning}
          members={list}
          pending={reassign.isPending}
          error={dialogErr}
          onCancel={() => setReassigning(null)}
          onConfirm={(memberId, reset) => reassign.mutate({ card: reassigning.card_id as string, member: memberId, reset })}
        />
      )}
    </>
  );
}
