"use client";

// Company designs: prebuilt brand designs for named companies. Staff approve a company (with a written note), choose the e-mail domains
// whose members may use it, mark each design ready or on, preview it in a sandboxed frame, and grant or take away single workspaces.
// Nothing is shown to customers until the company is approved and on.
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/app/ui";
import { Dialog } from "@/components/ops/shared";
import { PackFrame } from "@/components/packs/PackFrame";
import { PackLogo } from "@/components/packs/PackLogo";
import { sa } from "@/lib/staff-admin/api";
import { fmtWhen } from "@/lib/staff-admin/format";
import { addDomains, enableProblem, readyCount, sampleBench, statusWord } from "@/lib/staff-admin/packs";
import { isPackUrl } from "@/lib/packs/bridge";
import type { StaffCompanyPack, StaffPackDesign } from "@/lib/types";
import { CompanyPicker, type PickChip } from "./pickers";
import { Await, NoRows, Page, Pill, RoleButton, Table, td, useCan, useFail } from "./ui";

const KEY = ["staff-company-packs"] as const;

function Logo({ pack, size = 36 }: { pack: Pick<StaffCompanyPack, "logo_url" | "colors" | "name">; size?: number }) {
  return <PackLogo logoUrl={pack.logo_url} name={pack.name} colors={pack.colors} style={{ inlineSize: size * 1.8, blockSize: size, borderRadius: 8, border: "1px solid var(--line)", flex: "none", padding: 4 }} />;
}

/** A design opened in the same sandboxed frame the card page uses, with a sample card (2, 6 or 10 contacts, English or Arabic). */
function PreviewDialog({ pack, design, onClose }: { pack: StaffCompanyPack; design: StaffPackDesign; onClose: () => void }) {
  const [n, setN] = useState(6);
  const [lang, setLang] = useState<"en" | "ar">("en");
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const bench = useMemo(() => sampleBench(pack, n, lang, origin), [pack, n, lang, origin]);
  const pick = <T extends string | number>(value: T, set: (v: T) => void, items: readonly T[], label: (v: T) => string, aria: string) => (
    <div className="row" role="group" aria-label={aria}>
      {items.map((v) => <button key={String(v)} type="button" className={value === v ? "btn sm" : "btn ghost sm"} aria-pressed={value === v} onClick={() => set(v)}>{label(v)}</button>)}
    </div>
  );
  return (
    <Dialog title={`${pack.name}: ${design.name}`} onClose={onClose} wide footer={<button type="button" className="btn" onClick={onClose}>Close</button>}>
      <div style={{ display: "grid", gap: 10, justifyItems: "start" }}>
        <div className="row" style={{ flexWrap: "wrap", gap: 14 }}>
          {pick(n, setN, [2, 6, 10] as const, (v) => `${v} contacts`, "Number of contacts")}
          {pick(lang, setLang, ["en", "ar"] as const, (v) => (v === "en" ? "English" : "Arabic (right to left)"), "Language")}
        </div>
        <div style={{ inlineSize: 390, maxInlineSize: "100%", blockSize: 700, border: "1px solid var(--line)", borderRadius: 18, overflow: "hidden", direction: "ltr" }}>
          {isPackUrl(design.url) ? (
            <PackFrame key={design.url} url={design.url} data={bench.data} actions={bench.actions} title={`${pack.name}: ${design.name}`} colors={pack.colors} logoUrl={pack.logo_url} name={pack.name} preview
              fallback={<div style={{ display: "grid", placeItems: "center", blockSize: "100%", padding: 20, textAlign: "center", background: pack.colors.primary, color: "#fff" }}>This design file is not there yet, or it did not start. Check the file at {design.url}.</div>} />
          ) : <p className="err" style={{ padding: 16 }}>The address of this design is not allowed: {design.url}</p>}
        </div>
        <span className="hint">Opens with sample data. The test page for designers is /company-packs/_runtime/harness.html.</span>
      </div>
    </Dialog>
  );
}

