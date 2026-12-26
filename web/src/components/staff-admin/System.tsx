"use client";

// System health: Health (speed and errors per hour, storage), E-mail (counts and failed sends with resend), Jobs, Errors.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/app/ui";
import { AliveScope } from "@/components/analytics/Alive";
import { tk, type MessageKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/client";
import { sa } from "@/lib/staff-admin/api";
import { fmtBytes, fmtMs, fmtNumber, fmtWhen } from "@/lib/staff-admin/format";
import { errorRateTone, fmtPercent, storageShares } from "@/lib/staff-admin/health";
import { BarChart, LineChart } from "./charts";
import { Await, Kpi, Page, Pager, Parked, Pill, RoleButton, Tabs, toneOf, useFail } from "./ui";

const TABS: readonly { key: "health" | "email" | "jobs" | "errors"; label: MessageKey }[] = [
  { key: "health", label: tk("staff.sys.tabHealth") }, { key: "email", label: tk("staff.sys.tabEmail") }, { key: "jobs", label: tk("staff.sys.tabJobs") }, { key: "errors", label: tk("staff.sys.tabErrors") },
];
type Tab = (typeof TABS)[number]["key"];

function HealthTab() {
  const { t, number } = useI18n();
  const q = useQuery({ queryKey: ["staff-health"], queryFn: sa.systemHealth, refetchInterval: 60_000 });
  return (
    <Await q={q}>
      {(d) => {
        const hours = d.series.map((p) => String(new Date(p.hour).getUTCHours()).padStart(2, "0"));
        return (
          <>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
              <Kpi color="var(--dot-orange)" label="API" value={d.health.api_up ? t("staff.ov.up") : t("staff.ov.down")} />
              <Kpi color="var(--dot-blue)" label={t("staff.ov.database")} value={d.health.db_ok ? `${number(d.health.db_ms)} ms` : t("staff.ov.down")} tone={d.health.db_ok ? undefined : "bad"} />
              <Kpi color="var(--dot-green)" label={t("staff.sys.p95")} value={fmtMs(d.health.p95_ms)} hint={t("staff.sys.last10m")} />
              <Kpi color="var(--dot-orange)" label={t("staff.sys.median")} value={fmtMs(d.health.p50_ms)} hint={t("staff.sys.lastHour")} />
              <Kpi color="var(--dot-blue)" label={t("staff.sys.requests10m")} n={d.health.requests_10m} />
              <Kpi color="var(--dot-green)" label={t("staff.ov.errorsHour")} n={d.health.errors_last_hour} tone={d.health.errors_last_hour ? "bad" : undefined} />
              <Kpi color="var(--dot-orange)" label={t("staff.sys.errorRateHour")} value={fmtPercent(d.health.error_rate_1h)} tone={errorRateTone(d.health.error_rate_1h) === "bad" ? "bad" : undefined} hint={d.health.requests_1h ? t("staff.sys.ofRequests", { n: fmtNumber(d.health.requests_1h) }) : t("staff.sys.noRequests")} />
              <Kpi color="var(--dot-blue)" label={t("staff.sys.answeredOk")} value={fmtPercent(d.health.success_rate_7d)} hint={d.health.requests_7d ? t("staff.sys.last7dRequests", { n: fmtNumber(d.health.requests_7d) }) : t("staff.sys.last7dNone")} />
            </div>
            <section className="panel" style={{ padding: 14, display: "grid", gap: 8 }} aria-label={t("staff.sys.queues")}><h2 style={{ fontSize: 16 }}>{t("staff.sys.queuesTitle")}</h2>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 10 }}>
                {d.queues.map((qu) => (
                  <div key={qu.key} className={`sc-tile ${qu.state === "bad" ? "bad" : "ok"}`} style={{ display: "grid", gap: 2, padding: 12, border: "1px solid var(--line)", borderRadius: 14 }}>
                    <span className="hint"><i className={`sc-status ${qu.state === "bad" ? "bad" : "ok"}`} style={{ display: "inline-block", marginInlineEnd: 8 }} />{qu.label}</span>
                    <b style={{ fontSize: 24, color: qu.state === "bad" ? "var(--danger)" : undefined }}>{fmtNumber(qu.waiting)}</b>
                    {qu.failing > 0 ? <Pill tone="warn">{t("staff.sys.nFailed", { n: number(qu.failing) })}</Pill> : <Pill tone={qu.state}>{qu.state === "bad" ? t("staff.sys.tooMany") : t("staff.sys.onTime")}</Pill>}
                  </div>
                ))}
              </div>
              <p className="hint" style={{ margin: 0 }}>{t("staff.sys.queueNote")}</p>
            </section>
            <section className="panel" style={{ padding: 14, display: "grid", gap: 8 }}><h2 style={{ fontSize: 16 }}>{t("staff.sys.requestsPerHour24")}</h2>
              <BarChart label={t("staff.sys.requestsPerHour")} data={d.series.map((p, i) => ({ label: hours[i], value: p.requests }))} format={fmtNumber} /></section>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 14 }}>
              <section className="panel" style={{ padding: 14, display: "grid", gap: 8 }}><h2 style={{ fontSize: 16 }}>{t("staff.sys.speedPerHour")}</h2>
                <LineChart label={t("staff.sys.speedPerHourShort")} labels={hours} series={[{ name: t("staff.sys.p95Short"), values: d.series.map((p) => p.p95_ms), color: "#FF6B35" }, { name: t("staff.sys.medianShort"), values: d.series.map((p) => p.p50_ms), color: "#3B82F6" }]} format={(v) => fmtMs(Math.round(v))} /></section>
              <section className="panel" style={{ padding: 14, display: "grid", gap: 8 }}><h2 style={{ fontSize: 16 }}>{t("staff.sys.errorRatePerHour")}</h2>
                <LineChart label={t("staff.sys.errorRatePerHour")} labels={hours} series={[{ name: t("staff.sys.errorRate"), values: d.series.map((p) => p.error_rate), color: "#E11D48" }]} format={(v) => `${Number(v.toFixed(2))}%`} /></section>
            </div>
            <section className="panel" style={{ padding: 14, display: "grid", gap: 8 }}><h2 style={{ fontSize: 16 }}>{t("staff.sys.storage")}</h2>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
                <Kpi color="var(--dot-green)" label={t("staff.sys.pictures")} value={fmtBytes(d.storage.media_bytes)} />
                <Kpi color="var(--dot-orange)" label={t("staff.sys.privateFiles")} value={fmtBytes(d.storage.private_bytes)} />
                <Kpi color="var(--dot-blue)" label={t("staff.ov.database")} value={fmtBytes(d.storage.database_bytes)} />
              </div>
              <h3 style={{ fontSize: 14 }}>{t("staff.sys.byKind")}</h3>
              <AliveScope style={{ display: "grid", gap: 8 }}>
                {storageShares(d.storage.categories).map((c) => (
                  <div key={c.key} style={{ display: "grid", gridTemplateColumns: "minmax(120px, 190px) 1fr auto", gap: 8, alignItems: "center" }}>
                    <span>{c.label}</span>
                    <span className="sc-meter"><span className="tr"><span className="fl alive-shim" style={{ display: "block", width: `${c.share}%`, background: "var(--accent, #FF6B35)" }} /></span></span>
                    <b>{fmtBytes(c.bytes)}</b>
                  </div>
                ))}
              </AliveScope>
              <p className="hint" style={{ margin: 0 }}>{t("staff.sys.storageNote")}</p>
            </section>
          </>
        );
      }}
    </Await>
  );
}

