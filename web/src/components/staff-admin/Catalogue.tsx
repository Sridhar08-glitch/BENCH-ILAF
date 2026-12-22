"use client";

// Billing > Catalogue: the extras a personal card can buy, with their prices and limits. Staff list, create and edit them here;
// a price change applies to new purchases at once and to existing buyers at their next renewal. Below: usage and yearly revenue.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/app/ui";
import { Dialog } from "@/components/ops/shared";
import { sa } from "@/lib/staff-admin/api";
import {
  LIMIT_UNITS, bodyOf, emptyForm, formOf, formProblems, limitWord, priceWarning, type CatalogueRow, type ExtraForm, type FormProblem,
} from "@/lib/staff-admin/catalogue";
import { qar } from "@/lib/staff-admin/billing";
import { Await, Kpi, NoRows, Pill, RoleButton, Table, td, useFail } from "./ui";

const PROBLEM: Record<FormProblem, string> = {
  code: "The code needs 2 to 40 letters, digits, dashes or underscores (lower case).",
  name: "Give the extra an English name.",
  price: "Enter the yearly price in QAR, for example 60 or 60.50.",
  priceMonth: "The monthly price must be an amount in QAR, or empty when the extra is not sold monthly.",
  limit: "The limit must be a whole number, or empty for none.",
  unit: "Say what the limit counts (for example products).",
  order: "The order must be a whole number.",
  currency: "The currency has three letters.",
};

