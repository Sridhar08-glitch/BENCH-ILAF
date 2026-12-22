"use client";

// Billing: what the plans earn and what is about to happen to them. Summary tiles, then tables for renewals, failed payments,
// free weeks, payments (with a CSV) and the plans; plus the free plan periods granted by hand (admin only).
import Link from "next/link";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/app/ui";
import { Dialog } from "@/components/ops/shared";
import { sa, type BillingData, type BillingPlan, type BillingSummary } from "@/lib/staff-admin/api";
import { PLAN_PROBLEM, extrasWord, isRetired, planBodyOf, planFormOf, planProblems, pricesWord, savingHint, seatsWord, type PlanForm } from "@/lib/staff-admin/plans";
import { cleanQuery, daysWord, qar, qarShort, renewalTone, renewalWord, stripeLink } from "@/lib/staff-admin/billing";
import { fmtDay, fmtWhen } from "@/lib/staff-admin/format";
import { Catalogue } from "./Catalogue";
import { Await, Kpi, NoRows, Page, Pager, Pill, RoleButton, Table, Tabs, td, useCan, useDebounced, useFail } from "./ui";

function GrantDialog({ plans, onClose }: { plans: { code: string; name: string }[]; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const fail = useFail();
  const [q, setQ] = useState("");
  const [company, setCompany] = useState<{ id: string; name: string } | null>(null);
  const [plan, setPlan] = useState("");
  const [seats, setSeats] = useState("");
  const [reason, setReason] = useState("");
  const [err, setErr] = useState("");
  const term = useDebounced(q.trim());
  const found = useQuery({ queryKey: ["staff-companies", term, "", "", "name", 1, "grant"], queryFn: () => sa.companies({ q: term }), enabled: term.length >= 2 && !company });
  const needsSeats = plan === "enterprise";
  async function grant() {
    if (!company) return;
    setErr("");
    try {
      const r = await sa.grantPlan({ company_id: company.id, plan_code: plan || undefined, seats: seats ? Number(seats) : undefined, reason });
      toast(`${r.company}: ${r.plan}, ${r.seats} seats, until ${fmtDay(r.until)}`);
      await qc.invalidateQueries({ queryKey: ["staff-billing"] });
      onClose();
    } catch (e) { setErr(fail(e)); }
  }
  return (
    <Dialog title="Grant a free plan period" onClose={onClose} footer={<><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button type="button" className="btn" disabled={!company || reason.trim().length < 5 || (needsSeats && !seats)} onClick={() => void grant()}>Grant</button></>}>
      <div style={{ display: "grid", gap: 10 }}>
        <p className="hint" style={{ margin: 0 }}>This gives the company a new paid period without a payment. It is recorded as a manual grant, in the audit log and in the company&apos;s own activity.</p>
        {company ? <div className="row"><b>{company.name}</b><button type="button" className="btn ghost sm" onClick={() => setCompany(null)}>Change</button></div> : (
          <>
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find the company" aria-label="Find a company" />
            {found.data?.results.slice(0, 6).map((c) => <button key={c.id} type="button" className="btn ghost sm" onClick={() => setCompany({ id: c.id, name: c.name })}>{c.name} <span className="hint">{c.owner_email}</span></button>)}
          </>
        )}
        <label style={{ display: "grid", gap: 4 }}>Plan<select value={plan} onChange={(e) => setPlan(e.target.value)}><option value="">The standard company plan</option>{plans.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}</select></label>
        <label style={{ display: "grid", gap: 4 }}>{needsSeats ? "Seats (needed for Enterprise)" : "Seats (optional)"}<input type="number" min={1} value={seats} onChange={(e) => setSeats(e.target.value)} /></label>
        <label style={{ display: "grid", gap: 4 }}>Reason<textarea rows={2} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} /></label>
        {err && <span className="err" role="alert">{err}</span>}
      </div>
    </Dialog>
  );
}

