"use client";

// The invite drawer of the People page: invite by email (a list, with role, department and language) or import a CSV file.
// The form, the seat checks and the results are the ones of the old Team page; it now lives in a side panel that opens
// from the Invite button or from `?invite=1`. It has focus management, closes with Escape or a click outside and gives the focus back.
import { FloatField } from "@/components/ui/FloatField";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Icon } from "@/components/Icon";
import { BrandDots } from "@/components/app/BrandDots";
import { ErrorBox, UpgradeNotice, useToast } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { announce } from "@/lib/guide/api";
import { api, isUpgradeError, type MemberInvite } from "@/lib/api";
import { isolateLtr } from "@/lib/crm/bidi";
import { keys, useDepartments, useMembers } from "@/lib/hooks";
import { LOCALES, LOCALE_NAMES } from "@/lib/i18n/config";
import { apiServerText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { alreadyInTeam, parseInvites, seatProblem } from "@/lib/team/team";
import type { Member, Role } from "@/lib/types";
import s from "./people.module.css";

export function InviteDrawer({ onClose }: { onClose: () => void }) {
  const { current, isManager, has, permitted } = useWs();
  const { t, number } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const members = useMembers(current.id, permitted("manage_team"));
  const departments = useDepartments(current.id, isManager && current.kind === "company" && has("departments"));
  const sub = current.subscription;
  const isOwner = current.role === "owner";
  const [text, setText] = useState("");
  const [role, setRole] = useState<Role>("employee");
  const [dept, setDept] = useState("");
  const [lang, setLang] = useState<"en" | "ar" | "">("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState<unknown>(null);
  const [created, setCreated] = useState<Member[] | null>(null);
  const [importResult, setImportResult] = useState<{ created: number; skipped: { row: number; reason: string }[] } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const deptList = departments.data ?? [];

  // Focus the first field, give the focus back to what opened the panel, close with Escape and keep Tab inside.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    textRef.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") return onClose();
      if (e.key !== "Tab" || !panelRef.current) return;
      const items = [...panelRef.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled])")].filter((el) => el.offsetParent !== null);
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      opener?.focus?.();
    };
  }, [onClose]);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: keys.members(current.id) });
    void qc.invalidateQueries({ queryKey: keys.cards(current.id) });
    void qc.invalidateQueries({ queryKey: keys.workspaces });
    void qc.invalidateQueries({ queryKey: keys.departments(current.id) });
    void qc.invalidateQueries({ queryKey: ["audit", current.id] });
  };

  const invite = useMutation({
    mutationFn: (invites: MemberInvite[]) => api.inviteMembers(current.id, invites),
    onSuccess: (r) => {
      toast(t("team.invitesSent", { n: r.length }));
      announce("first_invite_sent");
      setCreated(r);
      setImportResult(null);
      setText("");
      setErr(null);
      refresh();
    },
    onError: setErr,
  });
  const importCsv = useMutation({
    mutationFn: (f: File) => api.importMembers(current.id, f),
    onSuccess: (r) => {
      setImportResult(r);
      setCreated(null);
      setErr(null);
      refresh();
    },
    onError: setErr,
  });

  const emailList = (items: string[]) => items.map(isolateLtr).join(", ");

  function send(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    const { invites, bad } = parseInvites(text, role);
    if (bad.length) return setMsg(t("team.badEmails", { list: emailList(bad) }));
    if (invites.length === 0) return setMsg(t("team.enterEmail"));
    const dup = alreadyInTeam(invites, members.data ?? []);
    if (dup.length) return setMsg(t("team.alreadyIn", { list: emailList(dup) }));
    const problem = seatProblem(sub, invites.length, t);
    if (problem) return setMsg(problem);
    setMsg("");
    invite.mutate(invites.map((i) => ({ ...i, language: lang, ...(dept ? { department_id: dept } : {}) })));
  }

  return (
    <>
      <div className={s.scrim} onMouseDown={onClose} aria-hidden="true" />
      <div className={s.drawer} role="dialog" aria-modal="true" aria-labelledby="people-invite-title" ref={panelRef}>
        <div className={s.drawerHead}>
          <div>
            <h2 id="people-invite-title"><BrandDots size="m" />{t("team.invitePeople")}</h2>
            <p>{t("team.drawerSub")}</p>
          </div>
          <button type="button" className={`${s.x} x`} aria-label={t("team.drawerClose")} onClick={onClose} style={{ background: "none", border: 0, cursor: "pointer" }}><Icon name="x2" size="s" /></button>
        </div>

        <form className={s.drawerBlock} onSubmit={send}>
          <h3><Icon name="mail" size="s" />{t("team.byEmail")}</h3>
          <FloatField label={t("team.emailAddresses")}>
            <textarea ref={textRef} value={text} onChange={(e) => { setText(e.target.value); setMsg(""); }} placeholder={t("team.emailsPlaceholder")} rows={4} dir="auto" />
          </FloatField>
          <div className="two">
            <FloatField label={t("team.role")}>
              <select value={isOwner ? role : "employee"} onChange={(e) => setRole(e.target.value as Role)} disabled={!isOwner}>
                <option value="employee">{t("team.roleEmployeeOwn")}</option>
                {isOwner && <option value="admin">{t("team.roleAdminAll")}</option>}
              </select>
            </FloatField>
            <FloatField label={t("team.department")}>
              <select value={dept} onChange={(e) => setDept(e.target.value)} aria-label={t("team.deptForInvited")}>
                <option value="">{t("team.noDepartment")}</option>
                {deptList.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </FloatField>
          </div>
          <FloatField label={t("common.inviteLanguage")}>
            <select value={lang} onChange={(e) => setLang(e.target.value as "en" | "ar" | "")}>
              <option value="">{t("common.langAuto")}</option>
              {LOCALES.map((code) => <option key={code} value={code}>{LOCALE_NAMES[code]}</option>)}
            </select>
          </FloatField>
          {msg && <span className="err" role="alert">{msg}</span>}
          <button type="submit" className="btn" disabled={invite.isPending}>{invite.isPending ? t("team.sending") : t("team.send")}</button>
        </form>

        <div className={s.drawerSplit}>{t("team.orImport")}</div>

        <div className={s.drawerBlock}>
          <h3><Icon name="upload" size="s" />{t("team.importCsv")}</h3>
          <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) importCsv.mutate(f); e.target.value = ""; }} />
          <button type="button" className="btn ghost" data-guide="team-import" disabled={importCsv.isPending} onClick={() => fileRef.current?.click()}>
            <Icon name="upload" size="s" />{importCsv.isPending ? t("team.importing") : t("team.importCsv")}
          </button>
          <div className="hint">{t("team.csvHint")}</div>
        </div>

        {isUpgradeError(err) ? <UpgradeNotice error={err} /> : err ? <ErrorBox error={err} /> : null}

        {created && (
          <div className="notice" role="status">
            <Icon name="check" />
            <div className="grow">
              <b>{t("team.invitesSent", { n: created.length })}</b>
              {t("team.invitesBody", { emails: created.map((m) => isolateLtr(m.email)).join(", ") })}
            </div>
          </div>
        )}
        {importResult && (
          <div className="notice" role="status">
            <Icon name="check" />
            <div className="grow">
              <b>{importResult.skipped.length > 0 ? t("team.importAddedSkipped", { n: number(importResult.created), skipped: number(importResult.skipped.length) }) : t("team.importAdded", { n: number(importResult.created) })}</b>
              {importResult.created > 0 && `${t("team.importMail")} `}
              {importResult.skipped.length > 0 && (
                <ul style={{ margin: "4px 0 0", paddingInlineStart: 18, maxHeight: 220, overflowY: "auto" }}>
                  {importResult.skipped.map((sk, i) => <li key={`${sk.row}-${i}`}>{t("team.importRow", { row: number(sk.row), reason: apiServerText(sk.reason, t) })}</li>)}
                </ul>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
