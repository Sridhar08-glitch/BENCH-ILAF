"use client";

// Overview: a hero with the live state, health tiles, key numbers with trends, 12 week growth, what needs attention, recent activity.
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { BrandDots } from "@/components/app/BrandDots";
import { sa, type Overview as OverviewData } from "@/lib/staff-admin/api";
import { fmtMs, fmtWhen, humanAction } from "@/lib/staff-admin/format";
import { changeText, errorRateTone, fmtPercent, versusText } from "@/lib/staff-admin/health";
import { BarChart, LineChart } from "./charts";
import { Funnel, MoneyKpis, Revenue } from "./MoneyPanels";
import { ACCOUNT_TYPES, ACCOUNT_TYPE_WORDS } from "@/lib/staff-admin/people";
import { Await, Kpi, Pill, toneOf } from "./ui";

const EVENT_LABEL = { signup: "Sign-up", card: "New card", upgrade: "Upgrade", support: "Support" } as const;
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
  const h = d.health;
  const badJobs = d.jobs.filter((j) => j.state === "failed" || j.state === "late").length;
  const items: { label: string; value: string; tone: "ok" | "warn" | "bad" }[] = [
    { label: "API", value: h.api_up ? "Up" : "Down", tone: h.api_up ? "ok" : "bad" },
    { label: "Database", value: h.db_ok ? `OK (${h.db_ms} ms)` : "Not answering", tone: h.db_ok ? "ok" : "bad" },
    { label: "Speed (95 of 100 requests faster than)", value: fmtMs(h.p95_ms), tone: h.p95_ms != null && h.p95_ms > 1000 ? "warn" : "ok" },
    { label: "Server errors, last hour", value: h.error_rate_1h == null ? String(h.errors_last_hour) : `${h.errors_last_hour} (${fmtPercent(h.error_rate_1h)})`, tone: h.errors_last_hour > 10 ? "bad" : errorRateTone(h.error_rate_1h) },
    { label: "Requests answered without an error, 7 days", value: fmtPercent(h.success_rate_7d), tone: h.success_rate_7d != null && h.success_rate_7d < 99 ? "warn" : "ok" },
    { label: "Scheduled jobs", value: badJobs ? `${badJobs} need a look` : "All on time", tone: badJobs ? "bad" : "ok" },
    { label: "E-mail, last 24 h", value: `${d.email.sent} sent, ${d.email.failed} failed`, tone: d.email.failed ? "warn" : "ok" },
  ];
  const worst = items.some((i) => i.tone === "bad") ? "bad" : items.some((i) => i.tone === "warn") ? "warn" : "ok";
  return (
    <Link href="/staff/system" className="sc-health" aria-label="System health">
      {items.map((i) => (
        <span key={i.label} className={`panel sc-tile ${i.tone}`}>
          <span className="lab">{i.label}</span>
          <span className="val"><i className={`sc-status ${i.tone}`} /><Pill tone={i.tone}>{i.value}</Pill></span>
          <Beat />
        </span>
      ))}
      <span className="sr-only">{worst === "ok" ? "Everything is healthy" : "Something needs a look"}</span>
    </Link>
  );
}