function DomainsEditor({ pack, onSaved }: { pack: StaffCompanyPack; onSaved: () => Promise<void> }) {
  const toast = useToast();
  const fail = useFail();
  const [list, setList] = useState(pack.domains);
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const dirty = list.join("|") !== pack.domains.join("|");
  function add(raw: string) {
    const r = addDomains(list, raw);
    setList(r.list);
    setErr(r.bad.length ? `Not a domain: ${r.bad.join(", ")}` : "");
    setText(r.bad.join(" "));
  }
  async function save() {
    setBusy(true);
    try { await sa.updateCompanyPack(pack.slug, { domains: list }); toast("Domains saved"); await onSaved(); } catch (e) { setErr(fail(e)); } finally { setBusy(false); }
  }
  return (
    <div style={{ display: "grid", gap: 6 }}>
      <label htmlFor={`dom-${pack.slug}`}><b>E-mail domains</b> <span className="hint">People with an e-mail on these domains count as members of the company.</span></label>
      <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
        {list.map((d) => (
          <span key={d} className="chip" style={{ display: "inline-flex", gap: 6, alignItems: "center", padding: "2px 8px", border: "1px solid var(--line)", borderRadius: 999 }}>
            <span dir="ltr">{d}</span>
            <button type="button" className="btn ghost sm" aria-label={`Remove ${d}`} style={{ padding: "0 6px" }} onClick={() => setList(list.filter((x) => x !== d))}>x</button>
          </span>
        ))}
        {list.length === 0 && <span className="hint">No domain yet.</span>}
      </div>
      <div className="row">
        <input
          id={`dom-${pack.slug}`} dir="ltr" value={text} placeholder="pearlbank.com" disabled={false} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(text); } }}
          onBlur={() => text.trim() && add(text)}
        />
        <RoleButton perm="flags" className="btn sm ghost" onClick={() => add(text)}>Add</RoleButton>
        <RoleButton perm="flags" className="btn sm" disabled={!dirty || busy} onClick={() => void save()}>Save domains</RoleButton>
      </div>
      {err && <span className="err" role="alert">{err}</span>}
    </div>
  );
}

function Grants({ pack, onChanged }: { pack: StaffCompanyPack; onChanged: () => Promise<void> }) {
  const qc = useQueryClient();
  const toast = useToast();
  const fail = useFail();
  const canEdit = useCan("flags");
  const q = useQuery({ queryKey: ["staff-pack-grants", pack.slug], queryFn: () => sa.packGrants(pack.slug) });
  const [chips, setChips] = useState<PickChip[]>([]);
  const [wid, setWid] = useState("");
  const [err, setErr] = useState("");
  async function refresh() { await qc.invalidateQueries({ queryKey: ["staff-pack-grants", pack.slug] }); await onChanged(); }
  async function grant(id: string) {
    setErr("");
    try { await sa.grantPack(pack.slug, id.trim()); toast("Access given"); setChips([]); setWid(""); await refresh(); } catch (e) { setErr(fail(e)); }
  }
  async function revoke(id: string) {
    try { await sa.revokePack(pack.slug, id); toast("Access removed"); await refresh(); } catch (e) { setErr(fail(e)); }
  }
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <div><b>Extra access</b> <span className="hint">Give one company workspace the designs without an e-mail domain match (for example a partner or a subsidiary).</span></div>
      <Await q={q}>
        {(d) => d.grants.length === 0 ? <NoRows>No company was given access by hand.</NoRows> : (
          <Table head={["Workspace", "Given", "By", ""]}>
            {d.grants.map((g) => (
              <tr key={g.workspace_id}>
                <td style={td}><b>{g.workspace_name}</b><div className="hint" dir="ltr">{g.workspace_id}</div></td>
                <td style={td}>{fmtWhen(g.granted_at)}</td>
                <td style={td}>{g.granted_by_name || "-"}</td>
                <td style={td}><RoleButton perm="flags" className="btn ghost sm" onClick={() => void revoke(g.workspace_id)}>Revoke</RoleButton></td>
              </tr>
            ))}
          </Table>
        )}
      </Await>
      <div className="row" style={{ flexWrap: "wrap" }}>
        <CompanyPicker
          selected={chips} label="Find a company to give access" disabled={!canEdit} testId="pack-grant-picker"
          onChange={(next) => { const added = next.find((c) => !chips.some((x) => x.value === c.value)); if (added) void grant(added.value); }}
        />
      </div>
      <div className="row">
        <label htmlFor={`wid-${pack.slug}`} className="hint">Or a workspace id</label>
        <input id={`wid-${pack.slug}`} dir="ltr" value={wid} onChange={(e) => setWid(e.target.value)} placeholder="00000000-0000-0000-0000-000000000000" />
        <RoleButton perm="flags" className="btn sm" disabled={!wid.trim()} onClick={() => void grant(wid)}>Give access</RoleButton>
      </div>
      {err && <span className="err" role="alert">{err}</span>}
    </div>
  );
}

