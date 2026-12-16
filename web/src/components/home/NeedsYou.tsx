"use client";

// "Needs you": what is waiting for the person, with the answer one click away. For a company manager that is the waiting
// field-change requests (Approve and Decline in place, the row leaves at once and comes back if the server refuses) and the
// design requests that need attention. On a personal workspace it shows the next step of the setup instead.
import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BrandDots } from "@/components/app/BrandDots";
import { ErrorBox, SkeletonBlocks, Avatar, useToast } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { Icon } from "@/components/Icon";
import { api } from "@/lib/api";
import { designsApi } from "@/lib/designs/api";
import { useFlags } from "@/lib/flags";
import { useGuideState } from "@/lib/guide/hooks";
import { keys, useChangeRequests } from "@/lib/hooks";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { changeSummary } from "@/lib/ops/fields";
import { prefersReducedMotion } from "@/lib/useCountUp";
import { designAttention, inboxList, withoutRequest, type PendingPage } from "./inbox";
import s from "./home.module.css";

export function NeedsYou() {
  const { current, isManager, isCompany } = useWs();
  return isManager && isCompany ? <CompanyInbox wsId={current.id} /> : <PersonalNext />;
}

function CompanyInbox({ wsId }: { wsId: string }) {
  const i18n = useI18n();
  const { t } = i18n;
  const qc = useQueryClient();
  const toast = useToast();
  const flags = useFlags(wsId);
  const pending = useChangeRequests(wsId, "pending");
  const design = useQuery({ queryKey: ["design-requests-summary", wsId], queryFn: () => designsApi.summary(wsId), enabled: flags.custom_designs, refetchInterval: 60000 }).data;
  const [leaving, setLeaving] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const pendingKey = keys.changes(wsId, "pending");

  const decide = useMutation({
    mutationFn: (v: { id: string; approve: boolean }) => api.decideChange(wsId, v.id, v.approve),
    onMutate: async (v) => {
      setErr(null);
      setLeaving(v.id);
      await qc.cancelQueries({ queryKey: pendingKey });
      const before = qc.getQueryData<PendingPage>(pendingKey);
      // Let the row slide away first, then take it out of the list (and the sidebar count with it).
      if (!prefersReducedMotion()) await new Promise((r) => window.setTimeout(r, 260));
      qc.setQueryData<PendingPage>(pendingKey, (old) => (old ? withoutRequest(old, v.id) : old));
      return { before };
    },
    onSuccess: (_r, v) => toast(v.approve ? t("dash.homeApprovedToast") : t("dash.homeDeclinedToast")),
    onError: (e, _v, ctx) => {
      setErr(e);
      if (ctx?.before) qc.setQueryData(pendingKey, ctx.before);
    },
    onSettled: () => {
      setLeaving(null);
      void qc.invalidateQueries({ queryKey: ["changes", wsId] });
      void qc.invalidateQueries({ queryKey: ["audit", wsId] });
      void qc.invalidateQueries({ queryKey: ["cards", wsId] });
    },
  });

  const { shown, more } = inboxList(pending.data?.results ?? []);
  const attention = designAttention(design);
  const nothing = !pending.isLoading && !pending.error && shown.length === 0 && attention === 0;

  return (
    <section className="panel card" aria-labelledby="home-needs-title">
      <div className="head">
        <h2 id="home-needs-title"><BrandDots size="s" />{t("dash.homeNeeds")}</h2>
        <Link className="btn ghost sm" href="/app/brand?tab=rules">{t("dash.homeNeedsAll")}</Link>
      </div>
      {err !== null && <div className="notice bad" role="alert"><Icon name="alert" /><div className="grow">{apiErrorText(err, t)}</div></div>}
      {pending.isLoading ? (
        <SkeletonBlocks rows={2} />
      ) : pending.error ? (
        <ErrorBox error={pending.error} onRetry={() => void pending.refetch()} />
      ) : (
        <div className={s.inbox}>
          {shown.map((r) => (
            <div key={r.id} className={`${s.req} ${leaving === r.id ? s.leaving : ""}`}>
              <Avatar name={r.requested_by?.full_name || r.card_name} url={null} />
              <div className={s.reqText}>
                <b dir="auto">{r.card_name || t("company.cardFallback")}: {changeSummary(r, i18n)}</b>
                <span dir="auto">{r.requested_by ? t("dash.homeAsked", { name: r.requested_by.full_name || r.requested_by.email }) : t("dash.homeAskedAnon")}</span>
              </div>
              <div className={s.reqActs}>
                <button type="button" className="btn sm ghost" disabled={decide.isPending} onClick={() => decide.mutate({ id: r.id, approve: false })}>{t("dash.homeDecline")}</button>
                <button type="button" className={`btn sm ${s.ok}`} disabled={decide.isPending} onClick={() => decide.mutate({ id: r.id, approve: true })}>{t("dash.homeApprove")}</button>
              </div>
            </div>
          ))}
          {more > 0 && <div className={s.more}>{t("dash.homeMoreWaiting", { n: more })}<Link className={s.link} href="/app/brand?tab=rules">{t("dash.homeNeedsAll")}</Link></div>}
          {attention > 0 && (
            <div className={s.nextCard}>
              <Icon name="palette" />
              <div className={s.body}><b>{t("dash.homeDesignWaiting", { n: attention })}</b></div>
              <Link className="btn sm" href="/app/brand?tab=templates">{t("dash.homeDesignOpen")}</Link>
            </div>
          )}
          {nothing && (
            <div className={s.clear} role="status">
              <BrandDots size="l" hop />
              <b>{t("dash.homeClear")}</b>
              <span>{t("dash.homeClearText")}</span>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** A personal workspace has no approvals: the card shows the next step of the setup, or that it is complete. */
function PersonalNext() {
  const { t } = useI18n();
  const { loading, view } = useGuideState();
  return (
    <section className="panel card" aria-labelledby="home-next-title">
      <div className="head"><h2 id="home-next-title"><BrandDots size="s" />{t("dash.homeNextTitle")}</h2></div>
      {loading ? (
        <SkeletonBlocks rows={1} />
      ) : view.next ? (
        <div className={s.nextCard}>
          <div className={s.body}><b>{t(view.next.step.title)}</b><small>{t(view.next.step.text)}</small></div>
          <Link className="btn sm" href={view.next.href}>{t(view.next.step.action ?? "guide.open")}</Link>
        </div>
      ) : (
        <div className={s.clear} role="status">
          <BrandDots size="l" hop />
          <b>{t("dash.homeNextDone")}</b>
          <span>{t("dash.homeNextDoneText")}</span>
          <Link className="btn sm" href="/app/share">{t("common.share")}</Link>
        </div>
      )}
    </section>
  );
}