function Tiles({ s }: { s: BillingSummary }) {
  const grid = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10 } as const;
  const r = s.renewals;
  const f = s.free_weeks;
  const waiting = s.enterprise_requests.requested + s.enterprise_requests.quoted;
  return (
    <div style={{ display: "grid", gap: 10 }} aria-label="Billing summary">
      <div style={grid}>
        <Kpi color="var(--dot-orange)" label="Active paid subscriptions" n={s.active_total} hint={s.active_by_plan.map((p) => `${p.plan} ${p.subscriptions}`).join(", ") || "None yet"} />
        <Kpi color="var(--dot-blue)" label="Estimated yearly revenue" value={qarShort(s.arr_minor)} hint="An estimate: price x seats of the live paid plans. Enterprise uses its last payment." />
        <Kpi color="var(--dot-green)" label="Failed payments now" n={s.failed_payments} tone={s.failed_payments ? "bad" : undefined} hint="Renewals Stripe could not charge" />
        <Link href="/staff/enterprise" style={{ textDecoration: "none", color: "inherit" }} aria-label="Enterprise requests waiting">
          <Kpi color="var(--dot-orange)" label="Enterprise requests waiting" n={waiting} hint={`${s.enterprise_requests.requested} to quote, ${s.enterprise_requests.quoted} quoted. Open the list.`} tone={s.enterprise_requests.requested ? "bad" : undefined} />
        </Link>
      </div>
      <div style={grid}>
        <Kpi color="var(--dot-blue)" label="Renewals due in 7 days" n={r.in_7_days.auto + r.in_7_days.manual} hint={`${r.in_7_days.auto} auto-renewing, ${r.in_7_days.manual} manual`} />
        <Kpi color="var(--dot-green)" label="Renewals due in 30 days" n={r.in_30_days.auto + r.in_30_days.manual} hint={`${r.in_30_days.auto} auto-renewing, ${r.in_30_days.manual} manual`} />
        <Kpi color="var(--dot-orange)" label="In the grace days" n={r.in_grace} hint="Period ended, not paid yet" tone={r.in_grace ? "bad" : undefined} />
      </div>
      <div style={grid}>
        <Kpi color="var(--dot-blue)" label="Free weeks running" n={f.running} />
        <Kpi color="var(--dot-green)" label="Free weeks ending within 2 days" n={f.ending_soon} />
        <Kpi color="var(--dot-orange)" label="Free weeks ended unpaid" n={f.ended_unpaid} />
        <Kpi color="var(--dot-blue)" label="Personal plans paid" n={f.converted} hint="Personal spaces now on a paid plan" />
      </div>
    </div>
  );
}

function WhoCell({ id, name, kind }: { id: string; name: string; kind: string }) {
  return kind === "company" ? <Link href={`/staff/companies/${id}`}><b>{name}</b></Link> : <span><b>{name}</b> <span className="hint">(personal)</span></span>;
}

function SortSelect({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Sort by">{options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>;
}

function RenewalsTab() {
  const [windowDays, setWindow] = useState("30");
  const [renew, setRenew] = useState("");
  const [sort, setSort] = useState("soonest");
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ["staff-billing", "renewals", windowDays, renew, sort, page], queryFn: () => sa.billingRenewals({ ...cleanQuery({ window: windowDays, renew, sort }), page: String(page) }), placeholderData: (p) => p });
  return (
    <>
      <div className="row">
        <select value={windowDays} onChange={(e) => { setWindow(e.target.value); setPage(1); }} aria-label="Window"><option value="7">Next 7 days</option><option value="30">Next 30 days</option><option value="90">Next 90 days</option></select>
        <select value={renew} onChange={(e) => { setRenew(e.target.value); setPage(1); }} aria-label="Renewal"><option value="">Auto and manual</option><option value="auto">Auto-renewing</option><option value="manual">Manual or cancelling</option></select>
        <SortSelect value={sort} onChange={(v) => { setSort(v); setPage(1); }} options={[["soonest", "Soonest first"], ["company", "By company"], ["plan", "By plan"]]} />
      </div>
      <Await q={q}>
        {(d) => d.count === 0 ? <NoRows>No plan ends in this time.</NoRows> : (
          <>
            <Table head={["Company", "Owner", "Plan", "Seats", "Ends", "Renewal", "Payment"]}>
              {d.results.map((r) => (
                <tr key={r.workspace_id}>
                  <td style={td}><WhoCell id={r.workspace_id} name={r.company} kind={r.kind} /></td><td style={td}>{r.owner_email || "-"}</td><td style={td}>{r.plan}</td><td style={td}>{r.seats}</td>
                  <td style={td}>{fmtDay(r.ends_at)} <span className="hint">{daysWord(r.days_left)}</span></td>
                  <td style={td}><Pill tone={renewalTone(r.renewal)}>{renewalWord(r.renewal)}</Pill></td>
                  <td style={td}>{r.payment_failed ? <Pill tone="bad">Failed</Pill> : "-"}</td>
                </tr>
              ))}
            </Table>
            <Pager page={d.page} pages={d.pages} count={d.count} onPage={setPage} />
          </>
        )}
      </Await>
    </>
  );
}

