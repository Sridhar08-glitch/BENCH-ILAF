"use client";

// Network moderation: the reports queue, the listings, and bans. English only, in the staff style.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/app/ui";
import { networkStaff } from "@/lib/network/staff";
import type { StaffListing, StaffReport } from "@/lib/network/types";
import { fmtWhen } from "@/lib/staff-admin/format";
import { Await, Chips, Kpi, NoRows, Page, Pill, ReasonDialog, RoleButton, Table, Tabs, td, useCan, useDebounced } from "./ui";

type TabKey = "reports" | "listings" | "users";
const REPORT_STATES = [{ key: "open", label: "Open" }, { key: "actioned", label: "Actioned" }, { key: "dismissed", label: "Dismissed" }] as const;
const LISTING_STATES = [{ key: "", label: "All" }, { key: "ok", label: "Showing" }, { key: "hidden", label: "Hidden" }] as const;
const REASON_WORDS: Record<string, string> = { spam: "Spam", harassment: "Harassment", fake: "Fake or pretending", inappropriate: "Inappropriate", other: "Other" };

function Stats() {
  const q = useQuery({ queryKey: ["staff-network-stats"], queryFn: networkStaff.stats, refetchInterval: 60_000 });
  const d = q.data;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12 }}>
      <Kpi label="Listed cards" n={d?.listings.listed ?? 0} hint={d ? `${d.listings.hidden} hidden by staff` : undefined} color="var(--dot-orange)" />
      <Kpi label="Connections" n={d?.connections.accepted ?? 0} hint={d ? `${d.connections.pending} waiting · ${d.connections.new_week} new this week` : undefined} color="var(--dot-blue)" />
      <Kpi label="Messages, 7 days" n={d?.messages_week ?? 0} color="var(--dot-green)" />
      <Kpi label="Open reports" n={d?.open_reports ?? 0} tone={d && d.open_reports > 0 ? "bad" : undefined} color="var(--dot-orange)" />
      <Kpi label="Banned people" n={d?.banned_users ?? 0} hint={d ? `${d.blocks} personal blocks` : undefined} color="var(--dot-blue)" />
    </div>
  );
}

