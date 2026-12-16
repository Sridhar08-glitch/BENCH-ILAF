"use client";

// The staff audit log: everything staff did, with category chips, filters and a CSV download (support and admin).
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useToast } from "@/components/app/ui";
import { sa } from "@/lib/staff-admin/api";
import { fmtWhen, humanAction } from "@/lib/staff-admin/format";
import { Await, NoRows, Page, Pager, Pill, RoleButton, useDebounced, useFail } from "./ui";

const DOT = ["var(--dot-orange)", "var(--dot-blue)", "var(--dot-green)"] as const;

export default function AuditLog() {
  const [category, setCategory] = useState("");
  const [role, setRole] = useState("");
  const [actor, setActor] = useState("");
  const [text, setText] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const toast = useToast();
  const fail = useFail();
  const dActor = useDebounced(actor);
  const dText = useDebounced(text);
  const filters = { category, role, actor: dActor, q: dText, from, to };
  const q = useQuery({ queryKey: ["staff-audit-log", filters, page], queryFn: () => sa.audit({ ...filters, page: String(page) }), placeholderData: (p) => p });
  const change = (fn: () => void) => { fn(); setPage(1); };
  return (
    <Page title="Audit log" sub="Every staff action, newest first. Entries cannot be changed or deleted."
      actions={<RoleButton perm="export" className="btn ghost sm" onClick={() => void sa.downloadAudit(filters).catch((e) => toast(fail(e)))}>Download CSV</RoleButton>}>
      <div className="sc-tabs" role="group" aria-label="Category">
        <button type="button" aria-pressed={category === ""} onClick={() => change(() => setCategory(""))}>All</button>
        {q.data?.categories.map((c) => (
          <button key={c.key} type="button" aria-pressed={category === c.key} onClick={() => change(() => setCategory(c.key))}>{c.label}</button>
        ))}
      </div>
      <div className="row">
        <select value={role} onChange={(e) => change(() => setRole(e.target.value))} aria-label="Role"><option value="">Every role</option><option value="admin">Admin</option><option value="support">Support</option><option value="read_only">Read only</option></select>
        <input value={actor} onChange={(e) => change(() => setActor(e.target.value))} placeholder="Who (e-mail)" aria-label="Who" />
        <input value={text} onChange={(e) => change(() => setText(e.target.value))} placeholder="Search the target" aria-label="Search" />
        <label className="row">From <input type="date" value={from} onChange={(e) => change(() => setFrom(e.target.value))} /></label>
        <label className="row">To <input type="date" value={to} onChange={(e) => change(() => setTo(e.target.value))} /></label>
      </div>
      <Await q={q}>
        {(d) => (
          <>
            {d.results.length === 0 ? <NoRows>No entries match.</NoRows> : (
              <section className="panel sc-timeline" aria-label="Staff actions, newest first">
                <ol>
                  {d.results.map((e, i) => (
                    <li key={e.id} style={{ ["--c" as string]: DOT[i % 3], animationDelay: `${Math.min(i, 12) * 0.04}s` }}>
                      <i className="dt" />
                      <div className="body">
                        <div className="line">
                          <b>{e.actor_name || "-"}</b> <Pill>{e.actor_role || "system"}</Pill> {e.label || humanAction(e.action)}
                          {e.target_label ? <>: <span className="target">{e.target_label}</span></> : null}
                          {e.category_label ? <Pill tone="accent">{e.category_label}</Pill> : null}
                        </div>
                        <div className="meta">
                          <span>{fmtWhen(e.created_at)}</span>
                          {e.from ? <span>from {e.from}</span> : null}
                        </div>
                        {Object.keys(e.details ?? {}).length ? <div className="hint">{Object.entries(e.details).map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`).join("; ").slice(0, 160)}</div> : null}
                      </div>
                    </li>
                  ))}
                </ol>
              </section>
            )}
            <Pager page={d.page} pages={d.pages} count={d.count} onPage={setPage} />
          </>
        )}
      </Await>
    </Page>
  );
}