function FailedTab() {
  const [sort, setSort] = useState("oldest");
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ["staff-billing", "failed", sort, page], queryFn: () => sa.billingFailed({ sort, page: String(page) }), placeholderData: (p) => p });
  return (
    <>
      <div className="row"><SortSelect value={sort} onChange={(v) => { setSort(v); setPage(1); }} options={[["oldest", "Failing longest first"], ["newest", "Newest first"], ["company", "By company"]]} /></div>
      <Await q={q}>
        {(d) => d.count === 0 ? <NoRows>No failed payments. All renewals are going through.</NoRows> : (
          <>
            <Table head={["Company", "Owner e-mail", "Plan", "Failed since", "Invoice", "Plan ends", "Grace days end"]}>
              {d.results.map((r) => {
                const link = stripeLink("invoice", r.invoice_id);
                return (
                  <tr key={r.workspace_id}>
                    <td style={td}><WhoCell id={r.workspace_id} name={r.company} kind={r.kind} /></td><td style={td}>{r.owner_email || "-"}</td><td style={td}>{r.plan}</td>
                    <td style={td}>{fmtWhen(r.failed_at)}</td>
                    <td style={td}>{r.invoice_id ? (link ? <a href={link} target="_blank" rel="noopener noreferrer">{r.invoice_id}</a> : r.invoice_id) : "-"}</td>
                    <td style={td}>{fmtDay(r.ends_at)}</td><td style={td}>{fmtDay(r.grace_ends_at)}{!r.live && <> <Pill tone="bad">Over</Pill></>}</td>
                  </tr>
                );
              })}
            </Table>
            <Pager page={d.page} pages={d.pages} count={d.count} onPage={setPage} />
          </>
        )}
      </Await>
    </>
  );
}

const FREE_STATE = { running: ["Running", "ok"], ending_soon: ["Ends within 2 days", "warn"], ended: ["Ended", "bad"] } as const;

function FreeWeeksTab() {
  const [state, setState] = useState("");
  const [sort, setSort] = useState("ends");
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ["staff-billing", "free", state, sort, page], queryFn: () => sa.billingFreeWeeks({ ...cleanQuery({ state, sort }), page: String(page) }), placeholderData: (p) => p });
  return (
    <>
      <div className="row">
        <select value={state} onChange={(e) => { setState(e.target.value); setPage(1); }} aria-label="Stage"><option value="">Every free week</option><option value="running">Running</option><option value="ending_soon">Ending within 2 days</option><option value="ended">Ended unpaid</option></select>
        <SortSelect value={sort} onChange={(v) => { setSort(v); setPage(1); }} options={[["ends", "Ending soonest"], ["started", "Newest first"], ["owner", "By e-mail"]]} />
      </div>
      <Await q={q}>
        {(d) => d.count === 0 ? <NoRows>No free weeks match.</NoRows> : (
          <>
            <Table head={["Owner e-mail", "Started", "Ends", "Stage", "Card published"]}>
              {d.results.map((r) => (
                <tr key={r.workspace_id}>
                  <td style={td}>{r.owner_email || "-"}</td><td style={td}>{fmtWhen(r.started_at)}</td><td style={td}>{fmtWhen(r.ends_at)}</td>
                  <td style={td}><Pill tone={FREE_STATE[r.state][1]}>{FREE_STATE[r.state][0]}</Pill></td>
                  <td style={td}>{r.published ? "Yes" : "No"}</td>
                </tr>
              ))}
            </Table>
            <Pager page={d.page} pages={d.pages} count={d.count} onPage={setPage} />
          </>
        )}
      </Await>
    </>
  );
}

