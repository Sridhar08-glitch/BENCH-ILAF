"use client";

// The organiser pack of one event: the totals, sign-ups per day, the list by company, the people who have not arrived, and the CSV pack.
import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ErrorBox, PageHead, SkeletonBlocks, useToast } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { Icon } from "@/components/Icon";
import { eventsApi } from "@/lib/events/api";
import { attendanceRate, barHeights, fillDays, localDay } from "@/lib/events/helpers";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import s from "./eventtools.module.css";

export function EventReportView({ id }: { id: string }) {
  const { t, number, date } = useI18n();
  const { current } = useWs();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const q = useQuery({ queryKey: ["events", current.id, id, "report"], queryFn: () => eventsApi.report(current.id, id) });

  async function download() {
    setBusy(true);
    try { await eventsApi.downloadPack(current.id, id); } catch (e) { toast(apiErrorText(e, t)); } finally { setBusy(false); }
  }

  if (q.isLoading) return <div className="view"><SkeletonBlocks rows={3} /></div>;
  if (q.error || !q.data) return <div className="view"><ErrorBox error={q.error} onRetry={() => void q.refetch()} /></div>;
  const r = q.data;
  const days = fillDays(r.per_day);
  const heights = barHeights(days);
  const tot = r.totals;

  return (
    <div className={`view ${s.page}`}>
      <PageHead title={t("network.evrTitle", { title: r.event.title })} sub={t("network.evrSub")}>
        <Link className="btn ghost" href="/app/events">{t("network.evrBack")}</Link>
        <button type="button" className="btn" disabled={busy} onClick={() => void download()}><Icon name="download" size="s" />{t("network.evrDownload")}</button>
      </PageHead>
      <p className={s.hint}>{t("network.evrPackNote")}</p>

      <div className={s.tiles}>
        <div className={s.tile}><small>{t("network.evrRegistered")}</small><b>{number(tot.registered)}</b></div>
        <div className={s.tile}><small>{t("network.evrCheckedIn")}</small><b>{number(tot.checked_in)}</b></div>
        <div className={s.tile}><small>{t("network.evrNoShows")}</small><b>{number(tot.no_shows)}</b></div>
        <div className={s.tile}><small>{t("network.evrSpotsLeft")}</small><b>{tot.capacity_left === null ? t("network.evrNoLimit") : number(tot.capacity_left)}</b></div>
        <div className={s.tile}><small>{t("network.evrLeads")}</small><b>{number(tot.leads)}</b></div>
      </div>
      {tot.registered > 0 && (
        <p className={s.hint} role="status">
          {t("network.evrRate", { n: number(attendanceRate(tot.checked_in, tot.registered)) })}
          {r.event.directory_enabled ? ` · ${t("network.evrOptIns", { n: number(tot.directory_opt_ins) })}` : ""}
        </p>
      )}

      <section className={s.panel} aria-label={t("network.evrPerDay")}>
        <h2>{t("network.evrPerDay")}</h2>
        {days.length === 0 ? <p className={s.muted}>{t("network.evrNoRegs")}</p> : (
          <>
            <div className={s.chart} role="img" aria-label={days.map((d) => t("network.evrBar", { date: date(localDay(d.date)), n: number(d.count) })).join(", ")}>
              {days.map((d, i) => (
                <span key={d.date} className={s.bar} data-zero={d.count === 0} style={d.count === 0 ? undefined : { blockSize: `${heights[i]}%` }} title={t("network.evrBar", { date: date(localDay(d.date)), n: number(d.count) })} />
              ))}
            </div>
            <div className={s.axis}><span>{date(localDay(days[0].date))}</span><span>{date(localDay(days[days.length - 1].date))}</span></div>
          </>
        )}
      </section>

      <div className={s.two}>
        <section className={s.panel}>
          <h2>{t("network.evrByCompany")}</h2>
          {r.by_company.length === 0 ? <p className={s.muted}>{t("network.evrNoRegs")}</p> : (
            <ul className={s.list}>
              {r.by_company.map((c) => (
                <li key={c.company || "-"}>
                  <b dir="auto">{c.company || t("network.evrNoCompany")}</b>
                  <span className={s.muted}>{t("network.evrCompanyRow", { registered: number(c.registered), arrived: number(c.checked_in) })}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className={s.panel}>
          <h2>{t("network.evrNoShowTitle")}</h2>
          {r.no_shows.length === 0 ? <p className={s.muted}>{tot.registered === 0 ? t("network.evrNoRegs") : t("network.evrNoShowEmpty")}</p> : (
            <ul className={s.list}>
              {r.no_shows.map((n) => (
                <li key={n.id}>
                  <span dir="auto"><b>{n.name}</b>{n.company ? ` · ${n.company}` : ""}</span>
                  <span className={`${s.muted} ltr`} dir="ltr">{n.email}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
