"use client";

// The "Demo requests" tab of the applications screen: visitors who tried the public demo card page and asked for a demo.
// Status (new, contacted, closed) and notes; the same permissions as the applications table (the "notes" role right).
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/app/ui";
import { Dialog } from "@/components/ops/shared";
import { countryName } from "@/lib/countries";
import { sa, type DemoRequest } from "@/lib/staff-admin/api";
import { fmtDay, fmtWhen } from "@/lib/staff-admin/format";
import { Await, NoRows, RoleButton, Table, td, useCan, useFail } from "./ui";

const STATUSES = ["new", "contacted", "closed"] as const;

function useUpdate() {
  const qc = useQueryClient();
  const toast = useToast();
  const fail = useFail();
  return async (id: string, body: { status?: string; note?: string }): Promise<boolean> => {
    try {
      await sa.updateDemoRequest(id, body);
      toast("Saved. Logged.");
      await qc.invalidateQueries({ queryKey: ["staff-demo-requests"] });
      return true;
    } catch (e) {
      toast(fail(e));
      return false;
    }
  };
}

function Drawer({ d, onClose }: { d: DemoRequest; onClose: () => void }) {
  const update = useUpdate();
  const [note, setNote] = useState("");
  return (
    <Dialog title={d.company} onClose={onClose} wide>
      <div style={{ display: "grid", gap: 12 }}>
        <div>
          <b>{d.name}</b> - <a href={`mailto:${d.email}`}>{d.email}</a>
          <div className="hint">
            {d.size ? `${d.size} people, ` : ""}{d.country ? `${countryName(d.country, "en")}, ` : ""}language {d.language || "unknown"}, asked {fmtWhen(d.created_at)}
            {d.top ? `, tried look ${d.top}` : ""}{d.accent ? ` in ${d.accent}` : ""}
          </div>
        </div>
        {d.message && <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>&ldquo;{d.message}&rdquo;</p>}
        <div className="row">
          {STATUSES.map((s) => (
            <RoleButton key={s} perm="notes" className={`btn sm ${d.status === s ? "" : "ghost"}`} disabled={d.status === s} onClick={() => void update(d.id, { status: s }).then((ok) => ok && onClose())}>{s}</RoleButton>
          ))}
        </div>
        <div className="row" style={{ alignItems: "flex-start" }}>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} placeholder="Add a note" aria-label="Note" style={{ flex: 1, minWidth: 220 }} />
          <RoleButton perm="notes" className="btn sm" disabled={!note.trim()} onClick={() => void update(d.id, { note: note.trim() }).then((ok) => ok && setNote(""))}>Add note</RoleButton>
        </div>
        <section>
          <h4>Notes</h4>
          {d.notes.length === 0 && <span className="hint">None.</span>}
          {d.notes.map((n, i) => <div key={i}><b>{n.who}</b> {n.text} <span className="hint">{fmtWhen(n.t)}</span></div>)}
        </section>
        <span className="hint">Kept for 180 days, then deleted.</span>
      </div>
    </Dialog>
  );
}

export function DemoRequests() {
  const [stage, setStage] = useState<string>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const update = useUpdate();
  const allowed = useCan("notes");
  const q = useQuery({ queryKey: ["staff-demo-requests"], queryFn: () => sa.demoRequests({ page_size: "100" }), refetchInterval: 60_000 });
  const open = q.data?.results.find((d) => d.id === openId) ?? null;
  return (
    <>
      <Await q={q}>
        {(d) => d.results.length === 0 ? <NoRows>No demo requests yet. Visitors ask for one at the end of the public page /demo.</NoRows> : (
          <>
            <div className="row" role="group" aria-label="Status" style={{ gap: 6 }}>
              {["all", ...STATUSES].map((s) => (
                <button key={s} type="button" className={`btn sm ${stage === s ? "" : "ghost"}`} aria-pressed={stage === s} onClick={() => setStage(s)} style={{ textTransform: "capitalize" }}>
                  {s}{s !== "all" && <span className="pill" style={{ marginInlineStart: 6 }}>{d.counts[s] ?? 0}</span>}
                </button>
              ))}
            </div>
            <Table head={["Person and company", "Size", "Country", "Look", "Asked", "Status"]}>
              {d.results.filter((r) => stage === "all" || r.status === stage).map((r) => (
                <tr key={r.id}>
                  <td style={td}>
                    <button type="button" onClick={() => setOpenId(r.id)} style={{ background: "none", border: 0, padding: 0, textAlign: "start", cursor: "pointer", display: "grid", gap: 2 }}>
                      <b>{r.name}</b><span className="hint">{r.company} - {r.email}</span>
                    </button>
                  </td>
                  <td style={{ ...td, whiteSpace: "nowrap" }}>{r.size || "-"}</td>
                  <td style={td}>{r.country ? countryName(r.country, "en") : "-"}</td>
                  <td style={td}>{r.top ?? "-"}</td>
                  <td style={{ ...td, whiteSpace: "nowrap" }}>{fmtDay(r.created_at)}</td>
                  <td style={td}>
                    <select value={r.status} disabled={!allowed} title={allowed ? undefined : "Your role cannot change requests"} aria-label={`Status, ${r.company}`} onChange={(e) => void update(r.id, { status: e.target.value })}>
                      {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </Table>
          </>
        )}
      </Await>
      {open && <Drawer d={open} onClose={() => setOpenId(null)} />}
    </>
  );
}