function PaymentsTab() {
  const [q, setQ] = useState("");
  const [source, setSource] = useState("");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const toast = useToast();
  const fail = useFail();
  const term = useDebounced(q.trim());
  const query = cleanQuery({ q: term, source, sort });
  const list = useQuery({ queryKey: ["staff-billing", "payments", term, source, sort, page], queryFn: () => sa.billingPayments({ ...query, page: String(page) }), placeholderData: (p) => p });
  const canExport = useCan("export");
  return (
    <>
      <div className="row">
        <input type="search" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Invoice, company or Stripe invoice" aria-label="Search payments" style={{ minWidth: 260 }} />
        <select value={source} onChange={(e) => { setSource(e.target.value); setPage(1); }} aria-label="Source"><option value="">Every source</option><option value="stripe">Stripe</option><option value="dev">Test payment</option><option value="manual">Granted by hand</option></select>
        <SortSelect value={sort} onChange={(v) => { setSort(v); setPage(1); }} options={[["newest", "Newest first"], ["oldest", "Oldest first"], ["amount", "Biggest first"], ["company", "By company"]]} />
        {canExport && <button type="button" className="btn ghost sm" onClick={() => void sa.downloadPayments(query).then(() => toast("Payments exported. Logged.")).catch((e) => toast(fail(e)))}>Export CSV</button>}
      </div>
      <Await q={list}>
        {(d) => d.count === 0 ? <NoRows>No payments match.</NoRows> : (
          <>
            <Table head={["Invoice", "Company", "Plan", "Seats", "Amount", "Source", "Paid", "Stripe invoice"]}>
              {d.results.map((p) => {
                const link = stripeLink("invoice", p.stripe_invoice_id);
                return (
                  <tr key={p.id}>
                    <td style={td}><b>{p.number}</b></td><td style={td}><WhoCell id={p.company_id} name={p.company} kind={p.kind} /></td><td style={td}>{p.plan}</td><td style={td}>{p.seats}</td>
                    <td style={{ ...td, whiteSpace: "nowrap" }}>{qar(p.amount_minor)}</td><td style={td}>{p.source}</td><td style={td}>{fmtDay(p.paid_at)}</td>
                    <td style={td}>{p.stripe_invoice_id ? (link ? <a href={link} target="_blank" rel="noopener noreferrer">{p.stripe_invoice_id}</a> : p.stripe_invoice_id) : "-"}</td>
                  </tr>
                );
              })}
            </Table>
            <Pager page={d.page} pages={d.pages} count={d.count} onPage={setPage} />
          </>
        )}
      </Await>
    </>
  );
}

