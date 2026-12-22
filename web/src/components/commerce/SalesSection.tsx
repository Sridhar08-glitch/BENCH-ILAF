"use client";

// Sales at the top of the orders page: orders, revenue and the average order for the last 7, 30 or 90 days, revenue per day,
// orders by status and the best sellers. For owners and admins. The CSV is the orders list of the same dates.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Icon } from "@/components/Icon";
import { Bars, COLORS, LineChart } from "@/components/app/charts";
import { ErrorBox, SkeletonBlocks, useToast } from "@/components/app/ui";
import { commerceApi, commerceKeys } from "@/lib/api-commerce";
import { ORDER_STATUS_NAME } from "@/lib/commerce/names";
import { ORDER_STATUSES } from "@/lib/commerce/orders";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";

const RANGES = [7, 30, 90] as const;
type Range = (typeof RANGES)[number];

export function SalesSection({ wsId }: { wsId: string }) {
  const { t, number, money } = useI18n();
  const toast = useToast();
  const [days, setDays] = useState<Range>(30);
  const [busy, setBusy] = useState(false);
  const q = useQuery({ queryKey: commerceKeys.salesReport(wsId, days), queryFn: () => commerceApi.salesReport(wsId, days), staleTime: 30_000, placeholderData: (p) => p });
  const r = q.data;
  const minor = (v: string) => Math.round(Number(v) * 100);
  const cur = r?.currency ?? "QAR";

  async function csv() {
    if (!r) return;
    setBusy(true);
    try {
      await commerceApi.downloadOrdersCsv(wsId, `from=${r.from}&to=${r.to}`);
    } catch (e) {
      toast(apiErrorText(e, t, "commerce.exportFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel card" style={{ marginBlockEnd: 16 }} aria-label={t("commerce.salesTitle")} data-sales>
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <h2 style={{ margin: 0 }}>{t("commerce.salesTitle")}</h2>
        <div className="row" style={{ gap: 8 }}>
          <div className="seg" role="group" aria-label={t("commerce.salesRange")}>
            {RANGES.map((n) => <button key={n} type="button" aria-pressed={days === n} onClick={() => setDays(n)}>{t("commerce.salesDays", { n: number(n) })}</button>)}
          </div>
          <button type="button" className="btn ghost sm" disabled={busy || !r} onClick={() => void csv()}><Icon name="download" size="s" />{t("commerce.exportCsv")}</button>
        </div>
      </div>
      {q.isLoading ? (
        <SkeletonBlocks rows={2} />
      ) : q.error || !r ? (
        <ErrorBox error={q.error ?? new Error(t("commerce.salesFailed"))} onRetry={() => void q.refetch()} />
      ) : r.orders === 0 ? (
        <p className="hint">{t("commerce.salesNone")}</p>
      ) : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12, marginBlockStart: 12 }}>
            <div><div className="hint">{t("commerce.salesOrders")}</div><b style={{ fontSize: 24 }} data-sales-orders>{number(r.orders)}</b></div>
            <div><div className="hint">{t("commerce.salesRevenue")}</div><b style={{ fontSize: 24 }} data-sales-revenue>{money(minor(r.revenue), cur)}</b></div>
            <div><div className="hint">{t("commerce.salesAverage")}</div><b style={{ fontSize: 24 }} data-sales-average>{money(minor(r.average_order), cur)}</b></div>
          </div>
          <p className="hint">{t("commerce.salesRevenueNote")}</p>
          {r.baskets && r.baskets.sent > 0 && <p className="hint" data-sales-baskets>{t("commerce.salesBaskets", { sent: number(r.baskets.sent), recovered: number(r.baskets.recovered) })}</p>}
          <h3>{t("commerce.salesPerDay")}</h3>
          <LineChart
            label={t("commerce.salesPerDay")}
            dates={r.per_day.map((p) => p.date)}
            series={[{ key: "revenue", label: t("commerce.salesRevenue"), color: COLORS.orange, values: r.per_day.map((p) => Number(p.revenue)) }]}
          />
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 24, marginBlockStart: 12 }}>
            <div>
              <h3>{t("commerce.salesByStatus")}</h3>
              <Bars rows={ORDER_STATUSES.map((s) => ({ label: t(ORDER_STATUS_NAME[s]), value: r.by_status[s] ?? 0 }))} />
            </div>
            <div>
              <h3>{t("commerce.salesTop")}</h3>
              {r.top_products.length === 0 ? (
                <p className="hint">{t("commerce.salesNone")}</p>
              ) : (
                <ol style={{ margin: 0, paddingInlineStart: 20 }} data-top-products>
                  {r.top_products.map((p) => (
                    <li key={p.product_id}>
                      <b dir="auto">{p.title}</b>
                      <div className="hint">{t("commerce.salesSold", { n: number(p.qty), revenue: money(minor(p.revenue), cur) })}</div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
