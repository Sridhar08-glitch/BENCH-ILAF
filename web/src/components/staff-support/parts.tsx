"use client";

// Pieces shared by the staff support screens (English only).
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { MessageText } from "@/components/support/shared";
import { slaClock, slaSteps, type SlaFields, type SlaStep } from "@/lib/support/format";
import { ST } from "@/lib/support/staff-text";
import type { SupportMessage, TicketStatus } from "@/lib/support/types";
import s from "@/components/support/support.module.css";
import { parseHandoff, type Handoff } from "@/lib/support/bot";
import k from "./console.module.css";
import sla from "./sla.module.css";

const TABS = [
  { href: "/staff/support", label: ST.navInbox },
  { href: "/staff/support/chats", label: ST.navChat },
  { href: "/staff/support/metrics", label: ST.navMetrics },
  { href: "/staff/support/assistant", label: ST.navAssistant },
  { href: "/staff/support/settings", label: ST.navSettings },
];

export function SupportTabs() {
  const pathname = usePathname();
  return (
    <nav className="row" aria-label={ST.inbox} style={{ flexWrap: "wrap", gap: 6 }}>
      {TABS.map((tab) => {
        const on = tab.href === "/staff/support" ? pathname === tab.href : pathname.startsWith(tab.href);
        return <Link key={tab.href} href={tab.href} aria-current={on ? "page" : undefined} className={`btn sm ${on ? "" : "ghost"}`}>{tab.label}</Link>;
      })}
    </nav>
  );
}

const STATUS_CLASS: Record<TicketStatus, string> = { new: "pill accent", open: "pill", waiting_customer: "pill warn", solved: "pill ok", closed: "pill" };
export function StatusPill({ status }: { status: TicketStatus }) {
  return <span className={STATUS_CLASS[status]}>{ST.statuses[status]}</span>;
}

const PRIORITY_CLASS: Record<string, string> = { low: "pill", normal: "pill", high: "pill warn", urgent: "pill bad" };
export function PriorityPill({ priority }: { priority: keyof typeof ST.priorities }) {
  return <span className={PRIORITY_CLASS[priority]}>{ST.priorities[priority]}</span>;
}

/** The clock now, refreshed every 30 seconds, so timers on screen move without a reload. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

/** The pause sign used while the clock waits for the customer. */
function PauseIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1.2" /><rect x="14" y="4" width="4" height="16" rx="1.2" /></svg>
  );
}

/** The deadline timer of a request: it counts down to the first reply, then to the resolution, and changes colour on its own as the time runs out. */
export function SlaChip({ ticket, now }: { ticket: SlaFields; now: number }) {
  const c = slaClock(ticket, now);
  const word = c.target ? (c.late ? ST.over(c.text) : ST.left(c.text)) : ST.sla_states[c.state];
  return (
    <span className={`${sla.chip} ${sla[c.state]}`} title={`${ST.sla_states[c.state]}${c.target ? ` · ${c.target === "first" ? ST.firstDue : ST.resolveDue}` : ""}`}>
      {c.state === "paused" ? <PauseIcon /> : <i aria-hidden="true" />}
      {word}
      {c.target && <span className="sr-only"> ({ST.sla_states[c.state]})</span>}
    </span>
  );
}

