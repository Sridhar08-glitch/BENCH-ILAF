"use client";

import { useQuery } from "@tanstack/react-query";
import { AccountHero, Fact } from "@/components/account/AccountHero";
import { Empty, ErrorBox, SkeletonBlocks, useToast } from "@/components/app/ui";
import { referralApi } from "@/lib/account-api";
import { useI18n } from "@/lib/i18n/client";
import { tk, type MessageKey } from "@/lib/i18n";
import { shareText, whatsappShareUrl } from "@/lib/referral";

const STATUS: Record<string, MessageKey> = {
  signed_up: tk("referral.status.signed_up"),
  subscribed: tk("referral.status.subscribed"),
  rewarded: tk("referral.status.rewarded"),
  waiting: tk("referral.status.waiting"),
};

export default function ReferralsPage() {
  const { t, date } = useI18n();
  const toast = useToast();
  const q = useQuery({ queryKey: ["referrals"], queryFn: referralApi.get });

  async function copy(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      toast(t("referral.copied"));
    } catch {
      toast(t("referral.copyFailed"));
    }
  }

  const data = q.data;
  return (
    <div className="view">
      <AccountHero
        title={t("referral.title")}
        sub={t("referral.sub")}
        facts={data && data.counts.waiting > 0 ? <Fact tone="warn">{t("referral.waiting", { count: data.counts.waiting })}</Fact> : undefined}
      />
      {q.isLoading && <SkeletonBlocks rows={3} />}
      {q.isError && <ErrorBox error={q.error} onRetry={() => void q.refetch()} />}
      {data && (
        <>
          <div className="panel card">
            <div className="head"><h2>{t("referral.linkLabel")}</h2></div>
            <div className="pane">
              <input readOnly dir="ltr" value={data.link} aria-label={t("referral.linkLabel")} onFocus={(e) => e.currentTarget.select()} />
              <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                <button type="button" className="btn" onClick={() => void copy(data.link)}>{t("referral.copy")}</button>
                <a className="btn ghost" target="_blank" rel="noopener noreferrer" href={whatsappShareUrl(shareText(t("referral.shareText"), data.link))}>{t("referral.whatsapp")}</a>
              </div>
            </div>
          </div>
          <div className="g3" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,160px),1fr))" }}>
            {([[tk("referral.signedUp"), data.counts.signed_up], [tk("referral.subscribed"), data.counts.subscribed], [tk("referral.rewarded"), data.counts.rewarded], [tk("referral.monthsEarned"), data.counts.months_earned]] as const).map(([k, n]) => (
              <div key={k} className="panel card"><div className="pane"><strong style={{ fontSize: 28 }}>{n}</strong><div className="muted">{t(k)}</div></div></div>
            ))}
          </div>
          <div className="panel card">
            <div className="head"><h2>{t("referral.rulesTitle")}</h2></div>
            <div className="pane"><p>{t("referral.rules")}</p></div>
          </div>
          <div className="panel card">
            <div className="head"><h2>{t("referral.peopleTitle")}</h2></div>
            <div className="pane">
              {data.people.length === 0 ? (
                <Empty title={t("referral.none")} />
              ) : (
                <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                  {data.people.map((p, i) => (
                    <li key={i} className="row" style={{ justifyContent: "space-between", padding: "8px 0", flexWrap: "wrap", gap: 6, overflowWrap: "anywhere" }}>
                      <span dir="auto">{p.first_name} <span className="muted">{date(p.joined_at, { day: "numeric", month: "short", year: "numeric" })}</span></span>
                      <span>{t(STATUS[p.status])}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
