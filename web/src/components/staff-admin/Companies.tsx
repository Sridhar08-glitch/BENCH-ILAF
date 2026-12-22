"use client";

// Companies: a table with search, filters, paging and bulk select (export, announce, suspend); the company page with its tabs lives in CompanyDetail.tsx.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/app/ui";
import { BrandDots } from "@/components/app/BrandDots";
import { WorldMap } from "@/components/app/WorldMap";
import { sa } from "@/lib/staff-admin/api";
import { countryCounts, initials, seatPercent, seatTone, tileColour } from "@/lib/staff-admin/console";
import { countryName } from "@/lib/countries";
import { NO_BILLING_FILTERS, announceHref, billingFilterQuery, exportQuery, seatsNearlyFull, storeAnnounceSelection, togglePage, type BillingFilters } from "@/lib/staff-admin/companies";
import { DOMAIN_WORDS, domainTone, renewalTone, renewalWord } from "@/lib/staff-admin/billing";
import { fmtDay } from "@/lib/staff-admin/format";
import { ACCOUNT_TYPE_WORDS } from "@/lib/staff-admin/people";
import { Await, NoRows, Page, Pager, Pill, ReasonDialog, RoleButton, td, toneOf, useCan, useDebounced, useFail } from "./ui";

export const STATUS_WORDS: Record<string, string> = {
  active: "Active", expired: "Plan ended", no_plan: "No plan", deletion_pending: "Deletion pending", suspended: "Suspended", trialing: "Trial",
};

const HEAD = ["Company", "Country", "Plan", "Seats", "Cards", "Status", "Renewal", "Flags", "Custom domain", "Owner", "Joined"];

