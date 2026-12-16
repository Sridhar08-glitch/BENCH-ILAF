"use client";

// Support metrics, computed by the server with database aggregates: reply and resolution times, volume, satisfaction, chats.
import { useAlive } from "@/lib/alive";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ErrorBox } from "@/components/app/ui";
import { DotsLoader } from "@/components/app/BrandDots";
import { Kpi, Page } from "@/components/staff-admin/ui";
import { SupportTabs } from "@/components/staff-support/parts";
import k from "@/components/staff-support/console.module.css";
import { staffSupportApi } from "@/lib/support/api";
import { formatDuration } from "@/lib/support/format";
import { useI18n } from "@/lib/i18n/client";
import { ST } from "@/lib/support/staff-text";
import type { Category } from "@/lib/support/types";

const RANGES = [7, 30, 90] as const;
const DOTS = ["var(--dot-orange)", "var(--dot-blue)", "var(--dot-green)"];

function Bars({ rows, label, color = DOTS[0], bare }: { rows: { name: string; count: number }[]; label: string; color?: string; bare?: boolean }) {
  const alive = useAlive<HTMLDivElement>();
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <div ref={alive} style={{ display: "grid", gap: 10 }} role="group" aria-label={label}>
      {!bare && <h2 style={{ margin: 0, fontSize: 17, display: "flex", alignItems: "center", gap: 10 }}><i aria-hidden="true" style={{ inlineSize: 10, blockSize: 10, borderRadius: "50%", background: color }} />{label}</h2>}
      {rows.length === 0 && <span className="hint">{ST.none}</span>}
      {rows.map((r, i) => (
        <div key={r.name} className={k.hbar}>
          <span>{r.name}</span>
          <div className={k.tr}><i className="alive-shim" style={{ ["--w" as string]: (r.count / max) * 100, ["--c" as string]: color, ["--i" as string]: i }} /></div>
          <b>{r.count}</b>
        </div>
      ))}
    </div>
  );
}

export default function MetricsPage() {
  const { t } = useI18n();
  const [days, setDays] = useState<number>(30);
  const q = useQuery({ queryKey: ["staff-support-metrics", days], queryFn: () => staffSupportApi.metrics(days), placeholderData: (p) => p });
  const m = q.data;
  const maxDay = Math.max(1, ...(m?.by_day ?? []).map((d) => d.count));
  return (
    <Page
      title={ST.metricsTitle}
      actions={(
        <div className="sc-tabs" role="group" aria-label={ST.metricsTitle}>
          {RANGES.map((n) => <button key={n} type="button" aria-pressed={days === n} onClick={() => setDays(n)}>{ST.lastDays(n)}</button>)}
        </div>
      )}
    >
      <SupportTabs />
      {q.isLoading && <DotsLoader label={t("staff.loading")} />}
      {q.error && !m && <ErrorBox error={q.error} onRetry={() => void q.refetch()} />}
      {m && (
        <>
          <div className={k.kpis}>
            <Kpi label={ST.mCreated} n={m.created} color={DOTS[0]} />
            <Kpi label={ST.mSolved} n={m.solved} color={DOTS[2]} />
            <Kpi label={ST.mOpen} n={m.open_now} color={DOTS[1]} />
            <Kpi label={ST.mBreached} n={m.breached_now} color={DOTS[0]} tone={m.breached_now ? "bad" : undefined} />
            <Kpi label={ST.mFirst} value={formatDuration(m.first_response_seconds)} color={DOTS[1]} />
            <Kpi label={ST.mResolution} value={formatDuration(m.resolution_seconds)} color={DOTS[2]} />
          </div>
          <div className={`panel ${k.chart}`}>
            <h2><i aria-hidden="true" />{ST.mByDay}</h2>
            <div className={k.cols} role="img" aria-label={ST.mByDay}>
              {m.by_day.map((d, i) => <div key={d.date} title={`${d.date}: ${d.count}`} style={{ height: `${Math.max(2, (d.count / maxDay) * 100)}%`, animationDelay: `${Math.min(i, 40) * 12}ms` }} />)}
            </div>
          </div>
          <div className={k.grid2}>
            <div className={`panel ${k.chart}`}><Bars label={ST.mByCategory} color={DOTS[0]} rows={m.by_category.map((r) => ({ name: ST.categories[r.category as Category] ?? r.category, count: r.count }))} /></div>
            <div className={`panel ${k.chart}`}><Bars label={ST.mByChannel} color={DOTS[1]} rows={m.by_channel.map((r) => ({ name: ST.channels[r.channel as keyof typeof ST.channels] ?? r.channel, count: r.count }))} /></div>
            <div className={`panel ${k.chart}`}>
              <h2><i aria-hidden="true" style={{ ["--c" as string]: DOTS[2] }} />{ST.mSatisfaction}</h2>
              <div className={k.big}>{m.satisfaction.average ? m.satisfaction.average.toFixed(1) : "-"} / 5</div>
              <span className="hint">{ST.mRatings(m.satisfaction.count)}</span>
              <Bars bare label={ST.mSatisfaction} color={DOTS[2]} rows={Object.entries(m.satisfaction.distribution).map(([key, v]) => ({ name: `${key} / 5`, count: v }))} />
            </div>
            <div className={`panel ${k.chart}`}>
              <h2><i aria-hidden="true" style={{ ["--c" as string]: DOTS[1] }} />{ST.mChats}</h2>
              <Bars bare label={ST.mChats} color={DOTS[1]} rows={[{ name: ST.mChatsTotal, count: m.chats.total }, { name: ST.mAnswered, count: m.chats.answered }, { name: ST.mConverted, count: m.chats.converted }]} />
              <span className="hint">{ST.mWait}: {formatDuration(m.chats.wait_seconds)}</span>
            </div>
          </div>
        </>
      )}
    </Page>
  );
}
