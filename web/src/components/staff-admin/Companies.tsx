"use client";

// Companies: a table with search, filters, paging and bulk select (export, announce, suspend); the company page with its tabs lives in CompanyDetail.tsx.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/app/ui";
import { BrandDots } from "@/components/app/BrandDots";
import { WorldMap } from "@/components/app/WorldMap";
import { tk, type MessageKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/client";
import { sa } from "@/lib/staff-admin/api";
import { countryCounts, initials, seatPercent, seatTone, tileColour } from "@/lib/staff-admin/console";
import { countryName } from "@/lib/countries";
import { NO_BILLING_FILTERS, announceHref, billingFilterQuery, exportQuery, seatsNearlyFull, storeAnnounceSelection, togglePage, type BillingFilters } from "@/lib/staff-admin/companies";
import { DOMAIN_WORDS, domainTone, renewalTone, renewalWord } from "@/lib/staff-admin/billing";
import { fmtDay } from "@/lib/staff-admin/format";
import { ACCOUNT_TYPE_KEYS } from "@/lib/staff-admin/people";
import { Await, NoRows, Page, Pager, Pill, ReasonDialog, RoleButton, td, toneOf, useCan, useDebounced, useFail } from "./ui";

/** The English status words (kept for the screens not yet translated); the table below uses STATUS_KEYS. */
export const STATUS_WORDS: Record<string, string> = {
  active: "Active", expired: "Plan ended", no_plan: "No plan", deletion_pending: "Deletion pending", suspended: "Suspended", trialing: "Trial",
};
export const STATUS_KEYS: Record<string, MessageKey> = {
  active: tk("staff.co.stActive"), expired: tk("staff.co.stExpired"), no_plan: tk("staff.co.stNoPlan"), deletion_pending: tk("staff.co.stDeletion"), suspended: tk("staff.co.stSuspended"), trialing: tk("staff.co.stTrial"),
};

const HEAD: MessageKey[] = [tk("staff.co.hCompany"), tk("staff.co.hCountry"), tk("staff.co.hPlan"), tk("staff.co.hSeats"), tk("staff.co.hCards"), tk("staff.co.hStatus"), tk("staff.co.hRenewal"), tk("staff.co.hFlags"), tk("staff.co.hDomain"), tk("staff.co.hOwner"), tk("staff.co.hJoined")];

/** The companies table: a first column with the select-all box for the rows on this page. */
function CompaniesTable({ canPick, allPicked, onToggleAll, children }: { canPick: boolean; allPicked: boolean; onToggleAll: () => void; children: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="panel" style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th scope="col" style={{ padding: 10, inlineSize: 36 }}>
              {canPick ? <input type="checkbox" checked={allPicked} onChange={onToggleAll} aria-label={t("staff.co.selectAll")} /> : <span className="sr-only">{t("staff.co.select")}</span>}
            </th>
            {HEAD.map((h) => <th key={h} scope="col" style={{ textAlign: "start", padding: 10, fontSize: 12, color: "var(--mute)", whiteSpace: "nowrap" }}>{t(h)}</th>)}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export default function Companies() {
  const { t, number, locale } = useI18n();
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
      toast(t("staff.co.exported", { n: picked.length }));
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
  const PLAN_FILTERS: readonly [keyof BillingFilters, MessageKey][] = [["autoRenewOff", tk("staff.co.fAutoRenewOff")], ["paymentFailed", tk("staff.co.fPaymentFailed")], ["grandfathered", tk("staff.co.fGrandfathered")], ["enterprise", tk("staff.co.fEnterprise")]];
  return (
    <Page title={t("staff.co.title")} sub={t("staff.co.sub")}>
      <div className="row">
        <input type="search" value={q} onChange={(e) => { setQ(e.target.value); reset(); }} placeholder={t("staff.co.searchPlaceholder")} aria-label={t("staff.co.search")} style={{ minWidth: 260 }} />
        <select value={plan} onChange={(e) => { setPlan(e.target.value); reset(); }} aria-label={t("staff.co.hPlan")}>
          <option value="">{t("staff.co.everyPlan")}</option>
          {list.data?.plans.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
          <option value="none">{t("staff.co.stNoPlan")}</option>
        </select>
        <select value={status} onChange={(e) => { setStatus(e.target.value); reset(); }} aria-label={t("staff.co.hStatus")}>
          <option value="">{t("staff.co.everyStatus")}</option>
          {["active", "suspended", "no_plan", "deletion_pending"].map((s) => <option key={s} value={s}>{t(STATUS_KEYS[s])}</option>)}
        </select>
        <select value={sort} onChange={(e) => { setSort(e.target.value); reset(); }} aria-label={t("staff.co.sortBy")}>
          <option value="name">{t("staff.co.sortName")}</option>
          <option value="newest">{t("staff.co.sortNewest")}</option>
          <option value="cards">{t("staff.co.sortCards")}</option>
        </select>
      </div>
      <div className="sc-tabs" role="group" aria-label={t("staff.co.planFilters")}>
        {PLAN_FILTERS.map(([key, label]) => (
          <button key={key} type="button" aria-pressed={billing[key]} onClick={() => { setBilling((b) => ({ ...b, [key]: !b[key] })); reset(); }}>{t(label)}</button>
        ))}
      </div>
      {picked.length > 0 && canPick && (
        <div className="sc-bulk" role="region" aria-label={t("staff.co.selected")}>
          <div className="grow row"><b>{t("staff.co.nSelected", { n: number(picked.length) })}</b>
            <RoleButton perm="export" className="btn sm ghost" disabled={exporting} onClick={() => void exportCsv()}>{t("staff.co.exportCsv")}</RoleButton>
            <RoleButton perm="announce" className="btn sm ghost" onClick={announce}>{t("staff.co.announceSelected")}</RoleButton>
            <RoleButton perm="suspendCo" className="btn sm danger" onClick={() => setBulk("suspend")}>{t("staff.co.suspend")}</RoleButton>
            <RoleButton perm="suspendCo" className="btn sm ghost" onClick={() => setBulk("restore")}>{t("staff.co.restore")}</RoleButton>
            <button type="button" className="btn sm ghost" onClick={() => setPicked([])}>{t("staff.co.clear")}</button>
          </div>
        </div>
      )}
      <Await q={list}>
        {(d) => (
          <>
            {countryCounts(d.results).length > 0 && (
              <section className="panel" style={{ padding: 16, display: "grid", gap: 8 }} aria-label={t("staff.co.whereAria")}>
                <h2 style={{ fontSize: 16 }}><BrandDots />{t("staff.co.where")}</h2>
                <WorldMap className="sc-mapcap" label={t("staff.co.mapLabel")} unit={` ${t("staff.co.unitCompanies")}`} pins={countryCounts(d.results).map((c) => ({ city: countryName(c.country, locale), country: c.country, value: c.count }))} />
              </section>
            )}
            {d.results.length === 0 ? <NoRows>{t("staff.co.noMatch")}</NoRows> : (
              <CompaniesTable
                canPick={canPick} allPicked={d.results.length > 0 && d.results.every((c) => picked.includes(c.id))}
                onToggleAll={() => setPicked((p) => togglePage(p, d.results.map((c) => c.id)))}
              >
                {d.results.map((c) => (
                  <tr key={c.id}>
                    <td style={td}>{canPick && <input type="checkbox" checked={picked.includes(c.id)} onChange={() => toggle(c.id)} aria-label={t("staff.co.selectOne", { name: c.name })} />}</td>
                    <td style={td}>
                      <Link href={`/staff/companies/${c.id}`} className="sc-co">
                        <span className="sc-tilebadge" style={{ ["--c" as string]: tileColour(c.name) }} aria-hidden="true">{initials(c.name)}</span>
                        <span><b>{c.name}</b><small>{c.owner_email}</small></span>
                      </Link>
                    </td>
                    <td style={td}>{c.country ? countryName(c.country, locale) : "-"}</td>
                    <td style={td}>{c.plan ? <Pill tone="accent">{c.plan}</Pill> : "-"}</td>
                    <td style={td} title={seatsNearlyFull(c.seats_used, c.seats_total) ? t("staff.co.seatsNearlyFull") : undefined}>
                      <div className={`sc-meter ${seatTone(c.seats_used, c.seats_total)}`}>
                        <div className="tr"><div className="fl" style={{ width: `${seatPercent(c.seats_used, c.seats_total)}%` }} /></div>
                        <small>{number(c.seats_used)} / {number(c.seats_total)}</small>
                      </div>
                    </td>
                    <td style={td}>{number(c.cards ?? 0)}</td>
                    <td style={td}><Pill tone={toneOf(c.status)}>{STATUS_KEYS[c.status] ? t(STATUS_KEYS[c.status]) : c.status}</Pill></td>
                    <td style={td}>{c.auto_renew && c.auto_renew !== "none" ? <Pill tone={renewalTone(c.auto_renew)}>{renewalWord(c.auto_renew)}</Pill> : "-"}</td>
                    <td style={td}>
                      <span className="row" style={{ gap: 4 }}>
                        {c.payment_failed && <Pill tone="bad">{t("staff.co.fPaymentFailed")}</Pill>}
                        {c.grandfathered ? <Pill tone="accent">{t("staff.co.grandfatheredUntil", { date: fmtDay(c.grandfathered_until) })}</Pill> : c.enterprise && <Pill tone="accent">{t("staff.type.enterprise")}</Pill>}
                        {!c.payment_failed && !c.enterprise && "-"}
                      </span>
                    </td>
                    <td style={td}>{c.domain_status ? <Pill tone={domainTone(c.domain_status)}>{DOMAIN_WORDS[c.domain_status] ?? c.domain_status}</Pill> : "-"}</td>
                    <td style={td}>{c.owner_email}{c.owner_account_type && <small style={{ display: "block" }}>{t(ACCOUNT_TYPE_KEYS[c.owner_account_type])}</small>}</td>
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
          title={bulk === "suspend" ? t("staff.co.suspendN", { n: number(picked.length) }) : t("staff.co.restoreN", { n: number(picked.length) })}
          text={bulk === "suspend" ? t("staff.co.suspendText") : t("staff.co.restoreText")}
          confirm={bulk === "suspend" ? t("staff.co.suspend") : t("staff.co.restore")} danger={bulk === "suspend"} minLength={bulk === "suspend" ? 5 : 0}
          onClose={() => setBulk(null)}
          onConfirm={async (reason) => {
            const r = await sa.bulkCompanies(picked, bulk, reason || "Restored");
            const ok = r.results.filter((x) => x.ok).length;
            toast(t("staff.co.nOfDone", { ok: number(ok), total: number(r.results.length) }));
            setPicked([]);
            await qc.invalidateQueries({ queryKey: ["staff-companies"] });
          }}
        />
      )}
    </Page>
  );
}
