"use client";

// The first visit: while the workspace has no published card, Home is one guided block with three steps instead of the stats and
// panels. Step 1 makes (or finishes) the first card, steps 2 and 3 say what comes after publishing. The normal Home returns as soon as
// a card is published.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { BrandDots } from "@/components/app/BrandDots";
import { useToast } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { NewCardChoice } from "@/components/cards/NewCardChoice";
import { Icon } from "@/components/Icon";
import { api } from "@/lib/api";
import { NEW_COMPANY_EVENT } from "@/lib/guide/api";
import { keys } from "@/lib/hooks";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import type { Card, CardPurpose } from "@/lib/types";
import s from "./home.module.css";

export function FirstCard({ cards }: { cards: Card[] }) {
  const { t } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { user, current, workspaces, isCompany, setCurrent } = useWs();
  const draft = cards[0] ?? null;
  const [asking, setAsking] = useState(false);
  const create = useMutation({
    mutationFn: (purpose: CardPurpose) => api.createCard(current.id, { name: user.full_name, purpose }),
    onSuccess: (c) => {
      void qc.invalidateQueries({ queryKey: keys.cards(current.id) });
      router.push(`/app/cards/${c.id}`);
    },
    onError: (e) => toast(apiErrorText(e, t)),
  });
  // A personal space asks who the card is for first (the same question as on Cards); a company space makes a company card.
  const start = () => (isCompany ? create.mutate("individual") : setAsking(true));
  const companyChosen = (id: string | null) => {
    setAsking(false);
    if (id === null) window.dispatchEvent(new CustomEvent(NEW_COMPANY_EVENT));
    else setCurrent(id);
  };
  const made = !!draft;
  return (
    <section className={`panel card ${s.first}`} aria-labelledby="first-card-title">
      <div className={s.firstHead}>
        <BrandDots size="m" hop />
        <h1 id="first-card-title">{t("dash.firstTitle", { name: user.full_name.split(" ")[0] })}</h1>
        <p>{t("dash.firstSub")}</p>
      </div>
      <ol className={s.firstSteps}>
        <li className={s.firstStep} data-state={made ? "half" : "next"} data-guide="first-card-make">
          <span className={s.firstNum} aria-hidden="true">{made ? <Icon name="check" size="s" /> : "1"}</span>
          <div className={s.firstBody}>
            <span className={s.firstTag}>{made ? t("dash.firstMade") : t("dash.firstNext")}</span>
            <h2>{t("dash.firstStep1")}</h2>
            <p>{t("dash.firstStep1Text")}</p>
            <ul className={s.firstBits}>
              <li data-done={made ? "true" : undefined}><Icon name={made ? "check" : "palette"} size="s" />{t("dash.firstBitDesign")}</li>
              <li><Icon name="user" size="s" />{t("dash.firstBitDetails")}</li>
              <li><Icon name="share" size="s" />{t("dash.firstBitPublish")}</li>
            </ul>
            {made ? (
              <Link className="btn" href={`/app/cards/${draft.id}`} data-guide="first-card-finish">{t("dash.firstFinish")}<Icon name="arrow" size="s" /></Link>
            ) : (
              <button type="button" className="btn" disabled={create.isPending} onClick={start}>
                <Icon name="plus" size="s" />{create.isPending ? t("cards.creating") : t("dash.firstMake")}
              </button>
            )}
          </div>
        </li>
        <li className={s.firstStep} data-state="later">
          <span className={s.firstNum} aria-hidden="true">2</span>
          <div className={s.firstBody}>
            <span className={s.firstTag}>{t("dash.firstLater")}</span>
            <h2>{t("dash.firstStep2")}</h2>
            <p>{t("dash.firstStep2Text")}</p>
            <ul className={s.firstBits}>
              <li><Icon name="qr" size="s" />{t("dash.firstBitQr")}</li>
              <li><Icon name="link" size="s" />{t("dash.firstBitLink")}</li>
              <li><Icon name="tap" size="s" />{t("dash.firstBitNfc")}</li>
            </ul>
          </div>
        </li>
        <li className={s.firstStep} data-state="later">
          <span className={s.firstNum} aria-hidden="true">3</span>
          <div className={s.firstBody}>
            <span className={s.firstTag}>{t("dash.firstLater")}</span>
            <h2>{t("dash.firstStep3")}</h2>
            <p>{t("dash.firstStep3Text")}</p>
            <ul className={s.firstBits}>
              <li><Icon name="adduser" size="s" />{t("dash.firstBitContacts")}</li>
            </ul>
          </div>
        </li>
      </ol>
      {asking && <NewCardChoice companies={workspaces.filter((w) => w.kind === "company").map((w) => ({ id: w.id, name: w.name }))} onPick={(p) => { setAsking(false); create.mutate(p); }} onCompany={companyChosen} onClose={() => setAsking(false)} />}
    </section>
  );
}