function ExtraDialog({ row, onClose }: { row: CatalogueRow | null; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const fail = useFail();
  const creating = row === null;
  const [f, setF] = useState<ExtraForm>(() => (row ? formOf(row) : emptyForm()));
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const problems = formProblems(f, creating);
  const warning = row ? priceWarning(row, f, qar) : null;
  const set = <K extends keyof ExtraForm>(k: K, v: ExtraForm[K]) => setF((x) => ({ ...x, [k]: v }));

  async function save() {
    if (problems.length) return setErr(PROBLEM[problems[0]]);
    setBusy(true);
    setErr("");
    try {
      const body = bodyOf(f, creating);
      if (creating) await sa.createExtra(body);
      else {
        const saved = await sa.updateExtra(row.code, body);
        const buyers = saved.price_change?.existing_buyers ?? 0;
        if (saved.price_change || (saved as { price_changes?: object }).price_changes && Object.keys((saved as { price_changes?: object }).price_changes ?? {}).length) toast(`Saved. The new price applies to new purchases now and to ${buyers} existing ${buyers === 1 ? "card" : "cards"} at renewal.`);
        else toast("Saved.");
      }
      if (creating) toast("Extra created.");
      await qc.invalidateQueries({ queryKey: ["staff-catalogue"] });
      onClose();
    } catch (e) {
      setErr(fail(e));
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={creating ? "New extra" : `Edit ${row.name_en}`}
      onClose={onClose}
      wide
      footer={<><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button type="button" className="btn" disabled={busy} onClick={() => void save()}>{busy ? "Saving..." : creating ? "Create extra" : "Save"}</button></>}
    >
      <div style={{ display: "grid", gap: 10 }}>
        <div className="notice warn" role="note" data-price-warning>
          <div className="grow"><b>A price change applies to new purchases now and to renewals later.</b> Cards that already have this extra keep their old price until their next renewal date.</div>
        </div>
        {warning && <div className="notice bad" role="alert" data-price-change><div className="grow">{warning}</div></div>}
        {creating && (
          <div className="two">
            <label>Code<input className="ltr" value={f.code} maxLength={40} onChange={(e) => set("code", e.target.value.toLowerCase())} placeholder="video_pack" /><span className="hint">Cannot be changed later. A new extra only unlocks something the app already knows by its code.</span></label>
            <label>Kind<select value={f.kind} onChange={(e) => set("kind", e.target.value as ExtraForm["kind"])}><option value="section">Section (a block on the card)</option><option value="limit_pack">Limit pack (more of a section)</option><option value="feature">Feature</option></select></label>
          </div>
        )}
        <div className="two">
          <label>Name (English)<input value={f.name_en} maxLength={80} onChange={(e) => set("name_en", e.target.value)} /></label>
          <label>Name (Arabic)<input dir="rtl" value={f.name_ar} maxLength={80} onChange={(e) => set("name_ar", e.target.value)} /></label>
        </div>
        <div className="two">
          <label>Description (English)<input value={f.description_en} maxLength={200} onChange={(e) => set("description_en", e.target.value)} /></label>
          <label>Description (Arabic)<input dir="rtl" value={f.description_ar} maxLength={200} onChange={(e) => set("description_ar", e.target.value)} /></label>
        </div>
        <div className="two">
          <label>Yearly price<input className="ltr" inputMode="decimal" value={f.price} aria-invalid={problems.includes("price")} onChange={(e) => set("price", e.target.value)} /><span className="hint">In {f.currency || "QAR"}, per card per year. Two decimals at most.</span></label>
          <label>Monthly price<input className="ltr" inputMode="decimal" value={f.priceMonth} placeholder="Not sold monthly" aria-invalid={problems.includes("priceMonth")} onChange={(e) => set("priceMonth", e.target.value)} /><span className="hint">Per card per month. Empty means the extra is only sold yearly.</span></label>
        </div>
        <div className="two">
          <label>Billed<select value={f.interval} onChange={(e) => set("interval", e.target.value as ExtraForm["interval"])}><option value="year">Every year, with the card</option><option value="one_time">One time</option></select></label>
        </div>
        <div className="two">
          <label>Limit<input className="ltr" inputMode="numeric" value={f.limit_value} placeholder="No number" aria-invalid={problems.includes("limit")} onChange={(e) => set("limit_value", e.target.value)} /><span className="hint">For a pack: how many it adds. Empty means all, or not applicable.</span></label>
          <label>Limit counts<select value={f.limit_unit} onChange={(e) => set("limit_unit", e.target.value)}><option value="">Nothing</option>{LIMIT_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}</select></label>
        </div>
        <div className="two">
          <label>Currency<input className="ltr" maxLength={3} value={f.currency} onChange={(e) => set("currency", e.target.value.toUpperCase())} /></label>
          <label>Sort order<input className="ltr" inputMode="numeric" value={f.sort_order} onChange={(e) => set("sort_order", e.target.value)} /></label>
        </div>
        <label>Applies to<select value="personal" disabled><option value="personal">Personal workspaces</option></select><span className="hint">Company and Enterprise cards have every extra included in their plan price, so extras are only sold to personal workspaces.</span></label>
        <label style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><input type="checkbox" checked={f.active} onChange={(e) => set("active", e.target.checked)} />On sale (turn off to stop selling it; cards that have it keep it)</label>
        {err && <span className="err" role="alert">{err}</span>}
      </div>
    </Dialog>
  );
}

export function Catalogue() {
  const list = useQuery({ queryKey: ["staff-catalogue", "list"], queryFn: sa.extras });
  const report = useQuery({ queryKey: ["staff-catalogue", "report"], queryFn: sa.extrasReport });
  const [edit, setEdit] = useState<CatalogueRow | null | "new">(null);

  return (
    <>
      <div className="notice warn" role="note" data-catalogue-banner>
        <div className="grow"><b>A price change applies to new purchases now and to renewals later.</b> A card that already has an extra pays the old price until its own renewal date. Prices below are QAR per card, monthly and yearly.</div>
      </div>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <span className="hint">{list.data?.applies_note ?? "Extras are sold to personal workspaces. Company and Enterprise cards have everything included."}</span>
        <RoleButton perm="plans" onClick={() => setEdit("new")}>New extra</RoleButton>
      </div>
      <Await q={list}>
        {(d) => d.extras.length === 0 ? <NoRows>No extras yet.</NoRows> : (
          <Table head={["Order", "Code", "Name", "Kind", "Monthly", "Yearly", "Billed", "Limit", "Applies to", "Cards", "Yearly revenue", "Status", ""]}>
            {d.extras.map((e) => (
              <tr key={e.code} data-extra-row={e.code}>
                <td style={td}>{e.sort_order}</td>
                <td style={td}><code>{e.code}</code></td>
                <td style={td}><b>{e.name_en}</b><div className="hint" dir="rtl" style={{ textAlign: "start" }}>{e.name_ar || "-"}</div></td>
                <td style={td}>{e.kind}</td>
                <td style={{ ...td, whiteSpace: "nowrap" }}>{e.price_month_minor == null ? "-" : qar(e.price_month_minor)}</td>
                <td style={{ ...td, whiteSpace: "nowrap" }}>{qar(e.price_year_minor ?? e.price_minor)}</td>
                <td style={td}>{e.interval === "year" ? "Yearly" : "One time"}</td>
                <td style={td}>{limitWord(e)}</td>
                <td style={td}>{e.applies_to}</td>
                <td style={td}>{e.cards}</td>
                <td style={{ ...td, whiteSpace: "nowrap" }}>{qar(e.revenue_minor)}</td>
                <td style={td}>{e.active ? <Pill tone="ok">On sale</Pill> : <Pill>Off</Pill>}</td>
                <td style={td}><RoleButton perm="plans" className="btn ghost sm" onClick={() => setEdit(e)}>Edit</RoleButton></td>
              </tr>
            ))}
          </Table>
        )}
      </Await>

      <div className="sechead">Usage and yearly revenue</div>
      <Await q={report}>
        {(r) => (
          <>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 10 }}>
              <Kpi label="Cards with a purchase" value={String(r.total_cards)} />
              <Kpi label="Yearly revenue from cards and extras" value={qar(r.total_revenue_minor)} hint="At the prices buyers pay now, before any price change reaches them." />
            </div>
            <Table head={["Item", "Cards using it", "Yearly revenue", "Share"]}>
              {r.rows.map((row) => (
                <tr key={row.code}>
                  <td style={td}><b>{row.name_en}</b> <code className="hint">{row.code}</code></td>
                  <td style={td}>{row.cards}</td>
                  <td style={{ ...td, whiteSpace: "nowrap" }}>{qar(row.revenue_minor)}</td>
                  <td style={td}>{r.total_revenue_minor > 0 ? `${Math.round((row.revenue_minor / r.total_revenue_minor) * 100)}%` : "-"}</td>
                </tr>
              ))}
            </Table>
          </>
        )}
      </Await>
      {edit !== null && <ExtraDialog row={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
    </>
  );
}