function Panel({ pack }: { pack: StaffCompanyPack }) {
  const qc = useQueryClient();
  const toast = useToast();
  const fail = useFail();
  const [note, setNote] = useState(pack.approval_note);
  const [err, setErr] = useState("");
  const [confirm, setConfirm] = useState<null | "on" | "off">(null);
  const [preview, setPreview] = useState<StaffPackDesign | null>(null);
  const [busy, setBusy] = useState(false);
  const canEdit = useCan("flags");
  const refresh = () => qc.invalidateQueries({ queryKey: KEY });
  const problem = enableProblem(pack, note);

  async function run(fn: () => Promise<unknown>, done: string) {
    setErr("");
    setBusy(true);
    try { await fn(); toast(done); await refresh(); } catch (e) { setErr(fail(e)); } finally { setBusy(false); }
  }

  return (
    <section className="panel" style={{ padding: 14, display: "grid", gap: 14 }} aria-label={`${pack.name} company designs`} data-pack-panel={pack.slug}>
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
        <div className="row" style={{ gap: 10 }}>
          <Logo pack={pack} size={44} />
          <div><h2 style={{ fontSize: 17, margin: 0 }}>{pack.name}</h2><span className="hint" dir="rtl">{pack.name_ar}</span></div>
          <Pill tone={pack.enabled ? "ok" : ""}>{statusWord(pack)}</Pill>
        </div>
        {pack.enabled
          ? <RoleButton perm="flags" className="btn danger sm" disabled={busy} onClick={() => setConfirm("off")}>Turn off</RoleButton>
          : <RoleButton perm="flags" className="btn sm" disabled={busy || !!problem} title={problem || undefined} onClick={() => setConfirm("on")}>Turn on</RoleButton>}
      </div>

      <div style={{ display: "grid", gap: 6 }}>
        <label htmlFor={`note-${pack.slug}`}><b>Approval note</b> <span className="hint">Who at the company agreed, and where it is written down. Needed before the designs go live.</span></label>
        <textarea id={`note-${pack.slug}`} rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="For example: Approved by the brand team of the company (e-mail of 12 March, reference 123)." />
        <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
          <span className="hint">{pack.approved_at ? `Approved by ${pack.approved_by_name || "someone"} on ${fmtWhen(pack.approved_at)}.` : "Not approved yet."}</span>
          <RoleButton perm="flags" className="btn ghost sm" disabled={busy || note.trim() === pack.approval_note.trim()} onClick={() => void run(() => sa.updateCompanyPack(pack.slug, { approval_note: note.trim() }), "Note saved")}>Save note</RoleButton>
        </div>
        {!pack.enabled && problem && <span className="hint">{problem}</span>}
      </div>

      <DomainsEditor key={pack.domains.join("|")} pack={pack} onSaved={refresh} />

      <div style={{ display: "grid", gap: 6 }}>
        <b>Designs</b>
        <Table head={["Design", "How it works", "Ready", "On", ""]}>
          {pack.designs.map((d) => (
            <tr key={d.key} data-design-row={d.key}>
              <td style={td}><b>{d.name}</b><div className="hint" dir="rtl" style={{ textAlign: "start" }}>{d.name_ar}</div><div className="hint" dir="ltr">{d.url}</div></td>
              <td style={td}>{d.mechanic || "-"}</td>
              <td style={td}><label className="row"><input type="checkbox" checked={d.ready} disabled={!canEdit} onChange={(e) => void run(() => sa.updatePackDesign(pack.slug, d.key, { ready: e.target.checked }), e.target.checked ? "Marked ready" : "Marked not ready")} /> <span className="sr-only">Ready: {d.name}</span></label></td>
              <td style={td}><label className="row"><input type="checkbox" checked={d.enabled} disabled={!canEdit} onChange={(e) => void run(() => sa.updatePackDesign(pack.slug, d.key, { enabled: e.target.checked }), e.target.checked ? "Design on" : "Design off")} /> <span className="sr-only">On: {d.name}</span></label></td>
              <td style={td}><button type="button" className="btn ghost sm" onClick={() => setPreview(d)}>Preview</button></td>
            </tr>
          ))}
        </Table>
      </div>

      <Grants pack={pack} onChanged={refresh} />
      {err && <span className="err" role="alert">{err}</span>}

      {confirm && (
        <Dialog
          title={confirm === "on" ? `Turn on the designs of ${pack.name}?` : `Turn off the designs of ${pack.name}?`}
          onClose={() => setConfirm(null)}
          footer={<>
            <button type="button" className="btn ghost" onClick={() => setConfirm(null)}>Cancel</button>
            <button type="button" className={`btn ${confirm === "off" ? "danger" : ""}`} disabled={busy} onClick={() => { const on = confirm === "on"; setConfirm(null); void run(async () => { if (on && note.trim() !== pack.approval_note.trim()) await sa.updateCompanyPack(pack.slug, { approval_note: note.trim() }); await sa.updateCompanyPack(pack.slug, { enabled: on }); }, on ? "Designs are on" : "Designs are off"); }}>
              {confirm === "on" ? "Turn on" : "Turn off"}
            </button>
          </>}
        >
          {confirm === "on"
            ? <p>Employees of {pack.name} will see and can use these designs. Anyone can look at them in the editor. This is written to the audit log.</p>
            : <p>Cards that use these designs go back to their normal design at once. The choice is kept, so turning the designs on again brings them back. This is written to the audit log.</p>}
        </Dialog>
      )}
      {preview && <PreviewDialog pack={pack} design={preview} onClose={() => setPreview(null)} />}
    </section>
  );
}

