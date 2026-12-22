"use client";

// The "Organise" part of a contact: who they are (tap a category), what they need, and when to follow up (tap a quick date).
// A category and a date are chips, not typing; the reminder line says exactly when the e-mail will arrive; the button says when it is saved.
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useToast } from "@/components/app/ui";
import { ChipPick, FloatField } from "@/components/ui/FloatField";
import { ApiError } from "@/lib/api";
import { crm } from "@/lib/crm/api";
import { dateInputValue } from "@/lib/crm/leads";
import { isPastOrToday, quickDate, quickKeyOf, type QuickWhen } from "@/lib/crm/quickDates";
import type { LeadDetail, LeadOrganise as Organise } from "@/lib/crm/types";
import { apiErrorText, apiFieldText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { tk, type MessageKey } from "@/lib/i18n";
import s from "./crm.module.css";

interface Props {
  lead: LeadDetail;
  ws: string;
  /** Called with the saved contact. */
  onSaved: (lead: LeadDetail) => void;
}

const DEFAULT_CATEGORIES: MessageKey[] = [tk("contacts.catPotential"), tk("contacts.catPartner"), tk("contacts.catSupplier"), tk("contacts.catFriend")];
const WHEN: { key: QuickWhen; label: MessageKey }[] = [
  { key: "tomorrow", label: tk("contacts.whenTomorrow") },
  { key: "week", label: tk("contacts.whenWeek") },
  { key: "two_weeks", label: tk("contacts.whenTwoWeeks") },
];

export function LeadOrganise({ lead: l, ws, onSaved }: Props) {
  const { t, date } = useI18n();
  const toast = useToast();
  const [category, setCategory] = useState(l.category ?? "");
  const [industry, setIndustry] = useState(l.industry ?? "");
  const [interest, setInterest] = useState(l.interest ?? "");
  const [requirements, setRequirements] = useState(l.requirements ?? "");
  const [followUp, setFollowUp] = useState(dateInputValue(l.follow_up_at));
  const [own, setOwn] = useState(false);
  const [error, setError] = useState("");
  const [justSaved, setJustSaved] = useState(false);
  const facets = useQuery({ queryKey: ["lead-facets", ws], queryFn: () => crm.leadFacets(ws), staleTime: 60_000 });

  // A change made somewhere else (the reminder cleared, a colleague's edit) replaces what is typed.
  useEffect(() => {
    setCategory(l.category ?? "");
    setIndustry(l.industry ?? "");
    setInterest(l.interest ?? "");
    setRequirements(l.requirements ?? "");
    setFollowUp(dateInputValue(l.follow_up_at));
  }, [l.category, l.industry, l.interest, l.requirements, l.follow_up_at]);

  const save = useMutation({
    mutationFn: (body: Organise) => crm.patchLead(l.id, body),
    onSuccess: (d) => {
      setError("");
      setJustSaved(true);
      onSaved(d);
      toast(t("common.saved"));
    },
    onError: (e) => {
      setError(e instanceof ApiError ? (apiFieldText(e, "follow_up_at", t) ?? apiErrorText(e, t, "contacts.saveFailed")) : t("contacts.saveFailed"));
    },
  });

  // The chips: the usual categories, then the ones already used on other contacts, then the current one if it is neither.
  const options = useMemo(() => {
    const names = [...DEFAULT_CATEGORIES.map((k) => t(k)), ...(facets.data?.categories ?? []).map((c) => c.name)];
    if (category) names.push(category);
    return [...new Set(names)].slice(0, 8).map((name) => ({ key: name, label: name }));
  }, [facets.data, category, t]);

  const dirty =
    category !== (l.category ?? "") || industry !== (l.industry ?? "") || interest !== (l.interest ?? "") ||
    requirements !== (l.requirements ?? "") || followUp !== dateInputValue(l.follow_up_at);
  useEffect(() => { if (dirty) setJustSaved(false); }, [dirty]);

  const quick = quickKeyOf(followUp);
  const nice = (d: string) => date(`${d}T09:00:00Z`, { weekday: "short", day: "numeric", month: "short" });
  let remind = t("contacts.remindNone");
  if (followUp) remind = isPastOrToday(followUp) ? t("contacts.remindNow") : t("contacts.remindOn", { date: nice(followUp) });

  return (
    <form
      className="pane"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate({ category: category.trim(), industry: industry.trim(), interest: interest.trim(), requirements: requirements.trim(), follow_up_at: followUp || null });
      }}
    >
      <div className={s.askBlock}>
        <b>{t("contacts.whoIsThis")}</b>
        <ChipPick label={t("contacts.category")} value={category} options={options} onPick={(k) => { setCategory(k); setOwn(false); }} />
        {own ? (
          <FloatField label={t("contacts.catOwnLabel")}>
            <input value={category} onChange={(e) => setCategory(e.target.value)} maxLength={40} dir="auto" data-autofocus />
          </FloatField>
        ) : (
          <button type="button" className={s.dateLink} onClick={() => setOwn(true)}>{t("contacts.catOwn")}</button>
        )}
      </div>

      <FloatField label={t("contacts.industry")}>
        <input value={industry} onChange={(e) => setIndustry(e.target.value)} list={`ind-${l.id}`} maxLength={80} dir="auto" />
        <datalist id={`ind-${l.id}`}>{(facets.data?.industries ?? []).map((c) => <option key={c.name} value={c.name} />)}</datalist>
      </FloatField>

      <div className={s.askBlock}>
        <b>{t("contacts.needTitle")}</b>
        <FloatField label={t("contacts.interest")}>
          <input value={interest} onChange={(e) => setInterest(e.target.value)} maxLength={200} dir="auto" />
        </FloatField>
        <FloatField label={t("contacts.requirements")}>
          <textarea value={requirements} onChange={(e) => setRequirements(e.target.value)} maxLength={1000} rows={3} dir="auto" />
        </FloatField>
      </div>

      <div className={s.askBlock}>
        <b>{t("contacts.remindTitle")}</b>
        <ChipPick label={t("contacts.followUp")} value={quick} options={WHEN.map((w) => ({ key: w.key, label: t(w.label) }))} onPick={(k) => setFollowUp(k ? quickDate(k) : "")} />
        <FloatField label={t("contacts.whenPick")}>
          <input type="date" value={followUp} onChange={(e) => setFollowUp(e.target.value)} />
        </FloatField>
        <div className={s.remind} data-on={followUp ? "1" : undefined} role="status">{remind}</div>
      </div>

      {error && <span className="err" role="alert">{error}</span>}
      <div className={s.saveRow}>
        <button type="submit" className="btn sm" disabled={save.isPending || !dirty}>{save.isPending ? t("contacts.working") : justSaved && !dirty ? `✓ ${t("contacts.savedState")}` : t("contacts.saveDetails")}</button>
        {followUp && <button type="button" className={s.dateLink} onClick={() => setFollowUp("")}>{t("contacts.clearDate")}</button>}
      </div>
    </form>
  );
}
