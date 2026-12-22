"use client";

// Marketplace moderation: every shop listing, hide or show a shop, feature a shop. English only, in the staff style.
// Reading is open to all staff; changes are for admins (like the other writes). Every change is in the audit log.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/app/ui";
import { call } from "@/lib/designs/api";
import { fmtWhen } from "@/lib/staff-admin/format";
import { Await, Chips, NoRows, Page, Pill, ReasonDialog, RoleButton, Table, td, useDebounced } from "./ui";

interface Row {
  card_id: string;
  slug: string;
  name: string;
  owner: { name?: string; email?: string } | null;
  enabled: boolean;
  category: string;
  tagline: string;
  city: string;
  country: string;
  hidden_by_staff: boolean;
  hidden_note: string;
  featured: boolean;
  paused: boolean;
  card_status: string;
  updated_at: string | null;
}
interface Paged { count: number; page: number; pages: number; results: Row[] }

const STATES = [{ key: "", label: "All" }, { key: "enabled", label: "Opted in" }, { key: "listed", label: "Showing" }, { key: "hidden", label: "Hidden" }, { key: "featured", label: "Featured" }] as const;
type State = (typeof STATES)[number]["key"];
type Act = "hide" | "unhide" | "feature" | "unfeature";

const get = (query: Record<string, string | undefined>) => call<Paged>("staff/marketplace/listings", { staff: true, query });
const act = (id: string, a: Act, note: string) => call<Row>(`staff/marketplace/listings/${id}/${a}`, { staff: true, method: "POST", body: { note } });

export default function MarketplaceAdmin() {
  const [state, setState] = useState<State>("");
  const [text, setText] = useState("");
  const [page, setPage] = useState(1);
  const dq = useDebounced(text.trim(), 300);
  const q = useQuery({ queryKey: ["staff-marketplace", state, dq, page], queryFn: () => get({ state: state || undefined, q: dq || undefined, page: String(page) }) });
  const qc = useQueryClient();
  const toast = useToast();
  const [target, setTarget] = useState<{ row: Row; act: Act } | null>(null);
  const done = async () => { toast("Saved and logged"); await qc.invalidateQueries({ queryKey: ["staff-marketplace"] }); };
  const WORDS: Record<Act, { title: string; confirm: string; danger?: boolean; minLength: number }> = {
    hide: { title: "Hide this shop from the marketplace", confirm: "Hide", danger: true, minLength: 5 },
    unhide: { title: "Show this shop in the marketplace again", confirm: "Show again", minLength: 0 },
    feature: { title: "Feature this shop", confirm: "Feature", minLength: 0 },
    unfeature: { title: "Remove this shop from the featured row", confirm: "Remove", minLength: 0 },
  };
  return (
    <Page title="Marketplace" sub="Shops that opted in to the public marketplace. Hide a shop that breaks the rules, or feature a good one (up to 6 show in the featured row). Switch the marketplace on or off in Feature switches.">
      <div style={{ display: "grid", gap: 12 }}>
        <div className="row" style={{ flexWrap: "wrap" }}>
          <input type="search" value={text} onChange={(e) => { setText(e.target.value); setPage(1); }} placeholder="Search by shop, tagline, city or owner e-mail" aria-label="Search shops" style={{ minWidth: 260 }} />
          <Chips items={STATES} value={state} onChange={(v) => { setState(v); setPage(1); }} />
        </div>
        <Await q={q}>
          {(d) => d.results.length === 0 ? <NoRows>No shops match.</NoRows> : (
            <>
              <Table head={["Shop", "Owner", "Where", "Updated", "State", ""]}>
                {d.results.map((r) => (
                  <tr key={r.card_id}>
                    <td style={td}><b>{r.name}</b><br /><span className="hint">/c/{r.slug}{r.tagline ? ` · ${r.tagline}` : ""}</span></td>
                    <td style={td}>{r.owner?.email ?? ""}</td>
                    <td style={td}>{[r.category, r.city, r.country].filter(Boolean).join(", ")}</td>
                    <td style={td}>{fmtWhen(r.updated_at)}</td>
                    <td style={td}>
                      {r.hidden_by_staff ? <Pill tone="bad">Hidden</Pill> : r.enabled ? <Pill tone="ok">Opted in</Pill> : <Pill>Not opted in</Pill>}
                      {r.featured && <> <Pill tone="warn">Featured</Pill></>}
                      {r.paused && <> <Pill>Plan paused</Pill></>}
                    </td>
                    <td style={td}>
                      <span className="row" style={{ flexWrap: "wrap", gap: 6 }}>
                        <RoleButton perm="flags" className="btn ghost sm" onClick={() => setTarget({ row: r, act: r.hidden_by_staff ? "unhide" : "hide" })}>{r.hidden_by_staff ? "Show again" : "Hide"}</RoleButton>
                        <RoleButton perm="flags" className="btn ghost sm" onClick={() => setTarget({ row: r, act: r.featured ? "unfeature" : "feature" })}>{r.featured ? "Unfeature" : "Feature"}</RoleButton>
                      </span>
                    </td>
                  </tr>
                ))}
              </Table>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <button type="button" className="btn ghost sm" disabled={d.page <= 1} onClick={() => setPage(d.page - 1)}>Previous</button>
                <span className="hint">Page {d.page} of {d.pages} ({d.count} shops)</span>
                <button type="button" className="btn ghost sm" disabled={d.page >= d.pages} onClick={() => setPage(d.page + 1)}>Next</button>
              </div>
            </>
          )}
        </Await>
        {target && (
          <ReasonDialog
            title={`${WORDS[target.act].title}: ${target.row.name}`} confirm={WORDS[target.act].confirm} danger={WORDS[target.act].danger} minLength={WORDS[target.act].minLength}
            onClose={() => setTarget(null)} onConfirm={async (note) => { await act(target.row.card_id, target.act, note); await done(); }}
          />
        )}
      </div>
    </Page>
  );
}