function ReportCard({ r }: { r: StaffReport }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [dlg, setDlg] = useState<null | "dismiss" | "hide_listing" | "ban_user">(null);
  const done = async (msg: string) => {
    toast(msg);
    await qc.invalidateQueries({ queryKey: ["staff-network-reports"] });
    await qc.invalidateQueries({ queryKey: ["staff-network-stats"] });
  };
  const open = r.status === "open";
  const who = (p: { name: string; email?: string } | null | undefined) => (p ? p.name || p.email || "" : "");
  const reporter = who(r.reporter) || "Unknown";
  const target = who(r.target) || "Deleted account";
  const reported = r.messages.find((m) => m.reported) ?? null;
  const context = r.messages.filter((m) => !m.reported);
  return (
    <section className="panel" style={{ padding: 14, display: "grid", gap: 10 }} aria-label={`Report ${r.id}`}>
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
        <span className="row"><Pill tone="warn">{REASON_WORDS[r.reason] ?? r.reason}</Pill><Pill>{r.kind === "message" ? "Message" : "Profile"}</Pill><Pill tone={open ? "bad" : "ok"}>{r.status}</Pill></span>
        <span className="hint">{fmtWhen(r.created_at)}</span>
      </div>
      <div className="row" style={{ gap: 24, flexWrap: "wrap" }}>
        <span><span className="hint">Reported by</span><br /><b>{reporter}</b>{r.reporter?.email && <span className="hint"> {r.reporter.email}</span>}</span>
        <span><span className="hint">About</span><br /><b>{target}</b>{r.target?.email && <span className="hint"> {r.target.email}</span>}{r.target_banned && <> <Pill tone="bad">Banned</Pill></>}</span>
        {r.card && <span><span className="hint">Card</span><br /><b>{r.card.name}</b> <span className="hint ltr">{r.card.slug}</span></span>}
      </div>
      {r.note && <p><span className="hint">Note: </span>{r.note}</p>}
      {r.messages.length > 0 && (
        <div className="panel" style={{ padding: 10, display: "grid", gap: 6, background: "var(--surface-2)" }} aria-label="Messages">
          {context.map((m) => (
            <div key={String(m.id)} className="hint"><b>{m.sender_name}</b> <span>{fmtWhen(m.created_at)}</span><div style={{ color: "var(--ink)", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{m.deleted ? "(deleted)" : m.body}</div></div>
          ))}
          {reported && (
            <div style={{ borderInlineStart: "3px solid var(--danger)", paddingInlineStart: 8 }}>
              <b>Reported message</b> <span className="hint">{reported.sender_name} · {fmtWhen(reported.created_at)}</span>
              <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{reported.deleted ? "(deleted)" : reported.body}</div>
            </div>
          )}
        </div>
      )}
      {!open && (r.handled_by || r.handled_at) && (
        <p className="hint">{r.handled_action === "dismiss" ? "Dismissed" : r.handled_action === "hide_listing" ? "Listing hidden" : r.handled_action === "ban_user" ? "User banned" : "Handled"}{r.handled_by ? ` by ${who(r.handled_by)}` : ""}{r.handled_at ? ` · ${fmtWhen(r.handled_at)}` : ""}{r.handled_note ? ` · ${r.handled_note}` : ""}</p>
      )}
      {open && (
        <div className="row" style={{ flexWrap: "wrap" }}>
          <RoleButton perm="network" className="btn ghost sm" onClick={() => setDlg("dismiss")}>Dismiss</RoleButton>
          <RoleButton perm="network" className="btn ghost sm" onClick={() => setDlg("hide_listing")}>Hide listing</RoleButton>
          <RoleButton perm="network" className="btn danger sm" onClick={() => setDlg("ban_user")}>Ban user</RoleButton>
        </div>
      )}
      {dlg === "dismiss" && <ReasonDialog title="Dismiss this report" text="Nothing happens to the person. The reporter is not told." confirm="Dismiss" minLength={0} onClose={() => setDlg(null)} onConfirm={async (note) => { await networkStaff.dismiss(String(r.id), note); await done("Report dismissed"); }} />}
      {dlg === "hide_listing" && <ReasonDialog title={`Hide the listing of ${target}`} text="The card stops showing in Discover. The person can still use their card." confirm="Hide listing" onClose={() => setDlg(null)} onConfirm={async (note) => { await networkStaff.action(String(r.id), "hide_listing", note); await done("Listing hidden"); }} />}
      {dlg === "ban_user" && <ReasonDialog title={`Ban ${target} from Network`} text="They disappear from Discover and can no longer send requests or messages. The reason is kept in the audit log." confirm="Ban user" danger onClose={() => setDlg(null)} onConfirm={async (note) => { await networkStaff.action(String(r.id), "ban_user", note); await done("User banned"); }} />}
    </section>
  );
}

function Reports() {
  const [status, setStatus] = useState<(typeof REPORT_STATES)[number]["key"]>("open");
  const q = useQuery({ queryKey: ["staff-network-reports", status], queryFn: () => networkStaff.reports(status) });
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <Chips items={REPORT_STATES} value={status} onChange={setStatus} />
      <Await q={q}>{(d) => (d.results.length === 0 ? <NoRows>No {status} reports. Calm day.</NoRows> : <div style={{ display: "grid", gap: 12 }}>{d.results.map((r) => <ReportCard key={r.id} r={r} />)}</div>)}</Await>
    </div>
  );
}

function ListingRow({ l, onToggle }: { l: StaffListing; onToggle: () => void }) {
  return (
    <tr>
      <td style={td}><b>{l.name}</b><br /><span className="hint">{[l.title, l.company].filter(Boolean).join(" · ")}</span></td>
      <td style={td}>{l.owner ? <>{l.owner.name}{l.owner.email && l.owner.email !== l.owner.name && <><br /><span className="hint">{l.owner.email}</span></>}{l.owner_banned && <> <Pill tone="bad">Banned</Pill></>}</> : <span className="hint">Deleted account</span>}</td>
      <td style={td}>{[l.industry ? l.industry.charAt(0).toUpperCase() + l.industry.slice(1).replace(/-/g, " ") : "", l.city, l.country].filter(Boolean).join(", ")}</td>
      <td style={{ ...td, whiteSpace: "nowrap" }}>{l.listed_at ? fmtWhen(l.listed_at) : <span className="hint">Not yet</span>}</td>
      <td style={td}><Pill tone={l.state === "ok" ? "ok" : "bad"}>{l.state === "ok" ? "Showing" : "Hidden"}</Pill>{!l.listed && <> <Pill>Switched off</Pill></>}{l.hidden_note && <div className="hint">{l.hidden_note}</div>}</td>
      <td style={td}><RoleButton perm="network" className="btn ghost sm" onClick={onToggle}>{l.state === "ok" ? "Hide" : "Unhide"}</RoleButton></td>
    </tr>
  );
}

function Listings() {
  const [state, setState] = useState<(typeof LISTING_STATES)[number]["key"]>("");
  const [text, setText] = useState("");
  const dq = useDebounced(text.trim(), 300);
  const q = useQuery({ queryKey: ["staff-network-listings", state, dq], queryFn: () => networkStaff.listings(state, dq) });
  const qc = useQueryClient();
  const toast = useToast();
  const [target, setTarget] = useState<StaffListing | null>(null);
  const next = target?.state === "ok" ? "hidden" : "ok";
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className="row" style={{ flexWrap: "wrap" }}>
        <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search by name, company or e-mail" aria-label="Search listings" style={{ minWidth: 260 }} />
        <Chips items={LISTING_STATES} value={state} onChange={setState} />
      </div>
      <Await q={q}>
        {(d) => d.results.length === 0 ? <NoRows>No listings match.</NoRows> : (
          <Table head={["Person", "Owner", "Where", "Listed", "State", ""]}>{d.results.map((l) => <ListingRow key={l.card_id} l={l} onToggle={() => setTarget(l)} />)}</Table>
        )}
      </Await>
      {target && (
        <ReasonDialog
          title={`${next === "hidden" ? "Hide" : "Show"} the listing of ${target.name}`} confirm={next === "hidden" ? "Hide" : "Show again"} danger={next === "hidden"} onClose={() => setTarget(null)}
          onConfirm={async (note) => { await networkStaff.setListing(target.card_id, next, note); toast("Saved and logged"); await qc.invalidateQueries({ queryKey: ["staff-network-listings"] }); await qc.invalidateQueries({ queryKey: ["staff-network-stats"] }); }}
        />
      )}
    </div>
  );
}

