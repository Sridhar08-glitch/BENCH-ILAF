"use client";

// One person of the People list: checkbox, avatar and details, role, department, status, card state, card views and the row actions.
// Moved from the old Team page; the actions and their rules are unchanged.
import Link from "next/link";
import { useState } from "react";
import { Avatar } from "@/components/app/ui";
import { Check } from "@/components/ops/shared";
import ops from "@/components/ops/ops.module.css";
import { useI18n } from "@/lib/i18n/client";
import { tk, type MessageKey } from "@/lib/i18n";
import { resendWait } from "@/lib/people/people";
import type { CardState } from "@/lib/team/team";
import type { Member, Role } from "@/lib/types";
import s from "./people.module.css";

/** The grid of the list: member, role, department, status, card, views, actions. */
export const COLS = "minmax(190px,1.6fr) 104px 116px 88px 84px 60px minmax(150px,200px)";

const STATUS_NAME: Record<Member["status"], MessageKey> = {
  invited: tk("team.statusInvited"), active: tk("team.statusActive"), suspended: tk("team.statusSuspended"),
};
const ROLE_NAME: Record<Role, MessageKey> = { owner: tk("team.roleOwner"), admin: tk("team.roleAdmin"), employee: tk("team.roleEmployee") };
const CARD_LABEL: Record<CardState, { t: MessageKey; c: string }> = {
  published: { t: tk("team.cardPublished"), c: "ok" },
  draft: { t: tk("team.cardDraft"), c: "" },
  suspended: { t: tk("team.cardSuspended"), c: "bad" },
  none: { t: tk("team.cardNone"), c: "" },
};

const statusClass = (st: Member["status"]) => (st === "active" ? "ok" : st === "invited" ? "warn" : "bad");

