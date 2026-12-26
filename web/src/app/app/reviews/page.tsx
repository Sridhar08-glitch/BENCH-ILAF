"use client";

// Reviews of delivered orders: the average with a bar for each star, a list the owner can filter, answer and hide. A hidden review
// leaves the public page and the averages; the buyer is never told.
import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ErrorBox, PageHead, SkeletonBlocks, useToast } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { StoreTabs } from "@/components/commerce/StoreTabs";
import { Stars } from "@/components/commerce/Stars";
import { EmptyState } from "@/components/guide/EmptyState";
import s from "@/components/leads/leads.module.css";
import { commerceApi, commerceKeys } from "@/lib/api-commerce";
import { averageText, barPercent, MAX_REPLY, REVIEW_FILTERS, STARS, type OwnerReview, type ReviewFilter } from "@/lib/commerce/reviews";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import type { MessageKey } from "@/lib/i18n";

const FILTER_NAME: Record<ReviewFilter, MessageKey> = {
  all: "commerce.rvFilterAll",
  visible: "commerce.rvFilterVisible",
  hidden: "commerce.rvFilterHidden",
  needs_reply: "commerce.rvFilterNeedsReply",
};

export default function ReviewsPage() {
  const { current } = useWs();
  const { t, number } = useI18n();
  const [filter, setFilter] = useState<ReviewFilter>("all");
  const [page, setPage] = useState(1);
  const list = useQuery({ queryKey: commerceKeys.reviews(current.id, filter, page), queryFn: () => commerceApi.reviews(current.id, filter, page), placeholderData: (p) => p });
  const sum = list.data?.summary;
  const rows = list.data?.results ?? [];
  const avg = sum ? averageText(sum) : "";

  return (
    <div className="view">
      <PageHead title={t("commerce.rvTitle")} sub={t("commerce.rvSub")} />
      <StoreTabs />

      {sum && (
        <div className={s.rowCard} style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", alignItems: "center" }} data-review-summary>
          <div>
            {avg ? (
              <>
                <div style={{ fontSize: 40, fontWeight: 800, letterSpacing: "-.03em" }}>{avg}</div>
                <Stars value={sum.average} label={t("commerce.rvAria", { avg, n: String(sum.count) })} big />
                <div className="hint">{t("commerce.rvBasedOn", { n: number(sum.count) })}</div>
              </>
            ) : (
              <div className="hint">{t("commerce.rvNoRatings")}</div>
            )}
          </div>
          <div style={{ display: "grid", gap: 6 }}>
            {[...STARS].reverse().map((n) => (
              <div key={n} className="row" style={{ gap: 8, alignItems: "center" }} data-bar={n}>
                <span className="hint" style={{ width: 84, flex: "none", whiteSpace: "nowrap" }}>{t("commerce.rvStarsOf", { n: number(n) })}</span>
                <span style={{ flex: 1, height: 8, borderRadius: 4, background: "var(--line)", overflow: "hidden" }} aria-hidden="true">
                  <i style={{ display: "block", height: "100%", width: `${barPercent(sum.distribution, n)}%`, background: "#f5a524" }} />
                </span>
                <span className="hint" style={{ width: 28, textAlign: "end", fontVariantNumeric: "tabular-nums" }}>{number(sum.distribution[String(n) as "1"])}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="row" style={{ gap: 8, flexWrap: "wrap" }} role="group" aria-label={t("commerce.rvFilterLabel")}>
        {REVIEW_FILTERS.map((f) => (
          <button key={f} type="button" className={f === filter ? "btn sm" : "btn ghost sm"} aria-pressed={f === filter} onClick={() => { setFilter(f); setPage(1); }}>
            {t(FILTER_NAME[f])}{f === "needs_reply" && sum ? ` (${number(sum.needs_reply)})` : f === "hidden" && sum ? ` (${number(sum.hidden)})` : ""}
          </button>
        ))}
      </div>

      <div className={s.rowStack}>
        {list.isLoading ? (
          <SkeletonBlocks rows={3} />
        ) : list.error ? (
          <ErrorBox error={list.error} onRetry={() => void list.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState title={filter === "all" ? t("commerce.rvEmpty") : t("commerce.rvNoMatch")} helpSlug={filter === "all" ? "order-receipts" : undefined} action={filter === "all" ? <Link className="btn sm" href="/app/orders">{t("commerce.rvEmptyAction")}</Link> : undefined}>{filter === "all" ? t("commerce.rvEmptyText") : t("commerce.rvNoMatchText")}</EmptyState>
        ) : (
          rows.map((r) => <ReviewRow key={r.id} wsId={current.id} review={r} />)
        )}
        {(list.data?.pages ?? 1) > 1 && (
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button type="button" className="btn ghost sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>{t("common.previous")}</button>
            <button type="button" className="btn ghost sm" disabled={page >= (list.data?.pages ?? 1)} onClick={() => setPage((p) => p + 1)}>{t("common.next")}</button>
          </div>
        )}
      </div>
    </div>
  );
}

function ReviewRow({ wsId, review: r }: { wsId: string; review: OwnerReview }) {
  const { t, date } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const [reply, setReply] = useState(r.owner_reply);
  const [editing, setEditing] = useState(false);
  const save = useMutation({
    mutationFn: (patch: { reply?: string; status?: "visible" | "hidden" }) => commerceApi.updateReview(wsId, r.id, patch),
    onSuccess: () => {
      setEditing(false);
      void qc.invalidateQueries({ queryKey: ["reviews", wsId] });
    },
    onError: (e) => toast(apiErrorText(e, t, "commerce.rvSaveFailed")),
  });
  const hidden = r.status === "hidden";
  return (
    <article className={s.rowCard} style={{ display: "grid", gap: 8, opacity: hidden ? 0.7 : 1 }} data-review={r.id} data-status={r.status}>
      <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <Stars value={r.rating} label={t("commerce.rvStarsOf", { n: String(r.rating) })} />
        <b dir="auto">{r.name}</b>
        <span className="hint">{t("commerce.rvVerified")} · {t("commerce.rvOrderRef", { number: r.order_number })} · {date(r.created_at, { day: "numeric", month: "short", year: "numeric" })}</span>
        {hidden && <span className="hint" data-hidden-badge><b>{t("commerce.rvHiddenBadge")}</b></span>}
      </div>
      {r.title && <b dir="auto">{r.title}</b>}
      {r.text && <p dir="auto" style={{ margin: 0, whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{r.text}</p>}
      {r.product_ratings.length > 0 && (
        <ul className="hint" style={{ margin: 0, paddingInlineStart: 18 }}>
          {r.product_ratings.map((p) => <li key={p.product_id} dir="auto">{p.title}: {t("commerce.rvStarsOf", { n: String(p.rating) })}</li>)}
        </ul>
      )}
      {editing ? (
        <div style={{ display: "grid", gap: 8 }}>
          <label style={{ display: "grid", gap: 4 }}>
            <span className="hint">{t("commerce.rvYourReply")}</span>
            <textarea rows={3} value={reply} maxLength={MAX_REPLY} onChange={(e) => setReply(e.target.value)} dir="auto" placeholder={t("commerce.rvReplyPlaceholder")} />
          </label>
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn sm" disabled={save.isPending} onClick={() => save.mutate({ reply })}>{t("commerce.rvSaveReply")}</button>
            <button type="button" className="btn ghost sm" onClick={() => { setReply(r.owner_reply); setEditing(false); }}>{t("common.cancel")}</button>
          </div>
        </div>
      ) : (
        <>
          {r.owner_reply && <p dir="auto" style={{ margin: 0, paddingInlineStart: 10, borderInlineStart: "3px solid var(--line)", whiteSpace: "pre-line", overflowWrap: "anywhere" }}><span className="hint">{t("commerce.rvYourReply")}: </span>{r.owner_reply}</p>}
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="btn ghost sm" onClick={() => setEditing(true)}>{r.owner_reply ? t("commerce.rvEditReply") : t("commerce.rvReply")}</button>
            <button type="button" className="btn ghost sm" disabled={save.isPending} onClick={() => save.mutate({ status: hidden ? "visible" : "hidden" })}>{hidden ? t("commerce.rvShow") : t("commerce.rvHide")}</button>
          </div>
        </>
      )}
    </article>
  );
}