/** One price row of the plan editor: a switch (offered or not) and the amount in QAR. */
function PriceField({ label, on, value, onOn, onValue, bad, hint }: { label: string; on: boolean; value: string; onOn: (v: boolean) => void; onValue: (v: string) => void; bad?: boolean; hint?: string }) {
  return (
    <label>
      {label}
      <span className="row" style={{ gap: 8 }}>
        <input type="checkbox" checked={on} onChange={(e) => onOn(e.target.checked)} aria-label={`${label}: offered`} />
        <input className="ltr" inputMode="decimal" value={value} disabled={!on} aria-invalid={bad} placeholder={on ? "0.00" : "Not offered"} onChange={(e) => onValue(e.target.value)} />
      </span>
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}

function PlanDialog({ plan, catalogue, onClose }: { plan: BillingPlan; catalogue: BillingData["feature_catalogue"]; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const fail = useFail();
  const extrasList = useQuery({ queryKey: ["staff-catalogue", "list"], queryFn: sa.extras });
  const [f, setF] = useState<PlanForm>(() => planFormOf(plan));
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const retired = isRetired(plan);
  const opts = { byQuote: plan.by_quote, retired };
  const problems = planProblems(f, opts);
  const set = <K extends keyof PlanForm>(k: K, v: PlanForm[K]) => setF((x) => ({ ...x, [k]: v }));
  const hint = savingHint(f);
  const pickable = (extrasList.data?.extras ?? []).filter((e) => e.kind !== "base");

  async function save() {
    if (problems.length) return setErr(PLAN_PROBLEM[problems[0]]);
    setBusy(true);
    setErr("");
    try {
      const saved = await sa.updatePlan(plan.code, planBodyOf(f, opts));
      const n = Object.keys(saved.price_changes ?? {}).length;
      toast(n > 0 || saved.price_change ? `Saved. New prices apply to new purchases now; ${saved.running_subscriptions ?? saved.price_change?.running_subscriptions ?? 0} running subscription(s) keep their period.` : "Saved.");
      await qc.invalidateQueries({ queryKey: ["staff-billing"] });
      onClose();
    } catch (e) {
      setErr(fail(e));
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={`Edit ${plan.name}`}
      onClose={onClose}
      wide
      footer={<><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button type="button" className="btn" disabled={busy} onClick={() => void save()}>{busy ? "Saving..." : "Save"}</button></>}
    >
      <div style={{ display: "grid", gap: 10 }}>
        <div className="notice warn" role="note"><div className="grow"><b>Code <code>{plan.code}</code> and kind ({plan.kind}) cannot change.</b> A new price applies to new purchases at once. Subscriptions already running keep their paid period.</div></div>
        {retired && <div className="notice" role="note" data-retired><div className="grow"><b>Retired plan.</b> It is never shown or sold. Only the on or off switch can be changed; people who have it keep it until it ends.</div></div>}
        {!retired && (
          <>
            <div className="two">
              <label>Name (English)<input value={f.name} maxLength={80} onChange={(e) => set("name", e.target.value)} /></label>
              <label>Name (Arabic)<input dir="rtl" lang="ar" value={f.nameAr} maxLength={80} onChange={(e) => set("nameAr", e.target.value)} /><span className="hint">Shown when the page is in Arabic. Empty shows the English name.</span></label>
            </div>
            {plan.by_quote ? (
              <div className="notice" role="note"><div className="grow"><b>Sold by quote.</b> No list price: a staff member sets the seats and the price for each customer in Enterprise requests.</div></div>
            ) : (
              <>
                <div className="two">
                  <PriceField label={`Monthly price (QAR${f.perSeat ? ", per seat" : ""})`} on={f.monthOn} value={f.month} onOn={(v) => set("monthOn", v)} onValue={(v) => set("month", v)} bad={problems.includes("month")} />
                  <PriceField label={`Yearly price (QAR${f.perSeat ? ", per seat" : ""})`} on={f.yearOn} value={f.year} onOn={(v) => set("yearOn", v)} onValue={(v) => set("year", v)} bad={problems.includes("year")} hint={hint} />
                </div>
                {!f.perSeat && (
                  <div className="two">
                    <PriceField label="Extra card, monthly (QAR)" on={f.extraMonthOn} value={f.extraMonth} onOn={(v) => set("extraMonthOn", v)} onValue={(v) => set("extraMonth", v)} bad={problems.includes("extraMonth")} hint="Switch off: extra cards are not offered at this interval." />
                    <PriceField label="Extra card, yearly (QAR)" on={f.extraYearOn} value={f.extraYear} onOn={(v) => set("extraYearOn", v)} onValue={(v) => set("extraYear", v)} bad={problems.includes("extraYear")} />
                  </div>
                )}
              </>
            )}
            <label style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><input type="checkbox" checked={f.perSeat} onChange={(e) => set("perSeat", e.target.checked)} />Priced per seat (one card per seat)</label>
            <div className="two">
              <label>Cards included<input className="ltr" inputMode="numeric" value={f.maxCards} onChange={(e) => set("maxCards", e.target.value)} /><span className="hint">Per seat for per-seat plans.</span></label>
              <label>Sort order<input className="ltr" inputMode="numeric" value={f.order} onChange={(e) => set("order", e.target.value)} /></label>
            </div>
            <div className="two">
              <label>Minimum seats<input className="ltr" inputMode="numeric" value={f.minSeats} onChange={(e) => set("minSeats", e.target.value)} /></label>
              <label>Maximum seats<input className="ltr" inputMode="numeric" value={f.maxSeats} placeholder="No cap" aria-invalid={problems.includes("seats")} onChange={(e) => set("maxSeats", e.target.value)} /><span className="hint">Empty means no cap.</span></label>
            </div>
            <label>Feature lines, English (one per line, shown on the price list)<textarea rows={6} value={f.features} onChange={(e) => set("features", e.target.value)} /></label>
            <label>Feature lines, Arabic<textarea dir="rtl" lang="ar" rows={6} value={f.featuresAr} onChange={(e) => set("featuresAr", e.target.value)} /><span className="hint">One per line, same meaning as the English lines. Empty shows the English lines.</span></label>
            <fieldset style={{ display: "grid", gap: 6, border: 0, padding: 0, margin: 0 }}>
              <legend><b>Extras included in this plan</b></legend>
              <label style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><input type="radio" name="extras" checked={f.extras === "all"} onChange={() => set("extras", "all")} />All extras</label>
              <label style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><input type="radio" name="extras" checked={f.extras === "none"} onChange={() => set("extras", "none")} />None</label>
              <label style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><input type="radio" name="extras" checked={f.extras === "pick"} onChange={() => set("extras", "pick")} />Pick from the list</label>
              {f.extras === "pick" && (
                <div style={{ display: "grid", gap: 4, paddingInlineStart: 24 }} aria-invalid={problems.includes("pick")}>
                  {pickable.map((e) => (
                    <label key={e.code} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <input type="checkbox" checked={f.extrasPick.includes(e.code)} onChange={(ev) => set("extrasPick", ev.target.checked ? [...f.extrasPick, e.code] : f.extrasPick.filter((c) => c !== e.code))} />
                      <span><b>{e.name_en}</b> <code>{e.code}</code></span>
                    </label>
                  ))}
                  {pickable.length === 0 && <span className="hint">No extras in the catalogue yet.</span>}
                </div>
              )}
              {f.extras !== "all" && <label style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><input type="checkbox" checked={f.allowExtras} onChange={(e) => set("allowExtras", e.target.checked)} />Customers may buy extras on this plan</label>}
            </fieldset>
            <fieldset style={{ display: "grid", gap: 6, border: 0, padding: 0, margin: 0 }}>
              <legend><b>Product features this plan includes</b></legend>
              <span className="hint">Switched off here means the server refuses it for every workspace on this plan (the screen shows a lock). Reading and removing stay possible.</span>
              {catalogue.map((c) => (
                <label key={c.key} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <input type="checkbox" checked={f.keys.includes(c.key)} onChange={(e) => set("keys", e.target.checked ? [...f.keys, c.key] : f.keys.filter((k) => k !== c.key))} />
                  <span><code>{c.key}</code> {c.description}</span>
                </label>
              ))}
            </fieldset>
          </>
        )}
        <label style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><input type="checkbox" checked={f.active} onChange={(e) => set("active", e.target.checked)} />On sale (switch off to hide it from new customers; current subscribers keep it)</label>
        {err && <span className="err" role="alert">{err}</span>}
      </div>
    </Dialog>
  );
}

function PlansTab({ plans, summary, catalogue }: { plans: BillingPlan[]; summary: BillingSummary; catalogue: BillingData["feature_catalogue"] }) {
  const arr = new Map(summary.active_by_plan.map((p) => [p.plan_code, p]));
  const [edit, setEdit] = useState<BillingPlan | null>(null);
  return (
    <>
      <Table head={["Code", "Plan", "Kind", "Prices", "Extra card", "Seats", "Cards", "Extras", "For sale", "Active", "Subscriptions", "Live paid", "Features", ""]}>
        {[...plans].sort((a, b) => Number(isRetired(a)) - Number(isRetired(b))).map((p) => (
          <tr key={p.code} data-plan-row={p.code}>
            <td style={td}><code>{p.code}</code></td>
            <td style={td}><b>{p.name}</b> {isRetired(p) && <Pill>Retired</Pill>}</td>
            <td style={td}>{p.kind}</td>
            <td style={td}>{pricesWord(p, qar)}</td>
            <td style={td}>{p.extra_card_month_minor == null && p.extra_card_year_minor == null ? "-" : [p.extra_card_month_minor != null ? `${qar(p.extra_card_month_minor)} / month` : "", p.extra_card_year_minor != null ? `${qar(p.extra_card_year_minor)} / year` : ""].filter(Boolean).join(", ")}</td>
            <td style={td}>{seatsWord(p)}</td><td style={td}>{p.max_cards}{p.per_seat ? " per seat" : ""}</td>
            <td style={td}>{extrasWord(p)}</td>
            <td style={td}>{p.purchasable && p.active ? <Pill tone="ok">Yes</Pill> : <Pill>No</Pill>}</td>
            <td style={td}>{p.active ? <Pill tone="ok">Yes</Pill> : <Pill>No</Pill>}</td><td style={td}>{p.companies}</td><td style={td}>{arr.get(p.code)?.subscriptions ?? 0}</td>
            <td style={td}>{p.feature_keys.length === catalogue.length ? "All" : p.feature_keys.length === 0 ? "None" : `${p.feature_keys.length} of ${catalogue.length}: ${p.feature_keys.join(", ")}`}</td>
            <td style={td}><RoleButton perm="plans" className="btn ghost sm" onClick={() => setEdit(p)}>Edit</RoleButton></td>
          </tr>
        ))}
      </Table>
      {edit && <PlanDialog plan={edit} catalogue={catalogue} onClose={() => setEdit(null)} />}
    </>
  );
}

const TABS = [
  { key: "renewals", label: "Upcoming renewals" }, { key: "failed", label: "Failed payments" }, { key: "free", label: "Free weeks" },
  { key: "payments", label: "Payments" }, { key: "plans", label: "Plans" }, { key: "catalogue", label: "Catalogue" }, { key: "grants", label: "Granted by hand" },
] as const;
type Tab = (typeof TABS)[number]["key"];

export default function Billing() {
  const [grant, setGrant] = useState(false);
  const [tab, setTab] = useState<Tab>("renewals");
  const q = useQuery({ queryKey: ["staff-billing"], queryFn: sa.billing });
  return (
    <Page title="Billing" sub="Plans, renewals and payments. Amounts are in QAR." actions={<RoleButton perm="plans" onClick={() => setGrant(true)}>Grant a plan period</RoleButton>}>
      <Await q={q}>
        {(d) => (
          <>
            <Tiles s={d.summary} />
            <Tabs tabs={TABS.map((t) => ({ key: t.key, label: t.label, count: t.key === "failed" ? d.summary.failed_payments : undefined }))} value={tab} onChange={setTab} />
            {tab === "renewals" && <RenewalsTab />}
            {tab === "failed" && <FailedTab />}
            {tab === "free" && <FreeWeeksTab />}
            {tab === "payments" && <PaymentsTab />}
            {tab === "plans" && <PlansTab plans={d.plans} summary={d.summary} catalogue={d.feature_catalogue} />}
            {tab === "catalogue" && <Catalogue />}
            {tab === "grants" && (d.grants.length === 0 ? <NoRows>None yet.</NoRows> : (
              <Table head={["Company", "Plan", "Seats", "Until", "Granted"]}>
                {d.grants.map((g, i) => <tr key={i}><td style={td}><WhoCell id={g.company_id} name={g.company} kind={g.kind} /></td><td style={td}>{g.plan}</td><td style={td}>{g.seats}</td><td style={td}>{fmtDay(g.until)}</td><td style={td}>{fmtWhen(g.at)}</td></tr>)}
              </Table>
            ))}
            {grant && <GrantDialog plans={d.plans.filter((p) => p.kind === "company" && p.active)} onClose={() => setGrant(false)} />}
          </>
        )}
      </Await>
    </Page>
  );
}
