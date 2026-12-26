"use client";

// Overview: a hero with the live state, health tiles, key numbers with trends, 12 week growth, what needs attention, recent activity.
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { BrandDots } from "@/components/app/BrandDots";
import { tk, type MessageKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/client";
import { sa, type Overview as OverviewData } from "@/lib/staff-admin/api";
import { fmtMs, fmtWhen, humanAction } from "@/lib/staff-admin/format";
import { changeText, errorRateTone, fmtPercent, versusText } from "@/lib/staff-admin/health";
import { BarChart, LineChart } from "./charts";
import { Funnel, MoneyKpis, Revenue } from "./MoneyPanels";
import { ACCOUNT_TYPES, ACCOUNT_TYPE_KEYS } from "@/lib/staff-admin/people";
import { Await, Kpi, Pill, toneOf } from "./ui";

const EVENT_LABEL: Record<"signup" | "card" | "upgrade" | "support", MessageKey> = { signup: tk("staff.ov.evSignup"), card: tk("staff.ov.evCard"), upgrade: tk("staff.ov.evUpgrade"), support: tk("staff.ov.evSupport") };
const EVENT_COLOUR = { signup: "var(--dot-blue)", card: "var(--dot-orange)", upgrade: "var(--dot-green)", support: "var(--warn)" } as const;

/** A tiny heartbeat line along the bottom of a health tile; it draws itself again and again (still for reduced motion). */
function Beat() {
  return (
    <svg className="sc-beat" viewBox="0 0 220 18" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 9 H60 L68 3 L76 15 L84 9 H130 L138 5 L146 13 L152 9 H220" />
    </svg>
  );
}

function HealthStrip({ d }: { d: OverviewData }) {
  const { t, number } = useI18n();
  const h = d.health;
  const badJobs = d.jobs.filter((j) => j.state === "failed" || j.state === "late").length;
  const items: { label: string; value: string; tone: "ok" | "warn" | "bad" }[] = [
    { label: "API", value: h.api_up ? t("staff.ov.up") : t("staff.ov.down"), tone: h.api_up ? "ok" : "bad" },
    { label: t("staff.ov.database"), value: h.db_ok ? t("staff.ov.dbOk", { ms: number(h.db_ms) }) : t("staff.ov.dbDown"), tone: h.db_ok ? "ok" : "bad" },
    { label: t("staff.ov.speed"), value: fmtMs(h.p95_ms), tone: h.p95_ms != null && h.p95_ms > 1000 ? "warn" : "ok" },
    { label: t("staff.ov.errorsHour"), value: h.error_rate_1h == null ? String(h.errors_last_hour) : `${number(h.errors_last_hour)} (${fmtPercent(h.error_rate_1h)})`, tone: h.errors_last_hour > 10 ? "bad" : errorRateTone(h.error_rate_1h) },
    { label: t("staff.ov.success7d"), value: fmtPercent(h.success_rate_7d), tone: h.success_rate_7d != null && h.success_rate_7d < 99 ? "warn" : "ok" },
    { label: t("staff.ov.jobs"), value: badJobs ? t("staff.ov.jobsBad", { n: number(badJobs) }) : t("staff.ov.jobsOk"), tone: badJobs ? "bad" : "ok" },
    { label: t("staff.ov.email24h"), value: t("staff.ov.emailSentFailed", { sent: number(d.email.sent), failed: number(d.email.failed) }), tone: d.email.failed ? "warn" : "ok" },
  ];
  const worst = items.some((i) => i.tone === "bad") ? "bad" : items.some((i) => i.tone === "warn") ? "warn" : "ok";
  return (
    <Link href="/staff/system" className="sc-health" aria-label={t("staff.ov.health")}>
      {items.map((i) => (
        <span key={i.label} className={`panel sc-tile ${i.tone}`}>
          <span className="lab">{i.label}</span>
          <span className="val"><i className={`sc-status ${i.tone}`} /><Pill tone={i.tone}>{i.value}</Pill></span>
          <Beat />
        </span>
      ))}
      <span className="sr-only">{worst === "ok" ? t("staff.ov.allHealthy") : t("staff.ov.needsLook")}</span>
    </Link>
  );
}

export default function Overview() {
  const { t, number } = useI18n();
  const q = useQuery({ queryKey: ["staff-overview"], queryFn: sa.overview, refetchInterval: 60_000 });
  const vs = { noChange: t("staff.ov.noChange"), none: t("staff.ov.vsNone") };
  return (
    <div className="view">
      <section className="sc-hero" aria-label={t("staff.ov.title")}>
        <span className="b b1" /><span className="b b2" /><span className="b b3" />
        <div>
          <BrandDots size="m" hop />
          <h1 style={{ marginTop: 10 }}>{t("staff.ov.title")}</h1>
          <p>{t("staff.ov.sub")}</p>
        </div>
        <span className="sc-live"><i className="sc-status" />{t("staff.ov.live")}</span>
      </section>
      <Await q={q}>
        {(d) => {
          const total = d.growth_total.map((g) => g.n);
          const weekly = d.growth.map((g) => g.n);
          return (
            <>
              <HealthStrip d={d} />
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }}>
                <Kpi label={t("staff.ov.companies")} n={d.numbers.companies} color="var(--dot-orange)" spark={total} hint={changeText(d.numbers.deltas.companies_4w, t("staff.ov.in4w"))} />
                <Kpi label={t("staff.ov.activeCards")} n={d.numbers.active_cards} color="var(--dot-blue)" hint={changeText(d.numbers.deltas.active_cards_4w, t("staff.ov.in4w"))} />
                <Kpi label={t("staff.ov.viewsToday")} n={d.numbers.views_today} color="var(--dot-green)" hint={versusText(d.numbers.views_today, d.numbers.deltas.views_yesterday, t("staff.ov.yesterday"), vs)} />
                <Kpi label={t("staff.ov.newCompaniesWeek")} n={d.numbers.new_companies_week} color="var(--dot-orange)" spark={weekly} hint={versusText(d.numbers.new_companies_week, d.numbers.deltas.new_companies_prev_week, t("staff.ov.lastWeek"), vs)} />
                <Kpi label={t("staff.ov.openReports")} n={d.numbers.open_reports} color="var(--danger)" tone={d.numbers.open_reports ? "bad" : undefined} hint={t("staff.ov.reportsLate", { n: number(d.numbers.deltas.reports_late) })} />
                <Kpi label={t("staff.ov.openData")} n={d.numbers.open_data_requests} color="var(--dot-blue)" hint={t("staff.ov.dataDueSoon", { n: number(d.numbers.deltas.data_due_soon) })} />
                {d.numbers.open_support_tickets != null && <Kpi label={t("staff.ov.openTickets")} n={d.numbers.open_support_tickets} color="var(--dot-green)" />}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }} aria-label={t("staff.ov.byAccountType")}>
                {ACCOUNT_TYPES.map((a) => <Kpi key={a} label={t("staff.ov.accountsOf", { type: t(ACCOUNT_TYPE_KEYS[a]) })} n={d.account_types[a] ?? 0} color="var(--dot-blue)" />)}
              </div>
              <MoneyKpis m={d.money} />
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 14 }}>
                <Funnel m={d.money} />
                <Revenue m={d.money} />
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 14 }}>
                <section className="panel" style={{ padding: 16, display: "grid", gap: 8 }} aria-label={t("staff.ov.newPerWeek")}>
                  <h2 style={{ fontSize: 16 }}><BrandDots />{t("staff.ov.newCompanies12w")}</h2>
                  <BarChart label={t("staff.ov.newPerWeek")} data={d.growth.map((g) => ({ label: g.week.slice(5), value: g.n }))} />
                </section>
                <section className="panel" style={{ padding: 16, display: "grid", gap: 8 }} aria-label={t("staff.ov.totalCompanies")}>
                  <h2 style={{ fontSize: 16 }}><BrandDots />{t("staff.ov.totalCompanies12w")}</h2>
                  <LineChart label={t("staff.ov.totalPerWeek")} labels={d.growth_total.map((g) => g.week.slice(5))} series={[{ name: t("staff.ov.totalCompanies"), values: d.growth_total.map((g) => g.n), color: "#10B981" }]} />
                </section>
                <section className="panel" style={{ padding: 16, display: "grid", gap: 8, alignContent: "start" }} aria-label={t("staff.ov.attention")}>
                  <h2 style={{ fontSize: 16 }}><BrandDots />{t("staff.ov.attention")}</h2>
                  {d.attention.length === 0 && <p className="sub">{t("staff.ov.allClear")}</p>}
                  <div className="sc-feed">
                    {d.attention.map((a) => (
                      <Link key={a.kind} href={a.path} className="it" style={{ ["--c" as string]: a.level === "bad" ? "var(--danger)" : a.level === "warn" ? "var(--warn)" : "var(--dot-blue)" }}>
                        <i className="dt" />
                        <span>{a.text}</span>
                        <span className="when"><Pill tone={a.level === "bad" ? "bad" : a.level === "warn" ? "warn" : ""}>{a.level === "bad" ? t("staff.ov.actNow") : a.level === "warn" ? t("staff.ov.soon") : t("staff.ov.info")}</Pill></span>
                      </Link>
                    ))}
                  </div>
                </section>
              </div>
              <section className="panel" style={{ padding: 16, display: "grid", gap: 8 }} aria-label={t("staff.ov.customerActivity")}>
                <h2 style={{ fontSize: 16 }}><BrandDots />{t("staff.ov.customerActivity")}</h2>
                {d.customer_events.length === 0 && <p className="sub">{t("staff.ov.nothing30d")}</p>}
                <div className="sc-feed">
                  {d.customer_events.map((e, i) => (
                    <Link key={`${e.kind}${e.at}${i}`} href={e.path} className="it" style={{ ["--c" as string]: EVENT_COLOUR[e.kind] }}>
                      <i className="dt" />
                      <span><Pill tone={e.kind === "upgrade" ? "ok" : e.kind === "support" ? "warn" : ""}>{t(EVENT_LABEL[e.kind])}</Pill> {e.text}</span>
                      <span className="when">{fmtWhen(e.at)}</span>
                    </Link>
                  ))}
                </div>
              </section>
              <section className="panel" style={{ padding: 16, display: "grid", gap: 8 }} aria-label={t("staff.ov.staffActivity")}>
                <div className="row" style={{ justifyContent: "space-between" }}><h2 style={{ fontSize: 16 }}><BrandDots />{t("staff.ov.staffActivity")}</h2><Link href="/staff/audit" className="btn ghost sm">{t("staff.ov.openAudit")}</Link></div>
                {d.recent_activity.length === 0 && <p className="sub">{t("staff.ov.noStaffActivity")}</p>}
                <div className="sc-feed">
                  {d.recent_activity.map((e) => (
                    <div key={e.id} className="it" style={{ ["--c" as string]: "var(--dot-orange)" }}>
                      <i className="dt" />
                      <span><b>{e.actor_email || "-"}</b> <Pill tone={toneOf("")}>{e.actor_role || t("staff.ov.system")}</Pill> {e.label || humanAction(e.action)}{e.target_label ? `: ${e.target_label}` : ""}</span>
                      <span className="when">{fmtWhen(e.created_at)}</span>
                    </div>
                  ))}
                </div>
              </section>
            </>
          );
        }}
      </Await>
    </div>
  );
}