/** The companies table: a first column with the select-all box for the rows on this page. */
function CompaniesTable({ canPick, allPicked, onToggleAll, children }: { canPick: boolean; allPicked: boolean; onToggleAll: () => void; children: React.ReactNode }) {
  return (
    <div className="panel" style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th scope="col" style={{ padding: 10, inlineSize: 36 }}>
              {canPick ? <input type="checkbox" checked={allPicked} onChange={onToggleAll} aria-label="Select all companies on this page" /> : <span className="sr-only">Select</span>}
            </th>
            {HEAD.map((h) => <th key={h} scope="col" style={{ textAlign: "start", padding: 10, fontSize: 12, color: "var(--mute)", whiteSpace: "nowrap" }}>{h}</th>)}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export default function Companies() {
  const [q, setQ] = useState("");
  const [plan, setPlan] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("name");
  const [billing, setBilling] = useState<BillingFilters>(NO_BILLING_FILTERS);
  const [page, setPage] = useState(1);
  const [picked, setPicked] = useState<string[]>([]);
  const [bulk, setBulk] = useState<"suspend" | "restore" | null>(null);
  const toast = useToast();
  const fail = useFail();
  const router = useRouter();
  const canExport = useCan("export");
  const canSuspend = useCan("suspendCo");
  const canPick = canExport || canSuspend;
  const [exporting, setExporting] = useState(false);
  const qc = useQueryClient();
  const term = useDebounced(q);
  const extra = billingFilterQuery(billing);
  const list = useQuery({ queryKey: ["staff-companies", term, plan, status, sort, page, extra], queryFn: () => sa.companies({ q: term, plan, status, sort, page: String(page), ...extra }), placeholderData: (p) => p });
  const reset = () => { setPage(1); setPicked([]); };
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const exportCsv = async () => {
    setExporting(true);
    try {
      await sa.downloadCompanies(exportQuery(picked, { q: term, plan, status, sort, ...extra }));
      toast(`${picked.length} ${picked.length === 1 ? "company" : "companies"} exported. Logged.`);
    } catch (e) {
      toast(fail(e));
    } finally {
      setExporting(false);
    }
  };
  const announce = () => {
    storeAnnounceSelection(picked);
    router.push(announceHref(picked));
  };
  return (
    <Page title="Companies" sub="Every company that uses the product.">
      <div className="row">
        <input type="search" value={q} onChange={(e) => { setQ(e.target.value); reset(); }} placeholder="Company, owner, e-mail or country" aria-label="Search companies" style={{ minWidth: 260 }} />
        <select value={plan} onChange={(e) => { setPlan(e.target.value); reset(); }} aria-label="Plan">
          <option value="">Every plan</option>
          {list.data?.plans.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
          <option value="none">No plan</option>
        </select>
        <select value={status} onChange={(e) => { setStatus(e.target.value); reset(); }} aria-label="Status">
          <option value="">Every status</option>
          {["active", "suspended", "no_plan", "deletion_pending"].map((s) => <option key={s} value={s}>{STATUS_WORDS[s]}</option>)}
        </select>
        <select value={sort} onChange={(e) => { setSort(e.target.value); reset(); }} aria-label="Sort by">
          <option value="name">Sort by name</option>
          <option value="newest">Newest first</option>
          <option value="cards">Most cards</option>
        </select>
      </div>
      <div className="sc-tabs" role="group" aria-label="Plan filters">
        {([["autoRenewOff", "Auto-renew off"], ["paymentFailed", "Payment failed"], ["grandfathered", "Grandfathered"], ["enterprise", "Enterprise features"]] as const).map(([key, label]) => (
          <button key={key} type="button" aria-pressed={billing[key]} onClick={() => { setBilling((b) => ({ ...b, [key]: !b[key] })); reset(); }}>{label}</button>
        ))}
      </div>
      {picked.length > 0 && canPick && (
        <div className="sc-bulk" role="region" aria-label="Selected companies">
          <div className="grow row"><b>{picked.length} selected</b>
            <RoleButton perm="export" className="btn sm ghost" disabled={exporting} onClick={() => void exportCsv()}>Export CSV</RoleButton>
            <RoleButton perm="announce" className="btn sm ghost" onClick={announce}>Announce to selected</RoleButton>
            <RoleButton perm="suspendCo" className="btn sm danger" onClick={() => setBulk("suspend")}>Suspend</RoleButton>
            <RoleButton perm="suspendCo" className="btn sm ghost" onClick={() => setBulk("restore")}>Restore</RoleButton>
            <button type="button" className="btn sm ghost" onClick={() => setPicked([])}>Clear</button>
          </div>
        </div>
      )}
      <Await q={list}>
        {(d) => (
          <>
            {countryCounts(d.results).length > 0 && (
              <section className="panel" style={{ padding: 16, display: "grid", gap: 8 }} aria-label="Where the listed companies are">
                <h2 style={{ fontSize: 16 }}><BrandDots />Where the companies on this page are</h2>
                <WorldMap className="sc-mapcap" label="World map of the companies listed on this page, by country" unit=" companies" pins={countryCounts(d.results).map((c) => ({ city: countryName(c.country, "en"), country: c.country, value: c.count }))} />
              </section>
            )}
            {d.results.length === 0 ? <NoRows>No company matches.</NoRows> : (
              <CompaniesTable
                canPick={canPick} allPicked={d.results.length > 0 && d.results.every((c) => picked.includes(c.id))}
                onToggleAll={() => setPicked((p) => togglePage(p, d.results.map((c) => c.id)))}
              >
                {d.results.map((c) => (
                  <tr key={c.id}>
                    <td style={td}>{canPick && <input type="checkbox" checked={picked.includes(c.id)} onChange={() => toggle(c.id)} aria-label={`Select ${c.name}`} />}</td>
                    <td style={td}>
                      <Link href={`/staff/companies/${c.id}`} className="sc-co">
                        <span className="sc-tilebadge" style={{ ["--c" as string]: tileColour(c.name) }} aria-hidden="true">{initials(c.name)}</span>
                        <span><b>{c.name}</b><small>{c.owner_email}</small></span>
                      </Link>
                    </td>
                    <td style={td}>{c.country ? countryName(c.country, "en") : "-"}</td>
                    <td style={td}>{c.plan ? <Pill tone="accent">{c.plan}</Pill> : "-"}</td>
                    <td style={td} title={seatsNearlyFull(c.seats_used, c.seats_total) ? "90% or more of the seats are taken" : undefined}>
                      <div className={`sc-meter ${seatTone(c.seats_used, c.seats_total)}`}>
                        <div className="tr"><div className="fl" style={{ width: `${seatPercent(c.seats_used, c.seats_total)}%` }} /></div>
                        <small>{c.seats_used} / {c.seats_total}</small>
                      </div>
                    </td>
                    <td style={td}>{c.cards ?? 0}</td>
                    <td style={td}><Pill tone={toneOf(c.status)}>{STATUS_WORDS[c.status] ?? c.status}</Pill></td>
                    <td style={td}>{c.auto_renew && c.auto_renew !== "none" ? <Pill tone={renewalTone(c.auto_renew)}>{renewalWord(c.auto_renew)}</Pill> : "-"}</td>
                    <td style={td}>
                      <span className="row" style={{ gap: 4 }}>
                        {c.payment_failed && <Pill tone="bad">Payment failed</Pill>}
                        {c.grandfathered ? <Pill tone="accent">Grandfathered until {fmtDay(c.grandfathered_until)}</Pill> : c.enterprise && <Pill tone="accent">Enterprise</Pill>}
                        {!c.payment_failed && !c.enterprise && "-"}
                      </span>
                    </td>
                    <td style={td}>{c.domain_status ? <Pill tone={domainTone(c.domain_status)}>{DOMAIN_WORDS[c.domain_status] ?? c.domain_status}</Pill> : "-"}</td>
                    <td style={td}>{c.owner_email}{c.owner_account_type && <small style={{ display: "block" }}>{ACCOUNT_TYPE_WORDS[c.owner_account_type]}</small>}</td>
                    <td style={td}>{fmtDay(c.created_at)}</td>
                  </tr>
                ))}
              </CompaniesTable>
            )}
            <Pager page={d.page} pages={d.pages} count={d.count} onPage={setPage} />
          </>
        )}
      </Await>
      {bulk && (
        <ReasonDialog
          title={bulk === "suspend" ? `Suspend ${picked.length} companies` : `Restore ${picked.length} companies`}
          text={bulk === "suspend" ? "Their cards show as unavailable and their people cannot sign in to the company. Each owner gets an e-mail." : "They become active again and each owner gets an e-mail."}
          confirm={bulk === "suspend" ? "Suspend" : "Restore"} danger={bulk === "suspend"} minLength={bulk === "suspend" ? 5 : 0}
          onClose={() => setBulk(null)}
          onConfirm={async (reason) => {
            const r = await sa.bulkCompanies(picked, bulk, reason || "Restored");
            const ok = r.results.filter((x) => x.ok).length;
            toast(`${ok} of ${r.results.length} done`);
            setPicked([]);
            await qc.invalidateQueries({ queryKey: ["staff-companies"] });
          }}
        />
      )}
    </Page>
  );
}