function Users() {
  const toast = useToast();
  const can = useCan("network");
  const [who, setWho] = useState("");
  const [dlg, setDlg] = useState<null | "ban" | "unban">(null);
  const qc = useQueryClient();
  const after = async (msg: string) => { toast(msg); setWho(""); await qc.invalidateQueries({ queryKey: ["staff-network-stats"] }); };
  return (
    <section className="panel" style={{ padding: 14, display: "grid", gap: 10, maxWidth: 560 }}>
      <h2 style={{ fontSize: 16 }}>Ban or unban a person</h2>
      <span className="hint">Enter the e-mail or the id of the account. A banned person leaves Discover and cannot send requests or messages.</span>
      <label style={{ display: "grid", gap: 4 }}>E-mail or id
        <input value={who} onChange={(e) => setWho(e.target.value)} autoComplete="off" placeholder="name@example.com" disabled={!can} />
      </label>
      <div className="row">
        <RoleButton perm="network" className="btn danger" disabled={!who.trim()} onClick={() => setDlg("ban")}>Ban</RoleButton>
        <RoleButton perm="network" className="btn ghost" disabled={!who.trim()} onClick={() => setDlg("unban")}>Unban</RoleButton>
      </div>
      {dlg === "ban" && <ReasonDialog title={`Ban ${who.trim()}`} text="They will leave Discover and lose requests and messages. The reason is kept in the audit log." confirm="Ban" danger onClose={() => setDlg(null)} onConfirm={async (note) => { await networkStaff.ban(who, note); await after("Banned"); }} />}
      {dlg === "unban" && <ReasonDialog title={`Unban ${who.trim()}`} confirm="Unban" onClose={() => setDlg(null)} onConfirm={async (note) => { await networkStaff.unban(who, note); await after("Unbanned"); }} />}
    </section>
  );
}

export default function NetworkAdmin() {
  const [tab, setTab] = useState<TabKey>("reports");
  const stats = useQuery({ queryKey: ["staff-network-stats"], queryFn: networkStaff.stats });
  return (
    <Page title="Network" sub="Reports, listings and bans for Discover, requests and chat. Switch the feature on or off in Feature switches.">
      <Stats />
      <Tabs tabs={[{ key: "reports", label: "Reports", count: stats.data?.open_reports }, { key: "listings", label: "Listings" }, { key: "users", label: "Users" }] as const} value={tab} onChange={setTab} />
      {tab === "reports" && <Reports />}
      {tab === "listings" && <Listings />}
      {tab === "users" && <Users />}
    </Page>
  );
}