function Clear({ children }: { children: React.ReactNode }) {
  return <div className="panel sys-empty" role="status"><i className="ok" aria-hidden="true" /><span>{children}</span></div>;
}

function EmailTab() {
  const { t, number } = useI18n();
  const [page, setPage] = useState(1);
  const qc = useQueryClient();
  const toast = useToast();
  const fail = useFail();
  const q = useQuery({ queryKey: ["staff-email", page], queryFn: () => sa.systemEmail({ page: String(page) }), placeholderData: (p) => p });
  return (
    <Await q={q}>
      {(d) => (
        <>
          <div className="sys-tiles">
            <Kpi color="var(--dot-green)" label={t("staff.sys.sent24h")} n={d.last_24h.sent} spark={d.days.map((x) => x.sent)} />
            <Kpi color="var(--dot-orange)" label={t("staff.sys.failed24h")} n={d.last_24h.failed} tone={d.last_24h.failed ? "bad" : undefined} spark={d.days.map((x) => x.failed)} />
            {d.bounce.connected
              ? <><Kpi color="var(--dot-blue)" label={t("staff.sys.bounced24h")} n={d.bounce.bounced} /><Kpi color="var(--dot-green)" label={t("staff.sys.bounceRate")} value={fmtPercent(d.bounce.rate)} /></>
              : <Kpi color="var(--dot-orange)" label={t("staff.sys.bounced")} value={t("staff.sys.notConnected")} hint={t("staff.sys.bounceNote")} />}
          </div>
          <section className="panel sys-sec" aria-label={t("staff.sys.sentFailedPerDay")}><h2>{t("staff.sys.sentFailedPerDay")}</h2>
            <LineChart label={t("staff.sys.sentFailedPerDay")} labels={d.days.map((x) => x.day.slice(5))} series={[{ name: t("staff.sys.sent"), values: d.days.map((x) => x.sent), color: "#10B981" }, { name: t("staff.sys.failed"), values: d.days.map((x) => x.failed), color: "#E11D48" }]} /></section>
          <div className="sys-bar">
            <h2>{t("staff.sys.failedEmails")} {d.count > 0 && <Pill tone="bad">{number(d.count)}</Pill>}</h2>
            <RoleButton perm="resend" className="btn sm" disabled={d.resendable === 0}
              onClick={() => void sa.resendAllEmails().then((r) => { toast(t("staff.sys.resentOf", { sent: number(r.sent), tried: number(r.tried) })); return qc.invalidateQueries({ queryKey: ["staff-email"] }); }).catch((x) => toast(fail(x)))}>{t("staff.sys.resendAll", { n: number(d.resendable) })}</RoleButton>
          </div>
          {d.results.length === 0 ? <Clear>{t("staff.sys.noFailedEmails")}</Clear> : (
            <div className="panel sys-scroll">
              <table className="sys-table">
                <thead><tr><th>{t("staff.sys.colTo")}</th><th>{t("staff.sys.colSubject")}</th><th>{t("staff.sys.colWhy")}</th><th>{t("staff.sys.colWhen")}</th><th><span className="sr-only">{t("staff.sys.colAction")}</span></th></tr></thead>
                <tbody>
                  {d.results.map((e) => (
                    <tr key={e.id}><td>{e.to}</td><td>{e.subject}</td><td className="why">{e.error}</td><td className="nw">{fmtWhen(e.created_at)}</td>
                      <td className="nw"><RoleButton perm="resend" className="btn sm" disabled={!e.can_resend} onClick={() => void sa.resendEmail(e.id).then(() => { toast(t("staff.sys.sentAgain")); return qc.invalidateQueries({ queryKey: ["staff-email"] }); }).catch((x) => toast(fail(x)))}>{t("staff.sys.resend")}</RoleButton></td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pager page={d.page} pages={d.pages} count={d.count} onPage={setPage} />
          <p className="hint">{t("staff.sys.emailKeepNote")}</p>
        </>
      )}
    </Await>
  );
}

function JobsTab() {
  const { t, number } = useI18n();
  const q = useQuery({ queryKey: ["staff-jobs"], queryFn: sa.systemJobs, refetchInterval: 60_000 });
  return (
    <Await q={q}>
      {(d) => {
        const count = (s: string) => d.jobs.filter((j) => j.state === s).length;
        return (
          <>
            {!d.state_dir_found && <Parked>{t("staff.sys.noJobMarkers")}</Parked>}
            <div className="sys-tiles">
              <Kpi color="var(--dot-blue)" label={t("staff.ov.jobs")} n={d.jobs.length} />
              <Kpi color="var(--dot-green)" label={t("staff.sys.runningFine")} n={count("ok")} />
              <Kpi color="var(--dot-orange)" label={t("staff.sys.late")} n={count("late")} />
              <Kpi color="var(--dot-orange)" label={t("staff.sys.failed")} n={count("failed")} tone={count("failed") ? "bad" : undefined} />
            </div>
            {d.jobs.length === 0 ? <Clear>{t("staff.sys.noJobs")}</Clear> : (
              <div className="sys-jobs">
                {d.jobs.map((j) => (
                  <article key={j.name} className={`panel sys-job ${j.state}`}>
                    <div className="top">
                      <span className="nm"><i className="dot" aria-hidden="true" /><b>{j.name}</b></span>
                      <Pill tone={toneOf(j.state)}>{j.state}</Pill>
                    </div>
                    <p>{j.label}</p>
                    <dl>
                      <div><dt>{t("staff.sys.runs")}</dt><dd>{j.every}</dd></div>
                      <div><dt>{t("staff.sys.lastSuccess")}</dt><dd>{fmtWhen(j.last_ok_at)}</dd></div>
                      <div><dt>{t("staff.sys.took")}</dt><dd>{j.duration_s == null ? "-" : `${number(j.duration_s)} s`}</dd></div>
                    </dl>
                    {j.note && <div className="note">{j.note}</div>}
                  </article>
                ))}
              </div>
            )}
          </>
        );
      }}
    </Await>
  );
}

function ErrorsTab() {
  const { t, number } = useI18n();
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ["staff-errors", page], queryFn: () => sa.systemErrors({ page: String(page) }), placeholderData: (p) => p });
  return (
    <Await q={q}>
      {(d) => {
        const top = Math.max(1, ...d.groups.map((g) => g.n));
        return (
          <>
            <p className="hint">{t("staff.sys.errorsNote")}</p>
            {d.groups.length > 0 && (
              <section className="panel sys-sec" aria-label={t("staff.sys.mostRepeated")}><h2>{t("staff.sys.mostRepeated")}</h2>
                <div className="sys-groups">
                  {d.groups.map((g) => (
                    <div key={g.trace_hash} className="sys-group">
                      <span className="msg">{g.message}</span><Pill tone="bad">{number(g.n)}x</Pill>
                      <span className="path">{g.path}</span>
                      <span className="tr" aria-hidden="true"><span style={{ width: `${Math.max(4, (g.n / top) * 100)}%` }} /></span>
                    </div>
                  ))}
                </div>
              </section>
            )}
            {d.results.length === 0 ? <Clear>{t("staff.sys.noErrors")}</Clear> : (
              <section className="panel sys-errs" aria-label={t("staff.sys.tabErrors")}>
                {d.results.map((row) => (
                  <details key={row.id} className="sys-err">
                    <summary>
                      <span className={`st${String(row.status).startsWith("5") ? " s5" : String(row.status).startsWith("4") ? " s4" : ""}`}>{row.status || "-"}</span>
                      <span className="tx"><b>{row.message}</b><span>{row.path || row.source}</span></span>
                      <span className="wh">{fmtWhen(row.at)}</span>
                    </summary>
                    <pre>{[`when:    ${fmtWhen(row.at)}`, `where:   ${row.path || row.source}`, `source:  ${row.source}`, `status:  ${row.status || "-"}`, `code:    ${row.trace_hash}`, "", row.message].join("\n")}</pre>
                  </details>
                ))}
              </section>
            )}
            <Pager page={d.page} pages={d.pages} count={d.count} onPage={setPage} />
          </>
        );
      }}
    </Await>
  );
}

export default function System() {
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>("health");
  return (
    <Page title={t("staff.sys.title")} sub={t("staff.sys.sub")}>
      <Tabs tabs={TABS.map((x) => ({ key: x.key, label: t(x.label) }))} value={tab} onChange={setTab} />
      {tab === "health" && <HealthTab />}
      {tab === "email" && <EmailTab />}
      {tab === "jobs" && <JobsTab />}
      {tab === "errors" && <ErrorsTab />}
    </Page>
  );
}
