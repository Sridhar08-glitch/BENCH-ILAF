"use client";

// The "bench.qa/yourname" bar. Pressing Get started opens the Create account tab of the black panel; the address itself is chosen later, with the card.
import { useId, useState, type FormEvent } from "react";
import { useI18n } from "@/lib/i18n/client";
import { CARD_HOST } from "@/lib/landing/designs";
import { openPanel } from "@/lib/landing/panel";
import s from "./landing.module.css";

export function ClaimBar() {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [note, setNote] = useState(false);
  const noteId = useId();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setNote(true);
    openPanel("up");
  };
  return (
    <>
      <form className={s.claim} onSubmit={submit}>
        <span>{CARD_HOST}/</span>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
          placeholder={t("home.claim.placeholder")}
          aria-label={t("home.claim.aria")}
          aria-describedby={note ? noteId : undefined}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={40}
        />
        <button className={s.pill} type="submit">{t("landing.chooseCta")}</button>
      </form>
      {note && <p className={s.claimNote} id={noteId} role="status">{t("home.claim.note")}</p>}
    </>
  );
}
