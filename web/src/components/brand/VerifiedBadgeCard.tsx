"use client";

// A status card at the top of the Brand center for companies: how to get the "Verified company" badge and where the company stands
// (not started, waiting for the e-mail confirmation, verified). The proof itself is done in Settings, Company; this card only reads it.
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Icon } from "@/components/Icon";
import { badgeState, type BadgeState } from "@/lib/brand/center";
import { useI18n } from "@/lib/i18n/client";
import { tk, type MessageKey } from "@/lib/i18n";
import { companyTrustApi } from "@/lib/security-api";
import s from "./brand-center.module.css";

const TITLE: Record<BadgeState, MessageKey> = {
  none: tk("brand.vbNoneTitle"), waiting: tk("brand.vbWaitingTitle"), verified: tk("brand.vbVerifiedTitle"),
};
const TEXT: Record<BadgeState, MessageKey> = {
  none: tk("brand.vbNoneText"), waiting: tk("brand.vbWaitingText"), verified: tk("brand.vbVerifiedText"),
};
const STEPS: MessageKey[] = [tk("brand.vbStep1"), tk("brand.vbStep2"), tk("brand.vbStep3")];

export function VerifiedBadgeCard({ wsId }: { wsId: string }) {
  const { t } = useI18n();
  // The same query as the proof panel in Settings, so one request answers both. A failure (no right to read it) hides the card quietly.
  const q = useQuery({ queryKey: ["domains", wsId], queryFn: () => companyTrustApi.domains(wsId), retry: false });
  if (!q.data) return null;
  const state = badgeState(q.data.domains);
  // How far along each of the three steps is: all open, the first done, or all done.
  const done = state === "verified" ? 3 : state === "waiting" ? 1 : 0;
  const now = state === "verified" ? -1 : done;
  return (
    <section className="panel card" aria-labelledby="vb-title" data-guide="verified-badge" data-state={state}>
      <div className="head">
        <h2 id="vb-title"><span className="chip"><Icon name={state === "verified" ? "check" : "shield"} size="s" /></span>{t(TITLE[state])}</h2>
        {state === "verified" && <span className="pill ok">{t("brand.vbPill")}</span>}
      </div>
      <p className="hint">{t(TEXT[state])}</p>
      <ol className={`${s.steps} ${s.vsteps}`} aria-label={t("brand.vbStepsLabel")}>
        {STEPS.map((key, i) => {
          const st = i < done ? "done" : i === now ? "current" : "todo";
          return (
            <li key={key} className={`${s.step} ${s[st]}`} aria-current={st === "current" ? "step" : undefined}>
              <span className={s.stepmark} aria-hidden="true">{st === "done" ? <Icon name="check" size="s" /> : i + 1}</span>
              <span className={s.steptext}>
                <b>{t(key)}</b>
                {st === "done" && <em>{t("brand.domStepDone")}</em>}
                {st === "current" && <em>{t("brand.domStepNow")}</em>}
              </span>
            </li>
          );
        })}
      </ol>
      <div><Link className={state === "verified" ? "btn ghost sm" : "btn sm"} href="/app/settings/company">{t(state === "none" ? "brand.vbStart" : "brand.vbOpen")}</Link></div>
    </section>
  );
}
