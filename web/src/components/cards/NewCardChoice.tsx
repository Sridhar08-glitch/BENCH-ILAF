"use client";

// "Who is this card for?": asked before a card is made in a personal space. "For a company" lists the companies the person is already in
// (the card is made there, under the company's rules) and only opens the new-company form when there is none or they ask for another.
import { useState } from "react";
import { Icon } from "@/components/Icon";
import { Dialog } from "@/components/ops/shared";
import { useI18n } from "@/lib/i18n/client";
import { tk } from "@/lib/i18n";
import type { CardPurpose } from "@/lib/types";

const CHOICES: { id: CardPurpose | "company"; icon: string; title: ReturnType<typeof tk>; text: ReturnType<typeof tk> }[] = [
  { id: "individual", icon: "card", title: tk("cards.ask.individual"), text: tk("cards.ask.individualText") },
  { id: "home_business", icon: "home", title: tk("cards.ask.home"), text: tk("cards.ask.homeText") },
  { id: "company", icon: "brand", title: tk("cards.ask.company"), text: tk("cards.ask.companyText") },
];

interface Props {
  /** The companies the person already belongs to. */
  companies: { id: string; name: string }[];
  onPick: (p: CardPurpose) => void;
  /** An existing company to open, or null to start a new one. */
  onCompany: (id: string | null) => void;
  onClose: () => void;
}

export function NewCardChoice({ companies, onPick, onCompany, onClose }: Props) {
  const { t } = useI18n();
  const [step, setStep] = useState<"purpose" | "company">("purpose");
  const rowStyle = { display: "flex", alignItems: "center", justifyContent: "flex-start", gap: 12, textAlign: "start" as const, padding: 14, height: "auto" };

  function chooseCompany() {
    if (companies.length === 0) onCompany(null);
    else setStep("company");
  }

  if (step === "company") {
    return (
      <Dialog title={t("cards.ask.pickCompany")} onClose={onClose}>
        <div style={{ display: "grid", gap: 10 }}>
          {companies.map((c) => (
            <button key={c.id} type="button" className="btn ghost" data-testid="new-card-open-company" onClick={() => onCompany(c.id)} style={rowStyle}>
              <Icon name="brand" />
              <span style={{ display: "grid", gap: 2 }}><b>{t("cards.ask.openCompany", { name: c.name })}</b><small>{t("cards.ask.openCompanyText")}</small></span>
            </button>
          ))}
          <div className="row" style={{ justifyContent: "space-between" }}>
            <button type="button" className="btn ghost sm" onClick={() => setStep("purpose")}>{t("cards.ask.back")}</button>
            <button type="button" className="btn ghost sm" data-testid="new-card-another-company" onClick={() => onCompany(null)}><Icon name="plus" size="s" />{t("cards.ask.anotherCompany")}</button>
          </div>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog title={t("cards.ask.title")} onClose={onClose}>
      <p className="hint">{t("cards.ask.text")}</p>
      <div style={{ display: "grid", gap: 10, marginBlockStart: 12 }}>
        {CHOICES.map((c) => (
          <button key={c.id} type="button" className="btn ghost" data-testid={`new-card-${c.id}`} onClick={() => (c.id === "company" ? chooseCompany() : onPick(c.id))} style={rowStyle}>
            <Icon name={c.icon as never} />
            <span style={{ display: "grid", gap: 2 }}><b>{t(c.title)}</b><small>{t(c.text)}</small></span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}