export default function Overview() {
  const q = useQuery({ queryKey: ["staff-overview"], queryFn: sa.overview, refetchInterval: 60_000 });
  return (
    <div className="view">
      <section className="sc-hero" aria-label="Overview">
        <span className="b b1" /><span className="b b2" /><span className="b b3" />
        <div>
          <BrandDots size="m" hop />
          <h1 style={{ marginTop: 10 }}>Overview</h1>
          <p>How the product is doing right now.</p>
        </div>
        <span className="sc-live"><i className="sc-status" />Live, refreshed every minute</span>
      </section>
      <Await q={q}>
        {(d) => {
          const total = d.growth_total.map((g) => g.n);
          const weekly = d.growth.map((g) => g.n);
          return (
            <>
              <HealthStrip d={d} />
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }}>
                <Kpi label="Companies" n={d.numbers.companies} color="var(--dot-orange)" spark={total} hint={changeText(d.numbers.deltas.companies_4w, "in 4 weeks")} />
                <Kpi label="Active cards" n={d.numbers.active_cards} color="var(--dot-blue)" hint={changeText(d.numbers.deltas.active_cards_4w, "in 4 weeks")} />
                <Kpi label="Views today" n={d.numbers.views_today} color="var(--dot-green)" hint={versusText(d.numbers.views_today, d.numbers.deltas.views_yesterday, "yesterday")} />
                <Kpi label="New companies this week" n={d.numbers.new_companies_week} color="var(--dot-orange)" spark={weekly} hint={versusText(d.numbers.new_companies_week, d.numbers.deltas.new_companies_prev_week, "last week")} />
                <Kpi label="Open card reports" n={d.numbers.open_reports} color="var(--danger)" tone={d.numbers.open_reports ? "bad" : undefined} hint={`${d.numbers.deltas.reports_late} past the answer time`} />
                <Kpi label="Open data requests" n={d.numbers.open_data_requests} color="var(--dot-blue)" hint={`${d.numbers.deltas.data_due_soon} due within 5 days`} />
                {d.numbers.open_support_tickets != null && <Kpi label="Open support tickets" n={d.numbers.open_support_tickets} color="var(--dot-green)" />}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }} aria-label="People by account type">
                {ACCOUNT_TYPES.map((t) => <Kpi key={t} label={`${ACCOUNT_TYPE_WORDS[t]} accounts`} n={d.account_types[t] ?? 0} color="var(--dot-blue)" />)}
              </div>
              <MoneyKpis m={d.money} />
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 14 }}>
                <Funnel m={d.money} />
                <Revenue m={d.money} />
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 14 }}>
                <section className="panel" style={{ padding: 16, display: "grid", gap: 8 }} aria-label="New companies per week">
                  <h2 style={{ fontSize: 16 }}><BrandDots />New companies, last 12 weeks</h2>
                  <BarChart label="New companies per week for 12 weeks" data={d.growth.map((g) => ({ label: g.week.slice(5), value: g.n }))} />
                </section>
                <section className="panel" style={{ padding: 16, display: "grid", gap: 8 }} aria-label="Total companies">
                  <h2 style={{ fontSize: 16 }}><BrandDots />Total companies, last 12 weeks</h2>
                  <LineChart label="Total companies at the end of each week" labels={d.growth_total.map((g) => g.week.slice(5))} series={[{ name: "Total companies", values: d.growth_total.map((g) => g.n), color: "#10B981" }]} />
                </section>
                <section className="panel" style={{ padding: 16, display: "grid", gap: 8, alignContent: "start" }} aria-label="Needs attention">
                  <h2 style={{ fontSize: 16 }}><BrandDots />Needs attention</h2>
                  {d.attention.length === 0 && <p className="sub">Nothing is waiting. All clear.</p>}
                  <div className="sc-feed">
                    {d.attention.map((a) => (
                      <Link key={a.kind} href={a.path} className="it" style={{ ["--c" as string]: a.level === "bad" ? "var(--danger)" : a.level === "warn" ? "var(--warn)" : "var(--dot-blue)" }}>
                        <i className="dt" />
                        <span>{a.text}</span>
                        <span className="when"><Pill tone={a.level === "bad" ? "bad" : a.level === "warn" ? "warn" : ""}>{a.level === "bad" ? "Act now" : a.level === "warn" ? "Soon" : "Info"}</Pill></span>
                      </Link>
                    ))}
                  </div>
                </section>
              </div>
              <section className="panel" style={{ padding: 16, display: "grid", gap: 8 }} aria-label="Customer activity">
                <h2 style={{ fontSize: 16 }}><BrandDots />What customers did lately</h2>
                {d.customer_events.length === 0 && <p className="sub">Nothing in the last 30 days.</p>}
                <div className="sc-feed">
                  {d.customer_events.map((e, i) => (
                    <Link key={`${e.kind}${e.at}${i}`} href={e.path} className="it" style={{ ["--c" as string]: EVENT_COLOUR[e.kind] }}>
                      <i className="dt" />
                      <span><Pill tone={e.kind === "upgrade" ? "ok" : e.kind === "support" ? "warn" : ""}>{EVENT_LABEL[e.kind]}</Pill> {e.text}</span>
                      <span className="when">{fmtWhen(e.at)}</span>
                    </Link>
                  ))}
                </div>
              </section>
              <section className="panel" style={{ padding: 16, display: "grid", gap: 8 }} aria-label="Recent staff activity">
                <div className="row" style={{ justifyContent: "space-between" }}><h2 style={{ fontSize: 16 }}><BrandDots />Recent staff activity</h2><Link href="/staff/audit" className="btn ghost sm">Open the audit log</Link></div>
                {d.recent_activity.length === 0 && <p className="sub">No staff activity yet.</p>}
                <div className="sc-feed">
                  {d.recent_activity.map((e) => (
                    <div key={e.id} className="it" style={{ ["--c" as string]: "var(--dot-orange)" }}>
                      <i className="dt" />
                      <span><b>{e.actor_email || "-"}</b> <Pill tone={toneOf("")}>{e.actor_role || "system"}</Pill> {e.label || humanAction(e.action)}{e.target_label ? `: ${e.target_label}` : ""}</span>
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
