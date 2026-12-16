"use client";

// The Domain tab of the Brand center: where the company stands on the way to its own web address (four steps, from the claim the API
// holds), the existing domain panel (add, records, check, remove) and a note that tells the custom domain from the verified company domain.
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Icon } from "@/components/Icon";
import { useWs } from "@/components/app/WorkspaceContext";
import { LockedFeature } from "@/components/app/LockedFeature";
import { DomainPanel } from "@/components/brand/DomainPanel";
import { ApiError, api } from "@/lib/api";
import { domainPaused, domainSteps, type DomainStep, type DomainStepId, type StepState } from "@/lib/brand/center";
import { useI18n } from "@/lib/i18n/client";
import { tk, type MessageKey } from "@/lib/i18n";
import s from "./brand-center.module.css";

const STEP_TEXT: Record<DomainStepId, [MessageKey, MessageKey]> = {
  address: [tk("brand.domStepAddress"), tk("brand.domStepAddressHint")],
  records: [tk("brand.domStepRecords"), tk("brand.domStepRecordsHint")],
  verify: [tk("brand.domStepVerify"), tk("brand.domStepVerifyHint")],
  live: [tk("brand.domStepLive"), tk("brand.domStepLiveHint")],
};
const STATE_WORD: Record<StepState, MessageKey | null> = {
  done: tk("brand.domStepDone"), current: tk("brand.domStepNow"), problem: tk("brand.domStepFix"), todo: null,
};

export function DomainTab({ wsId }: { wsId: string }) {
  const { has } = useWs();
  const { t } = useI18n();
  const allowed = has("custom_domain");
  // The same query as the panel below, so one request answers both.
  const q = useQuery({
    queryKey: ["domain", wsId],
    queryFn: async () => (await api.domain(wsId)).domain,
    enabled: allowed,
    // A plan without the feature answers 403: the lock note below explains it, the steps just stay empty.
    retry: (n, e) => !(e instanceof ApiError && e.status === 403) && n < 2,
  });
  const info = allowed ? (q.data ?? null) : null;
  const steps: DomainStep[] = allowed ? domainSteps(info) : domainSteps(null).map((x) => ({ ...x, state: "todo" as const }));
  const firstTodo = steps.findIndex((x) => x.state === "todo");

  // A plan without a custom domain sees what it gives and how to ask for it, then the note about the other domain setting.
  if (!allowed) {
    return (
      <div className="pane">
        <LockedFeature feature="custom_domain" variant="screen" />
        <div className="notice" role="note">
          <Icon name="shield" />
          <div className="grow">
            <b>{t("brand.domVerifiedNoteTitle")}</b>
            {t("brand.domVerifiedNoteText")}
            <div style={{ marginBlockStart: 8 }}><Link className="btn ghost sm" href="/app/settings/company">{t("brand.domVerifiedNoteLink")}</Link></div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="pane">
      <section className="panel card" aria-labelledby="dom-steps-title">
        <div className="head"><h2 id="dom-steps-title">{t("brand.domStepsTitle")}</h2></div>
        {!allowed && <p className="hint">{t("brand.domStepsLocked")}</p>}
        <ol className={s.steps} aria-label={t("brand.domStepsLabel")}>
          {steps.map((st, i) => {
            const [title, hint] = STEP_TEXT[st.id];
            const word = STATE_WORD[st.state] ?? (allowed && i === firstTodo ? tk("brand.domStepNext") : null);
            return (
              <li key={st.id} className={`${s.step} ${s[st.state]}`} aria-current={st.state === "current" ? "step" : undefined}>
                <span className={s.stepmark} aria-hidden="true">
                  {st.state === "done" ? <Icon name="check" size="s" /> : st.state === "problem" ? <Icon name="alert" size="s" /> : i + 1}
                </span>
                <span className={s.steptext}>
                  <b>{t(title)}</b>
                  <small>{t(hint)}</small>
                  {word && <em>{t(word)}</em>}
                </span>
              </li>
            );
          })}
        </ol>
        {domainPaused(info) && <div className="notice warn" role="status"><Icon name="alert" /><div className="grow">{t("brand.domPaused")}</div></div>}
      </section>

      <section className="panel card">
        <DomainPanel wsId={wsId} allowed={allowed} />
      </section>

      <div className="notice" role="note">
        <Icon name="shield" />
        <div className="grow">
          <b>{t("brand.domVerifiedNoteTitle")}</b>
          {t("brand.domVerifiedNoteText")}
          <div style={{ marginBlockStart: 8 }}><Link className="btn ghost sm" href="/app/settings/company">{t("brand.domVerifiedNoteLink")}</Link></div>
        </div>
      </div>
    </div>
  );
}
