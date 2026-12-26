"use client";

// The contacts as a kanban board: one column per status, cards that can be dragged to another column (or moved with the
// select on the card, which is also the keyboard and touch way). Same data and same status change as the table.
import { useState } from "react";
import { Icon } from "@/components/Icon";
import { STATUSES, nextAction } from "@/lib/crm/leads";
import { useI18n } from "@/lib/i18n/client";
import { groupByKeys, initialsOf } from "@/lib/leads/view";
import type { Lead, LeadStatus } from "@/lib/types";
import { TONE, type Tone } from "./StatStrip";
import s from "./leads.module.css";

/** The tone of each lead status (also used by the table rows). */
export const LEAD_TONE: Record<LeadStatus, Tone> = { new: "orange", contacted: "blue", qualified: "green", won: "green", lost: "red" };

/** The one next step of a contact (lib/crm/leads nextAction) as a small button on its card. */
function NextStep({ lead, onOpen, onWon }: { lead: Lead; onOpen: () => void; onWon: () => void }) {
  const { t } = useI18n();
  const next = nextAction(lead);
  if (next.href) return <a className="btn sm" href={next.href} target="_blank" rel="noopener noreferrer" data-next={next.kind}><Icon name="chat" size="s" />{t(next.label)}</a>;
  return <button type="button" className="btn sm" data-next={next.kind} onClick={next.kind === "markWon" ? onWon : onOpen}>{t(next.label)}</button>;
}

export function LeadBoard({ rows, onStatus, onOpen }: { rows: Lead[]; onStatus: (id: string, status: LeadStatus) => void; onOpen: (id: string) => void }) {
  const { t, date } = useI18n();
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const by = groupByKeys(rows, STATUSES.map((x) => x.k), (l) => l.status);

  function drop(status: LeadStatus, e: React.DragEvent) {
    e.preventDefault();
    const id = e.dataTransfer.getData("text/plain") || drag;
    setOver(null);
    setDrag(null);
    const lead = rows.find((l) => l.id === id);
    if (lead && lead.status !== status) onStatus(lead.id, status);
  }

  return (
    <div className={s.board} data-guide="contacts-board">
      {STATUSES.map((st) => {
        const list = by[st.k] ?? [];
        return (
          <section
            key={st.k}
            className={`${s.col} ${TONE[LEAD_TONE[st.k]]}${over === st.k ? ` ${s.over}` : ""}`}
            aria-label={`${t(st.t)} (${list.length})`}
            onDragOver={(e) => { e.preventDefault(); if (over !== st.k) setOver(st.k); }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null); }}
            onDrop={(e) => drop(st.k, e)}
          >
            <header className={s.colHead}><i aria-hidden="true" />{t(st.t)}<span>{list.length}</span></header>
            <div className={s.cards}>
              {list.map((l, i) => (
                <article
                  key={l.id}
                  className={`${s.kcard} ${TONE[LEAD_TONE[l.status]]}${drag === l.id ? ` ${s.drag}` : ""}`}
                  draggable
                  style={{ animationDelay: `${Math.min(i, 8) * 0.04}s` }}
                  onDragStart={(e) => { e.dataTransfer.setData("text/plain", l.id); e.dataTransfer.effectAllowed = "move"; setDrag(l.id); }}
                  onDragEnd={() => { setDrag(null); setOver(null); }}
                >
                  <div className={s.kTop}>
                    <span className={s.avatar} aria-hidden="true">{initialsOf(l.name) || "?"}</span>
                    <div style={{ minWidth: 0 }}>
                      <button type="button" className={s.kName} onClick={() => onOpen(l.id)} aria-label={t("contacts.openName", { name: l.name })} dir="auto">{l.name}</button>
                      {l.company && <div className={s.kMeta} dir="auto">{l.company}</div>}
                    </div>
                  </div>
                  <div className={s.kMeta}><bdi>{l.card_name}</bdi> &middot; {date(l.created_at, { day: "numeric", month: "short" })}{l.assignee ? <> &middot; <bdi>{l.assignee.name}</bdi></> : null}</div>
                  <div className={s.kFoot}>
                    <NextStep lead={l} onOpen={() => onOpen(l.id)} onWon={() => onStatus(l.id, "won")} />
                    <select value={l.status} onChange={(e) => onStatus(l.id, e.target.value as LeadStatus)} aria-label={t("contacts.statusFor", { name: l.name })}>
                      {STATUSES.map((x) => <option key={x.k} value={x.k}>{t(x.t)}</option>)}
                    </select>
                  </div>
                </article>
              ))}
              {list.length === 0 && <div className={s.drop}>{t("contacts.boardEmpty")}</div>}
            </div>
          </section>
        );
      })}
    </div>
  );
}
