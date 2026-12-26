"use client";

// Partnerships: proposals you received (accept or decline) and proposals you sent (withdraw), and the button to propose a new one.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Empty, ErrorBox, PageHead, SkeletonBlocks, useToast } from "@/components/app/ui";
import { NetworkGate, Photo } from "@/components/network/shared";
import { NetworkTabs } from "@/components/network/NetworkTabs";
import n from "@/components/network/network.module.css";
import { Icon } from "@/components/Icon";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { partnershipsApi } from "@/lib/partnerships/api";
import { KIND_KEY, STATUS_KEY, orderProposals, proposalActions } from "@/lib/partnerships/helpers";
import type { Proposal, ProposalBox, ProposalStatus } from "@/lib/partnerships/types";
import { ProposeDialog } from "./ProposeDialog";
import s from "@/components/events/events.module.css";

const TONE: Record<ProposalStatus, string | undefined> = { pending: "accent", accepted: "good", declined: "bad", withdrawn: undefined };

export function PartnershipsView() {
  return (
    <NetworkGate>
      <Screen />
    </NetworkGate>
  );
}

function Screen() {
  const { t } = useI18n();
  const [box, setBox] = useState<ProposalBox>("received");
  const [proposing, setProposing] = useState(false);
  const q = useQuery({ queryKey: ["partnerships", box], queryFn: () => partnershipsApi.list(box) });
  const rows = orderProposals(q.data?.results ?? []);
  return (
    <div className={`view ${s.page}`}>
      <PageHead title={t("network.ptTitle")} sub={t("network.ptSub")}>
        <button type="button" className="btn" onClick={() => setProposing(true)}><Icon name="plus" size="s" />{t("network.ptPropose")}</button>
      </PageHead>
      <NetworkTabs />
      <div className="seg" role="group" aria-label={t("network.ptTitle")} style={{ alignSelf: "flex-start" }}>
        <button type="button" aria-pressed={box === "received"} onClick={() => setBox("received")}>{t("network.ptReceived")}</button>
        <button type="button" aria-pressed={box === "sent"} onClick={() => setBox("sent")}>{t("network.ptSent")}</button>
      </div>
      {q.isLoading ? <SkeletonBlocks rows={3} /> : q.error ? <ErrorBox error={q.error} onRetry={() => void q.refetch()} /> : rows.length === 0 ? (
        <Empty title={box === "received" ? t("network.ptEmptyReceived") : t("network.ptEmptySent")} action={box === "sent" ? <button type="button" className="btn sm" onClick={() => setProposing(true)}>{t("network.ptPropose")}</button> : undefined} />
      ) : (
        <ul className={s.list}>
          {rows.map((p) => <ProposalItem key={p.id} p={p} box={box} />)}
        </ul>
      )}
      {proposing && <ProposeDialog onClose={() => setProposing(false)} />}
    </div>
  );
}

function ProposalItem({ p, box }: { p: Proposal; box: ProposalBox }) {
  const { t, date } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const run = useMutation({
    mutationFn: (what: "accept" | "decline" | "withdraw") => (what === "withdraw" ? partnershipsApi.withdraw(p.id) : partnershipsApi.respond(p.id, what)),
    onSuccess: (_r, what) => {
      toast(what === "accept" ? t("network.ptAccepted") : what === "decline" ? t("network.ptDeclined") : t("network.ptWithdrawn"));
      void qc.invalidateQueries({ queryKey: ["partnerships"] });
      void qc.invalidateQueries({ queryKey: ["partnership-notices"] });
    },
    onError: (e) => {
      toast(apiErrorText(e, t));
      void qc.invalidateQueries({ queryKey: ["partnerships"] });
    },
  });
  const sub = [p.other.title, p.other.company].filter(Boolean).join(" · ");
  const actions = proposalActions(p);
  return (
    <li className={s.item}>
      <div className={n.rq} style={{ border: 0, padding: 0 }}>
        <Photo name={p.other.name} url={p.other.photo_url} />
        <span className={n.rowtxt}>
          <b dir="auto">{p.other.name}</b>
          {sub && <span dir="auto">{sub}</span>}
        </span>
        <span className={s.chips}>
          <span className={s.chip}>{t(KIND_KEY[p.kind])}</span>
          <span className={s.chip} data-tone={TONE[p.status]}>{t(STATUS_KEY[p.status])}</span>
        </span>
      </div>
      <h2 className={s.desc} style={{ fontWeight: 700, fontSize: 16 }} dir="auto">{p.title}</h2>
      {p.message && <p className={s.desc} dir="auto">{p.message}</p>}
      <div className={s.meta}><span>{box === "received" ? t("network.ptReceivedOn", { date: date(p.created_at) }) : t("network.ptSentOn", { date: date(p.created_at) })}</span></div>
      {actions.length > 0 && (
        <div className={s.acts}>
          {actions.includes("accept") && <button type="button" className="btn sm" disabled={run.isPending} onClick={() => run.mutate("accept")}>{t("network.ptAccept")}</button>}
          {actions.includes("decline") && <button type="button" className="btn ghost sm" disabled={run.isPending} onClick={() => run.mutate("decline")}>{t("network.ptDecline")}</button>}
          {actions.includes("withdraw") && <button type="button" className="btn ghost sm" disabled={run.isPending} onClick={() => run.mutate("withdraw")}>{t("network.ptWithdraw")}</button>}
        </div>
      )}
    </li>
  );
}
