"use client";

// The "Organise" part of a contact: category, industry, what they are interested in and need, and the follow-up date.
import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useToast } from "@/components/app/ui";
import { ApiError } from "@/lib/api";
import { crm } from "@/lib/crm/api";
import { dateInputValue } from "@/lib/crm/leads";
import type { LeadDetail, LeadOrganise as Organise } from "@/lib/crm/types";
import { apiErrorText, apiFieldText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import s from "./crm.module.css";

interface Props {
  lead: LeadDetail;
  ws: string;
  /** Called with the saved contact. */
  onSaved: (lead: LeadDetail) => void;
}

export function LeadOrganise({ lead: l, ws, onSaved }: Props) {
  const { t } = useI18n();
  const toast = useToast();
  const [category, setCategory] = useState(l.category ?? "");
  const [industry, setIndustry] = useState(l.industry ?? "");
  const [interest, setInterest] = useState(l.interest ?? "");
  const [requirements, setRequirements] = useState(l.requirements ?? "");
  const [followUp, setFollowUp] = useState(dateInputValue(l.follow_up_at));
  const [error, setError] = useState("");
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
      onSaved(d);
      toast(t("common.saved"));
    },
    onError: (e) => {
      setError(e instanceof ApiError ? (apiFieldText(e, "follow_up_at", t) ?? apiErrorText(e, t, "contacts.saveFailed")) : t("contacts.saveFailed"));
    },
  });

  const dirty =
    category !== (l.category ?? "") || industry !== (l.industry ?? "") || interest !== (l.interest ?? "") ||
    requirements !== (l.requirements ?? "") || followUp !== dateInputValue(l.follow_up_at);

  return (
    <form
      className="pane"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate({ category: category.trim(), industry: industry.trim(), interest: interest.trim(), requirements: requirements.trim(), follow_up_at: followUp || null });
      }}
    >
      <label>{t("contacts.category")}
        <input value={category} onChange={(e) => setCategory(e.target.value)} list={`cat-${l.id}`} maxLength={40} placeholder={t("contacts.categoryPlaceholder")} dir="auto" />
        <datalist id={`cat-${l.id}`}>{(facets.data?.categories ?? []).map((c) => <option key={c.name} value={c.name} />)}</datalist>
      </label>
      <label>{t("contacts.industry")}
        <input value={industry} onChange={(e) => setIndustry(e.target.value)} list={`ind-${l.id}`} maxLength={80} dir="auto" />
        <datalist id={`ind-${l.id}`}>{(facets.data?.industries ?? []).map((c) => <option key={c.name} value={c.name} />)}</datalist>
      </label>
      <label>{t("contacts.interest")}
        <input value={interest} onChange={(e) => setInterest(e.target.value)} maxLength={200} dir="auto" />
      </label>
      <label>{t("contacts.requirements")}
        <textarea value={requirements} onChange={(e) => setRequirements(e.target.value)} maxLength={1000} rows={3} dir="auto" />
      </label>
      <label>{t("contacts.followUp")}
        <span className={s.dateRow}>
          <input type="date" value={followUp} onChange={(e) => setFollowUp(e.target.value)} />
          {followUp && <button type="button" className={s.dateLink} onClick={() => setFollowUp("")}>{t("contacts.clearDate")}</button>}
        </span>
        <span className="hint">{t("contacts.followUpHint")}</span>
      </label>
      {error && <span className="err" role="alert">{error}</span>}
      <div><button type="submit" className="btn sm" disabled={save.isPending || !dirty}>{t("contacts.saveDetails")}</button></div>
    </form>
  );
}
