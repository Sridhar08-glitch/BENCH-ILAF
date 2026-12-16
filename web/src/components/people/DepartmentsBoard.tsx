"use client";

// The departments view of the People page: an org-style board with one card per department (avatars, counts, template summary)
// and the same create, edit and delete as the old Departments page. Deleting is confirmed in a dialog on the page.
import Link from "next/link";
import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Icon } from "@/components/Icon";
import { BrandDots } from "@/components/app/BrandDots";
import { Avatar, Empty, ErrorBox, SkeletonBlocks, useToast } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { DepartmentEditor } from "@/components/ops/DepartmentEditor";
import { Dialog } from "@/components/ops/shared";
import { api } from "@/lib/api";
import { keys, useDepartments, useMembers, useWorkspaceDetail } from "@/lib/hooks";
import { useI18n } from "@/lib/i18n/client";
import { templateSummary } from "@/lib/ops/departments";
import { avatarStack, rosterByDepartment } from "@/lib/people/people";
import type { Department, Member } from "@/lib/types";
import s from "./people.module.css";

const BANDS = ["var(--dot-orange)", "var(--dot-blue)", "var(--dot-green)"];
const nameOf = (m: Member) => m.full_name || m.user?.full_name || m.email;

function Stack({ members }: { members: Member[] }) {
  const { t } = useI18n();
  const { shown, extra } = avatarStack(members, 4);
  if (members.length === 0) return <span className="pill">{t("team.deptNobody")}</span>;
  return (
    <div className={s.stack}>
      {shown.map((m) => <span key={m.id} title={nameOf(m)}><Avatar name={nameOf(m)} url={m.user?.photo_url} /></span>)}
      {extra > 0 && <span className={s.more} aria-label={t("team.deptMore", { n: extra })}>+{extra}</span>}
    </div>
  );
}

export function DepartmentsBoard({ creating, onCreatingDone }: { creating: boolean; onCreatingDone: () => void }) {
  const { current, isManager, isCompany } = useWs();
  const i18n = useI18n();
  const { t, list: joinList } = i18n;
  const qc = useQueryClient();
  const toast = useToast();
  const enabled = isManager && isCompany;
  const ws = useWorkspaceDetail(enabled ? current.id : "");
  const depts = useDepartments(current.id, enabled);
  const members = useMembers(current.id, enabled);
  const [editing, setEditing] = useState<Department | "new" | null>(null);
  const [deleting, setDeleting] = useState<Department | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const departments = useMemo(() => depts.data ?? [], [depts.data]);
  const roster = useMemo(() => rosterByDepartment(members.data ?? [], departments), [members.data, departments]);
  const owner = (members.data ?? []).find((m) => m.role === "owner");
  const form = creating ? "new" : editing;

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: keys.departments(current.id) });
    void qc.invalidateQueries({ queryKey: keys.members(current.id) });
    void qc.invalidateQueries({ queryKey: ["audit", current.id] });
  };
  const remove = useMutation({
    mutationFn: (id: string) => api.deleteDepartment(current.id, id),
    onSuccess: () => { toast(t("company.deptDeleted")); setDeleting(null); refresh(); },
    onError: (e) => { setDeleting(null); setErr(e); },
  });
  const close = () => { setEditing(null); onCreatingDone(); };

  return (
    <div className={s.board}>
      {err !== null && <ErrorBox error={err} />}

      {form && ws.data && (
        <DepartmentEditor
          key={form === "new" ? "new" : form.id}
          ws={ws.data}
          initial={form === "new" ? null : form}
          others={departments}
          onSaved={(d) => { toast(form === "new" ? t("company.deptCreated", { name: d.name }) : t("company.deptSaved")); close(); refresh(); }}
          onCancel={close}
        />
      )}

      {depts.isLoading || members.isLoading ? <SkeletonBlocks rows={2} /> : depts.error ? <ErrorBox error={depts.error} onRetry={() => void depts.refetch()} /> : departments.length === 0 ? (
        <div className="panel">
          <Empty title={t("company.noDepts")} action={<button type="button" className="btn sm" onClick={() => { setErr(null); setEditing("new"); }}>{t("company.createFirst")}</button>}>
            {t("company.noDeptsText")}
          </Empty>
        </div>
      ) : (
        <>
          {owner && (
            <div className={s.orgTop}>
              <span className={s.orgNode}><Avatar name={nameOf(owner)} url={owner.user?.photo_url} /><span dir="auto">{current.name || t("team.orgCompany")}</span></span>
            </div>
          )}
          <div className={s.orgGrid} role="list" aria-label={t("team.orgAria")}>
            {roster.map(({ department: d, members: ms }, i) => d ? (
              <article key={d.id} role="listitem" className={`panel ${s.dcard}`} style={{ ["--i" as string]: i, ["--band" as string]: BANDS[i % 3] }}>
                <div className={s.band}><BrandDots size="s" className={s.dots} /></div>
                <div className={s.dbody}>
                  <h3 dir="auto">{d.name}</h3>
                  <div className="row"><span className="pill accent">{t("company.nPeople", { n: ms.length })}</span></div>
                  <Stack members={ms} />
                  <p className="hint">{templateSummary(d, i18n)}</p>
                  {d.items.length > 0 && <p className="hint" dir="auto" style={{ overflowWrap: "anywhere" }}>{t("company.startsWith", { list: joinList(d.items.map((b) => b.label || b.kind)) })}</p>}
                  <div className={s.dactions}>
                    <button type="button" className="btn ghost sm" onClick={() => { setErr(null); setEditing(d); window.scrollTo({ top: 0, behavior: "smooth" }); }}>{t("common.edit")}</button>
                    <Link className="btn ghost sm" href={`/app/people?dept=${d.id}`}>{t("team.deptSeeAll")}</Link>
                    <button type="button" className="btn danger sm" disabled={remove.isPending} onClick={() => { setErr(null); setDeleting(d); }}>{t("common.delete")}</button>
                  </div>
                </div>
              </article>
            ) : (
              <article key="none" role="listitem" className={`panel ${s.dcard} ${s.dnone}`} style={{ ["--i" as string]: i, ["--band" as string]: "var(--line)" }}>
                <div className={s.band} />
                <div className={s.dbody}>
                  <h3>{t("team.deptNoDeptTitle")}</h3>
                  <div className="row"><span className="pill">{t("company.nPeople", { n: ms.length })}</span></div>
                  <Stack members={ms} />
                  <p className="hint">{t("team.deptNoDeptText")}</p>
                  <div className={s.dactions}><Link className="btn ghost sm" href="/app/people?dept=none"><Icon name="users" size="s" />{t("team.deptSeeAll")}</Link></div>
                </div>
              </article>
            ))}
          </div>
        </>
      )}

      {deleting && (
        <Dialog
          title={t("team.deptDeleteTitle", { name: deleting.name })}
          onClose={() => setDeleting(null)}
          footer={
            <>
              <button type="button" className="btn ghost" onClick={() => setDeleting(null)}>{t("common.cancel")}</button>
              <button type="button" className="btn" style={{ background: "var(--danger)", borderColor: "var(--danger)" }} disabled={remove.isPending} onClick={() => remove.mutate(deleting.id)}>{t("team.deptDeleteRun")}</button>
            </>
          }
        >
          <p>{t("team.deptDeleteBody", { n: deleting.member_count })}</p>
        </Dialog>
      )}
    </div>
  );
}