/** Two steps, "First reply due" and "Resolution due", each with the time left and how much of it has passed. */
export function SlaBar({ ticket, now, dateTime }: { ticket: SlaFields; now: number; dateTime: (d: string) => string }) {
  const c = slaClock(ticket, now);
  const [first, resolve] = slaSteps(ticket, now);
  const paused = c.state === "paused";
  const view = (step: SlaStep) => {
    const running = !step.done && !paused && step.due;
    const state = step.done ? "done" : paused ? "paused" : step.late ? "breached" : c.target === step.key ? c.state : "ok";
    const word = step.done ? (step.key === "first" ? ST.slaSent : ST.slaSolved) : !step.due ? ST.slaNoDeadline : paused ? ST.sla_states.paused : step.late ? ST.slaStepOver(step.text) : ST.slaStepLeft(step.text);
    return (
      <div key={step.key} className={`${sla.step} ${sla[state]}`}>
        <b>{step.key === "first" ? ST.firstDue : ST.resolveDue}</b>
        <strong>{paused && !step.done && <PauseIcon />}{word}</strong>
        <div className={sla.track} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((step.progress ?? 0) * 100)} aria-label={step.key === "first" ? ST.firstDue : ST.resolveDue}>
          <i style={{ ["--w" as string]: running || step.done ? step.progress ?? 0 : paused ? step.progress ?? 0 : 0 }} />
        </div>
        <small>{step.due ? dateTime(step.due) : "-"}</small>
      </div>
    );
  };
  return (
    <div role="group" aria-label={ST.slaBar}>
      <div className={sla.bar}>{view(first)}{view(resolve)}</div>
      {paused && <p className="hint" style={{ margin: "6px 0 0" }}>{ST.slaPausedNote}</p>}
    </div>
  );
}

/** The conversation as staff see it: internal notes are marked, the customer's side is on the other side. */
export function StaffConversation({ messages, fileHref, onOpenFile, dateTime }: {
  messages: SupportMessage[]; fileHref: (id: string) => string; onOpenFile: (path: string) => void; dateTime: (d: string) => string;
}) {
  return (
    <div className={s.thread} role="log">
      {messages.map((m) => {
        if (m.kind === "status") {
          return <div key={m.id} className={`${s.msg} ${s.system}`}>{m.status_to === "merged" ? `Merged request ${m.body}` : `Status: ${ST.statuses[m.status_to as TicketStatus] ?? m.status_to}`} · {dateTime(m.created_at)}</div>;
        }
        const klass = m.kind === "transcript" ? s.system : m.internal ? s.note : m.author === "staff" ? s.mine : s.theirs;
        return (
          <article key={m.id} className={`${s.msg} ${klass}`}>
            <div className={s.meta}>
              <b>{m.kind === "transcript" ? "Chat transcript" : m.author_name || ST.author[m.author]}</b>
              <span>{dateTime(m.created_at)}</span>
              {m.internal && <span className="pill warn">{ST.noteToggle}</span>}
              {m.via !== "web" && <span>{m.via === "email" ? "e-mail" : "chat"}</span>}
            </div>
            <MessageText text={m.body} />
            {m.files.length > 0 && (
              <div className={s.files}>
                {m.files.map((f) => <button key={f.id} type="button" className={s.file} onClick={() => onOpenFile(fileHref(f.id))}>{f.name}</button>)}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}

/** The first message that carries a conversation from the assistant, found in a list of messages (or null). The raw message stays as it is. */
export function findHandoff(bodies: (string | null | undefined)[]): Handoff | null {
  for (const b of bodies) {
    const h = parseHandoff(b);
    if (h) return h;
  }
  return null;
}

/** Small sign that the person talked to the assistant first. */
export function HandoffChip() {
  return <span className="pill accent">{ST.fromAssistant}</span>;
}

/** What the person and the assistant said before the chat, folded away until staff open it. */
export function HandoffBlock({ handoff }: { handoff: Handoff }) {
  return (
    <details className={k.handoff}>
      <summary>{ST.assistantConv} <span className="hint">· {ST.assistantConvCount(handoff.lines.length)}</span></summary>
      {handoff.lines.length === 0 ? <p className="hint">{ST.none}</p> : (
        <ol>
          {handoff.lines.map((l, i) => (
            <li key={i} className={l.who === "customer" ? k.hcust : k.hbot}><b>{ST.assistantWho[l.who]}</b><span dir="auto">{l.text}</span></li>
          ))}
        </ol>
      )}
    </details>
  );
}
