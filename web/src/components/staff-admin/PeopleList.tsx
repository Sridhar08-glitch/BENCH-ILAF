"use client";

// Everyone on the product, newest first, without typing: filters, sorting, paging, a table on wide screens and cards on phones.
// The search text comes from the page's search box and narrows the same list.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ErrorBox, SkeletonBlocks } from "@/components/app/ui";
import { tk, type MessageKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/client";
import { sa, type PersonRow } from "@/lib/staff-admin/api";
import { countryName } from "@/lib/countries";
import { fmtDay } from "@/lib/staff-admin/format";
import { ACCOUNT_TYPES, ACCOUNT_TYPE_KEYS, NO_FILTERS, PEOPLE_PAGE_SIZE, anyFilter, moreCompanies, pageCount, peopleQuery, type PeopleFilters } from "@/lib/staff-admin/people";
import styles from "./PeopleList.module.css";
import { NoRows, Pill, toneOf } from "./ui";

const PLAN_STATE: Record<string, MessageKey> = { live: tk("staff.pe.planLive"), expired: tk("staff.pe.planEnded"), none: tk("staff.co.stNoPlan") };
const ROLE_KEYS: Record<string, MessageKey> = { read_only: tk("staff.pe.roleReadOnly"), support: tk("staff.pe.roleSupport"), admin: tk("staff.pe.roleAdmin") };
const STATUS_KEYS: Record<string, MessageKey> = { active: tk("staff.co.stActive"), disabled: tk("staff.pe.disabled"), deletion_pending: tk("staff.pe.deletionScheduled") };
const HEAD: MessageKey[] = [tk("staff.pe.person"), tk("staff.pe.hType"), tk("staff.co.hJoined"), tk("staff.pe.lastSignedIn"), tk("staff.co.hPlan"), tk("staff.co.title"), tk("staff.co.hCards"), tk("staff.co.hCountry"), tk("staff.pe.twoStep"), tk("staff.co.hStatus")];

function Badges({ p }: { p: PersonRow }) {
  const { t } = useI18n();
  const list: { text: string; tone: "dark" | "bad" | "warn" }[] = [];
  if (p.staff_role !== "none") list.push({ text: t("staff.pe.staffRole", { role: ROLE_KEYS[p.staff_role] ? t(ROLE_KEYS[p.staff_role]) : p.staff_role }), tone: "dark" });
  if (p.status === "disabled") list.push({ text: t("staff.pe.disabled"), tone: "bad" });
  if (p.status === "deletion_pending") list.push({ text: t("staff.pe.deletionScheduled"), tone: "warn" });
  if (list.length === 0) return null;
  return <span className={styles.badges}>{list.map((b) => <Pill key={b.text} tone={b.tone}>{b.text}</Pill>)}</span>;
}

function PlanCell({ p }: { p: PersonRow }) {
  const { t } = useI18n();
  const c = p.personal;
  const text = c.plan ? `${c.plan}, ${PLAN_STATE[c.state] ? t(PLAN_STATE[c.state]) : c.state}` : t("staff.co.stNoPlan");
  return <Pill tone={toneOf(c.state)}>{text}</Pill>;
}

function CompaniesCell({ p }: { p: PersonRow }) {
  const { t, number } = useI18n();
  if (p.companies.length === 0) return <span className={styles.small}>{t("staff.pe.none")}</span>;
  const more = moreCompanies(p);
  return (
    <span className={styles.companies}>
      {p.companies.map((c) => <span key={c.id}>{c.name} <span className={styles.small}>({c.role}{c.plan ? `, ${c.plan}` : ""}{c.suspended ? `, ${t("staff.pe.suspendedWord")}` : ""})</span></span>)}
      {more > 0 && <span className={styles.small}>{t("staff.pe.andMore", { n: number(more) })}</span>}
    </span>
  );
}

export default function PeopleList({ term, onOpen }: { term: string; onOpen: (id: string) => void }) {
  const { t, number, locale } = useI18n();
  const [f, setF] = useState<PeopleFilters>(NO_FILTERS);
  const [pageOf, setPageOf] = useState<{ term: string; page: number }>({ term, page: 1 });
  const page = pageOf.term === term ? pageOf.page : 1;
  const filters: PeopleFilters = { ...f, q: term, page };
  const q = useQuery({ queryKey: ["staff-people", filters], queryFn: () => sa.people(peopleQuery(filters)), placeholderData: (prev) => prev });
  const set = (patch: Partial<PeopleFilters>) => { setF((old) => ({ ...old, ...patch })); setPageOf({ term, page: 1 }); };
  const data = q.data;
  const pages = data ? pageCount(data.count) : 1;
  const open = (id: string) => () => onOpen(id);
  const range = (offset: number, shown: number, count: number) => (count === 0 || shown === 0 ? t("staff.pe.zeroResults") : t("staff.pe.range", { from: number(offset + 1), to: number(offset + shown), count: number(count) }));
  const published = (p: PersonRow) => t("staff.pe.nPublished", { n: number(p.cards_published) });

  return (
    <section style={{ display: "grid", gap: 10 }} aria-label={t("staff.pe.people")}>
      <div className={styles.filters} role="group" aria-label={t("staff.pe.filterPeople")}>
        <select value={f.plan} onChange={(e) => set({ plan: e.target.value })} aria-label={t("staff.co.hPlan")}>
          <option value="">{t("staff.co.everyPlan")}</option>
          {data?.plans.map((p) => <option key={p.code} value={p.code}>{p.name} ({p.kind})</option>)}
          <option value="none">{t("staff.co.stNoPlan")}</option>
        </select>
        <select value={f.status} onChange={(e) => set({ status: e.target.value })} aria-label={t("staff.pe.accountStatus")}>
          <option value="">{t("staff.co.everyStatus")}</option>
          <option value="active">{t("staff.co.stActive")}</option>
          <option value="disabled">{t("staff.pe.disabled")}</option>
          <option value="deletion_pending">{t("staff.pe.deletionScheduled")}</option>
        </select>
        <select value={f.role} onChange={(e) => set({ role: e.target.value })} aria-label={t("staff.pe.customerOrStaff")}>
          <option value="">{t("staff.pe.customersAndStaff")}</option>
          <option value="customer">{t("staff.pe.customersOnly")}</option>
          <option value="staff">{t("staff.pe.staffOnly")}</option>
        </select>
        <select value={f.hasCompany} onChange={(e) => set({ hasCompany: e.target.value })} aria-label={t("staff.pe.companyMembership")}>
          <option value="">{t("staff.pe.withOrWithout")}</option>
          <option value="true">{t("staff.pe.inCompany")}</option>
          <option value="false">{t("staff.pe.notInCompany")}</option>
        </select>
        <select value={f.accountType} onChange={(e) => set({ accountType: e.target.value })} aria-label={t("staff.pe.accountType")}>
          <option value="">{t("staff.pe.everyAccountType")}</option>
          {(data?.account_types ?? ACCOUNT_TYPES).map((a) => <option key={a} value={a}>{ACCOUNT_TYPE_KEYS[a] ? t(ACCOUNT_TYPE_KEYS[a]) : a}</option>)}
        </select>
        <label>{t("staff.pe.joinedFrom")} <input type="date" value={f.joinedFrom} onChange={(e) => set({ joinedFrom: e.target.value })} aria-label={t("staff.pe.joinedFrom")} /></label>
        <label>{t("staff.pe.joinedTo")} <input type="date" value={f.joinedTo} onChange={(e) => set({ joinedTo: e.target.value })} aria-label={t("staff.pe.joinedToAria")} /></label>
        <select value={f.sort} onChange={(e) => set({ sort: e.target.value })} aria-label={t("staff.co.sortBy")}>
          <option value="newest">{t("staff.co.sortNewest")}</option>
          <option value="name">{t("staff.pe.sortName")}</option>
          <option value="last_active">{t("staff.pe.lastSignedIn")}</option>
        </select>
        {(anyFilter({ ...f, q: "" })) && <button type="button" className="btn ghost sm" onClick={() => set({ ...NO_FILTERS, sort: f.sort })}>{t("staff.pe.clearFilters")}</button>}
      </div>

      {q.isLoading && <SkeletonBlocks rows={4} />}
      {!q.isLoading && (q.error || !data) && <ErrorBox error={q.error} onRetry={() => void q.refetch()} />}
      {data && (data.results.length === 0
        ? <NoRows>{anyFilter(filters) ? t("staff.pe.noPersonMatch") : t("staff.pe.nobodyYet")}</NoRows>
        : (
          <>
            <div className={`panel ${styles.tableWrap}`}>
              <table className={styles.table}>
                <caption className="sr-only">{t("staff.pe.people")}, {range(data.offset, data.results.length, data.count)}</caption>
                <thead><tr>{HEAD.map((h) => <th key={h} scope="col">{t(h)}</th>)}</tr></thead>
                <tbody>
                  {data.results.map((p) => (
                    <tr key={p.id} onClick={open(p.id)}>
                      <td>
                        <button type="button" className={styles.nameBtn} onClick={(e) => { e.stopPropagation(); onOpen(p.id); }}>
                          <span><b>{p.full_name || p.email}</b><Badges p={p} /></span>
                          {p.full_name && <span className={styles.small}>{p.email}</span>}
                          {!p.email_verified && <span className={styles.small}>{t("staff.pe.emailNotConfirmed")}</span>}
                        </button>
                      </td>
                      <td className={styles.nowrap}>{ACCOUNT_TYPE_KEYS[p.account_type] ? t(ACCOUNT_TYPE_KEYS[p.account_type]) : p.account_type}</td>
                      <td className={styles.nowrap}>{fmtDay(p.created_at)}</td>
                      <td className={styles.nowrap}>{p.last_sign_in ? fmtDay(p.last_sign_in) : <span className={styles.small}>{t("staff.pe.never")}</span>}</td>
                      <td><PlanCell p={p} /></td>
                      <td><CompaniesCell p={p} /></td>
                      <td className={styles.nowrap}>{number(p.cards)} <span className={styles.small}>({published(p)})</span></td>
                      <td>{p.country ? countryName(p.country, locale) : "-"}</td>
                      <td>{p.staff_role !== "none" ? (p.two_step ? t("staff.flags.on") : t("staff.pe.notSetUp")) : "-"}</td>
                      <td><Pill tone={toneOf(p.status)}>{STATUS_KEYS[p.status] ? t(STATUS_KEYS[p.status]) : p.status}</Pill></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className={styles.cards} aria-label={t("staff.pe.people")}>
              {data.results.map((p) => (
                <li key={p.id}>
                  <button type="button" className={styles.card} onClick={open(p.id)}>
                    <span className={styles.cardTop}><span><b>{p.full_name || p.email}</b><Badges p={p} /><br /><span className={styles.small}>{p.full_name ? p.email : ""}</span>{!p.email_verified && <><br /><span className={styles.small}>{t("staff.pe.emailNotConfirmed")}</span></>}</span><PlanCell p={p} /></span>
                    <dl className={styles.cardGrid}>
                      <dt>{t("staff.pe.accountType")}</dt><dd>{ACCOUNT_TYPE_KEYS[p.account_type] ? t(ACCOUNT_TYPE_KEYS[p.account_type]) : p.account_type}</dd>
                      <dt>{t("staff.co.hJoined")}</dt><dd>{fmtDay(p.created_at)}</dd>
                      <dt>{t("staff.pe.lastSignedIn")}</dt><dd>{p.last_sign_in ? fmtDay(p.last_sign_in) : t("staff.pe.never")}</dd>
                      <dt>{t("staff.co.hCards")}</dt><dd>{number(p.cards)} ({published(p)})</dd>
                      <dt>{t("staff.co.title")}</dt><dd><CompaniesCell p={p} /></dd>
                      {p.country && <><dt>{t("staff.co.hCountry")}</dt><dd>{countryName(p.country, locale)}</dd></>}
                    </dl>
                  </button>
                </li>
              ))}
            </ul>

            <div className={styles.foot}>
              <span className="hint" role="status" aria-live="polite">{range(data.offset, data.results.length, data.count)}</span>
              <span className="row">
                <button type="button" className="btn ghost sm" disabled={page <= 1} onClick={() => setPageOf({ term, page: page - 1 })}>{t("common.previous")}</button>
                <span className="hint">{t("staff.pe.pageOf", { page: number(Math.min(page, pages)), pages: number(pages) })}</span>
                <button type="button" className="btn ghost sm" disabled={page >= pages} onClick={() => setPageOf({ term, page: page + 1 })}>{t("common.next")}</button>
              </span>
            </div>
          </>
        ))}
    </section>
  );
}

export { PEOPLE_PAGE_SIZE };