export default function CompanyPacks() {
  const q = useQuery({ queryKey: KEY, queryFn: sa.companyPacks });
  const [slug, setSlug] = useState<string | null>(null);
  return (
    <Page title="Company designs" sub="Prebuilt brand designs for named companies. Anyone can look at them; only people of that company can use them. A company is shown only after it is approved and turned on.">
      <Await q={q}>
        {(d) => {
          const open = d.packs.find((p) => p.slug === slug) ?? null;
          return (
            <>
              {d.packs.length === 0 ? <NoRows>No company designs yet. They appear here when their files are added.</NoRows> : (
                <Table head={["Company", "Sector", "Status", "Designs ready", "Extra access", ""]}>
                  {d.packs.map((p) => (
                    <tr key={p.slug} data-pack-row={p.slug} aria-selected={slug === p.slug}>
                      <td style={td}><span className="row" style={{ gap: 10 }}><Logo pack={p} /><span><b>{p.name}</b><div className="hint" dir="rtl" style={{ textAlign: "start" }}>{p.name_ar}</div></span></span></td>
                      <td style={td}>{p.sector || "-"}</td>
                      <td style={td}><Pill tone={p.enabled ? "ok" : ""}>{statusWord(p)}</Pill></td>
                      <td style={td}>{readyCount(p)} of {p.designs.length}</td>
                      <td style={td}>{p.grants_count}</td>
                      <td style={td}><button type="button" className="btn ghost sm" onClick={() => setSlug(slug === p.slug ? null : p.slug)}>{slug === p.slug ? "Close" : "Open"}</button></td>
                    </tr>
                  ))}
                </Table>
              )}
              {open && <Panel key={open.slug} pack={open} />}
            </>
          );
        }}
      </Await>
    </Page>
  );
}
