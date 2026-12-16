"use client";

// How the free help assistant is doing: what people ask, how much it can answer, how often it passes them to a person,
// and the questions it could not answer (a to-do list for the knowledge base).
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ErrorBox } from "@/components/app/ui";
import { DotsLoader } from "@/components/app/BrandDots";
import { Kpi, Page } from "@/components/staff-admin/ui";
import k from "@/components/staff-support/console.module.css";
import { SupportTabs } from "@/components/staff-support/parts";
import { useI18n } from "@/lib/i18n/client";
import { staffSupportApi } from "@/lib/support/api";
import { ST } from "@/lib/support/staff-text";
import { useCountUp } from "@/lib/useCountUp";

const RANGES = [7, 30, 90] as const;
const DOTS = ["var(--dot-orange)", "var(--dot-blue)", "var(--dot-green)"];

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/** A tile whose percentage counts up like the number tiles. */
function PctKpi({ label, value, hint, color }: { label: string; value: number; hint?: string; color: string }) {
  const shown = useCountUp(value);
  return <Kpi label={label} value={`${shown}%`} hint={hint} color={color} />;
}

export default function AssistantStatsPage() {
  const { t, dateTime } = useI18n();
  const [days, setDays] = useState<number>(30);
  const q = useQuery({ queryKey: ["staff-support-bot", days], queryFn: () => staffSupportApi.bot(days), placeholderData: (p) => p });
  const d = q.data;
  const maxTopic = Math.max(1, ...(d?.topics ?? []).map((x) => x.count));
  const votes = d ? d.totals.helpful + d.totals.not_helpful : 0;
  return (
    <Page
      title={ST.assistantTitle}
      sub={ST.assistantSub}
      actions={(
        <div className="sc-tabs" role="group" aria-label={ST.assistantTitle}>
          {RANGES.map((n) => <button key={n} type="button" aria-pressed={days === n} onClick={() => setDays(n)}>{ST.lastDays(n)}</button>)}
        </div>
      )}
    >
      <SupportTabs />
      {q.isLoading && <DotsLoader label={t("staff.loading")} />}
      {q.error && !d && <ErrorBox error={q.error} onRetry={() => void q.refetch()} />}
      {d && (
        <>
          <div className={k.kpis}>
            <Kpi label={ST.aAsked} n={d.totals.asked} color={DOTS[0]} />
            <PctKpi label={ST.aAnswered} value={pct(d.totals.matched, d.totals.asked)} hint={`${d.totals.matched} / ${d.totals.asked}`} color={DOTS[2]} />
            <Kpi label={ST.aHanded} n={d.totals.handed_off} color={DOTS[1]} />
            <PctKpi label={ST.aHelpful} value={pct(d.totals.helpful, votes)} hint={ST.aVotes(d.totals.helpful, d.totals.not_helpful)} color={DOTS[0]} />
          </div>

          <div className={`panel ${k.chart}`}>
            <h2><i aria-hidden="true" />{ST.aTopics}</h2>
            <div className={k.topics} role="group" aria-label={ST.aTopics}>
              {d.topics.length === 0 && <span className="hint">{ST.aNoTopics}</span>}
              {d.topics.map((x) => (
                <div key={x.topic} className={k.hbar}>
                  <span dir="auto" title={x.title}>{x.title}</span>
                  <div className={k.tr}><i style={{ ["--w" as string]: (x.count / maxTopic) * 100, ["--c" as string]: DOTS[0] }} /></div>
                  <b>{x.count}</b>
                </div>
              ))}
            </div>
          </div>

          <div className={`panel ${k.chart}`} style={{ overflowX: "auto" }}>
            <h2><i aria-hidden="true" style={{ ["--c" as string]: DOTS[1] }} />{ST.aUnanswered}</h2>
            <p className="hint" style={{ margin: 0 }}>{ST.aUnansweredNote}</p>
            <table className={k.unans}>
              <thead><tr><th>{ST.aColText}</th><th style={{ textAlign: "end" }}>{ST.aColTimes}</th><th>{ST.aColLast}</th></tr></thead>
              <tbody>
                {d.unanswered.length === 0 && <tr><td colSpan={3} className="hint">{ST.aNoUnanswered}</td></tr>}
                {d.unanswered.map((u) => (
                  <tr key={u.text}>
                    <td dir="auto">{u.text}</td>
                    <td className="num">{u.count}</td>
                    <td style={{ whiteSpace: "nowrap" }}>{dateTime(u.last_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Page>
  );
}