export function MemberRow({ m, card, views, index, canChangeRole, canManage, selectable, checked, departments, resending, onCheck, onRole, onDepartment, onStatus, onResend, onAccess, onReassign, onRemove }: {
  m: Member;
  card: CardState;
  /** How many times the member's card was opened, or null when there is no card. */
  views: number | null;
  /** Position in the list, for the staggered entrance. */
  index: number;
  canChangeRole: boolean;
  canManage: boolean;
  selectable: boolean;
  checked: boolean;
  departments: { id: string; name: string }[];
  resending: boolean;
  onCheck: () => void;
  onRole: (r: Role) => void;
  onDepartment: (id: string | null) => void;
  onStatus: (s: "active" | "suspended") => void;
  onResend: () => void;
  /** Opens the extra-access dialog (owners and admins, for an employee of a company). */
  onAccess?: () => void;
  onReassign: () => void;
  onRemove: () => void;
}) {
  const { t, number } = useI18n();
  const isOwnerRow = m.role === "owner";
  const name = m.full_name || m.user?.full_name || m.email;
  const cl = CARD_LABEL[card];
  const [now] = useState(() => Date.now());
  const wait = m.status === "invited" ? resendWait(m, now) : 0;
  const roleText = t(ROLE_NAME[m.role]);
  const statusText = t(STATUS_NAME[m.status]);
  const closeMenu = (e: React.MouseEvent<HTMLButtonElement>) => e.currentTarget.closest("details")?.removeAttribute("open");
  const viewsText = views === null ? null : t("team.viewsCount", { n: views });
  return (
    <div className={`trow ${ops.rowStack} ${s.rowIn}`} style={{ ["--cols" as string]: COLS, ["--i" as string]: Math.min(index, 14) }}>
      <div className={ops.who}>
        <Check checked={checked} onChange={onCheck} label={t("team.selectName", { name })} disabled={!selectable} />
        <Avatar name={name} url={m.user?.photo_url} />
        <div style={{ minWidth: 0 }}>
          <b dir="auto" style={{ overflowWrap: "anywhere" }}>{name}</b>
          <div className="hint ltr" style={{ overflowWrap: "anywhere" }}>{m.email}</div>
          {m.role === "employee" && m.status === "active" && typeof m.share_contacts === "boolean" && (
            <div style={{ marginBlockStart: 4 }}>
              <span className={`pill ${m.share_contacts ? "accent" : ""}`} title={t(m.share_contacts ? "team.sharesHint" : "team.privateHint")}>{t(m.share_contacts ? "team.sharesContacts" : "team.privateContacts")}</span>
            </div>
          )}
          {m.role === "employee" && (m.permissions?.length ?? 0) > 0 && (
            <div style={{ marginBlockStart: 4 }}>
              <span className="pill accent">{t("team.accessCount", { n: m.permissions?.length ?? 0 })}</span>
            </div>
          )}
          <div className="only-sm row" style={{ marginBlockStart: 4 }}>
            <span className="pill">{roleText}</span>
            <span className={`pill ${statusClass(m.status)}`}>{statusText}</span>
            <span className={`pill ${cl.c}`}>{t(cl.t)}</span>
            {viewsText && <span className="pill">{viewsText}</span>}
            {m.department_name && <span className="pill accent" dir="auto">{m.department_name}</span>}
          </div>
        </div>
      </div>
      <span className="hide-sm">
        {isOwnerRow ? <span className="pill dark">{t("team.roleOwner")}</span> : canChangeRole ? (
          <select value={m.role} onChange={(e) => onRole(e.target.value as Role)} aria-label={t("team.roleFor", { name })}>
            <option value="employee">{t("team.roleEmployee")}</option>
            <option value="admin">{t("team.roleAdmin")}</option>
          </select>
        ) : <span className="pill">{m.role === "admin" ? t("team.roleAdmin") : t("team.roleEmployee")}</span>}
      </span>
      <span className="hide-sm">
        {canManage && !isOwnerRow && departments.length > 0 ? (
          <select value={m.department_id ?? ""} onChange={(e) => onDepartment(e.target.value || null)} aria-label={t("team.deptFor", { name })}>
            <option value="">{t("team.none")}</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        ) : <span className="hint" dir="auto">{m.department_name ?? t("team.none")}</span>}
      </span>
      <span className="hide-sm"><span className={`pill ${statusClass(m.status)}`}>{statusText}</span></span>
      <span className="hide-sm"><span className={`pill ${cl.c}`}>{t(cl.t)}</span></span>
      <span className="hide-sm">
        {views === null ? <span className={s.viewsNone}>{"–"}</span> : <span className={s.views}>{number(views)}</span>}
      </span>
      <div className="row">
        {m.card_id && <Link className="btn ghost sm" href={`/app/cards/${m.card_id}`}>{t("team.cardLink")}</Link>}
        {m.status === "invited" && canManage && (
          <button type="button" className="btn ghost sm" disabled={resending || wait > 0} onClick={onResend} title={wait > 0 ? t("team.resendWait", { n: wait }) : t("team.resendTitle")}>
            {resending ? t("team.sending") : t("team.resend")}
          </button>
        )}
        {!isOwnerRow && canManage && (
          <details className={ops.menu}>
            <summary className="btn ghost sm" aria-label={t("team.moreFor", { name })}>{t("team.more")}</summary>
            <div className={ops.menuBody}>
              {onAccess && <button type="button" onClick={(e) => { closeMenu(e); onAccess(); }}>{t("team.access")}</button>}
              {m.card_id && <button type="button" onClick={(e) => { closeMenu(e); onReassign(); }}>{t("team.reassign")}</button>}
              {m.status !== "invited" && (
                <button type="button" onClick={(e) => { closeMenu(e); onStatus(m.status === "suspended" ? "active" : "suspended"); }}>{m.status === "suspended" ? t("team.restore") : t("team.suspend")}</button>
              )}
              <button type="button" className={ops.bad} onClick={(e) => { closeMenu(e); onRemove(); }} aria-label={t("team.removeAria", { name })}>{t("team.remove")}</button>
            </div>
          </details>
        )}
      </div>
    </div>
  );
}
