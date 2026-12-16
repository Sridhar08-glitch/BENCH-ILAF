"use client";

// Feature switches: off, on for chosen companies, or on for everyone (with a rollout percent). Everyone can look; only an admin edits.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/app/ui";
import { sa, type Flag } from "@/lib/staff-admin/api";
import { fmtWhen } from "@/lib/staff-admin/format";
import { CompanyPicker, type PickChip } from "./pickers";
import { Await, Page, Pill, ReasonDialog, RoleButton, toneOf, useCan } from "./ui";

const STATE_WORDS: Record<Flag["state"], string> = { off: "Off for everyone", selected: "On for chosen companies", everyone: "On" };

function FlagCard({ f }: { f: Flag }) {
  const qc = useQueryClient();
  const toast = useToast();
  const canEdit = useCan("flags");
  const [percent, setPercent] = useState(String(f.rollout_percent));
  const [companies, setCompanies] = useState<PickChip[]>(f.companies.map((c) => ({ value: c.id, label: c.name })));
  const [dlg, setDlg] = useState<null | { state: Flag["state"] }>(null);
  const save = async (body: { state?: string; rollout_percent?: number; company_ids?: string[]; reason?: string }) => { await sa.setFlag(f.key, body); toast("Saved and logged"); await qc.invalidateQueries({ queryKey: ["staff-flags"] }); };
  return (
    <section className={`panel sc-flag ${f.state}`} aria-label={f.key}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div><h2 style={{ fontSize: 16 }}>{f.key}</h2><span className="hint">{f.description}</span></div>
        <Pill tone={toneOf(f.state)}>{STATE_WORDS[f.state]}{f.state === "everyone" && f.rollout_percent < 100 ? ` (${f.rollout_percent}%)` : ""}</Pill>
      </div>
      <div className="sc-switch" role="group" aria-label={`State of ${f.key}`}>
        {(["everyone", "selected", "off"] as const).map((s) => {
          const label = s === "everyone" ? "On" : s === "selected" ? "Chosen companies" : "Off";
          return f.state === s
            ? <button key={s} type="button" aria-pressed="true" disabled>{label}</button>
            : <RoleButton key={s} perm="flags" className="" onClick={() => setDlg({ state: s })}>{label}</RoleButton>;
        })}
      </div>
      <div className="sc-rollout">
        <label htmlFor={`${f.key}-rollout`}>Rollout</label>
        <input id={`${f.key}-rollout`} type="range" min={0} max={100} step={5} value={Number(percent) || 0} onChange={(e) => setPercent(e.target.value)} disabled={!canEdit} aria-label={`Rollout percent for ${f.key}`} />
        <output htmlFor={`${f.key}-rollout`}>{Number(percent) || 0}%</output>
        <span className="hint">of companies</span>
        <RoleButton perm="flags" className="btn sm ghost" onClick={() => void save({ rollout_percent: Number(percent) }).catch(() => toast("Enter a whole number from 0 to 100"))}>Save rollout</RoleButton>
      </div>
      <div className="row">
        <span id={`${f.key}-companies`}>Chosen companies</span>
        <CompanyPicker selected={companies} onChange={setCompanies} label={`Chosen companies for ${f.key}`} disabled={!canEdit} testId={`flag-companies-${f.key}`} />
        <RoleButton perm="flags" className="btn sm ghost" onClick={() => void save({ company_ids: companies.map((c) => c.value) })}>Save companies</RoleButton>
      </div>
      {f.history.length > 0 && (
        <details><summary>History ({f.history.length})</summary>
          {f.history.map((h, i) => <div key={i} className="hint">{fmtWhen(h.at)} - {h.who}: {h.text}{h.reason ? ` - "${h.reason}"` : ""}</div>)}
        </details>
      )}
      {dlg && <ReasonDialog title={`${f.key}: ${STATE_WORDS[dlg.state]}`} text="The customer app asks for switches about once a minute, so the change shows within a minute." confirm="Change" minLength={dlg.state === "selected" ? 0 : 5} danger={dlg.state === "off"} onClose={() => setDlg(null)} onConfirm={(reason) => save({ state: dlg.state, reason: reason || undefined })} />}
    </section>
  );
}

export default function Flags() {
  const q = useQuery({ queryKey: ["staff-flags"], queryFn: sa.flags });
  return (
    <Page title="Feature switches" sub="Turn a feature off or on, for everyone or for chosen companies. Everything that exists today is on.">
      <Await q={q}>
        {(d) => (
          <>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 14 }}>{d.flags.map((f) => <FlagCard key={f.key} f={f} />)}</div>
            <section className="panel" style={{ padding: 14, display: "grid", gap: 6 }}><h2 style={{ fontSize: 16 }}>Recent changes</h2>
              {d.history.length === 0 && <span className="hint">No changes yet.</span>}
              {d.history.map((h, i) => <div key={i} className="row" style={{ justifyContent: "space-between" }}><span><b>{h.who}</b> {h.text}{h.reason ? ` - "${h.reason}"` : ""}</span><span className="hint">{fmtWhen(h.at)}</span></div>)}
            </section>
          </>
        )}
      </Await>
    </Page>
  );
}
