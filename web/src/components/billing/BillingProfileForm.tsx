"use client";

import { FloatField } from "@/components/ui/FloatField";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Icon } from "@/components/Icon";
import { ErrorBox, SkeletonBlocks, useToast } from "@/components/app/ui";
import { api } from "@/lib/api";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import type { BillingProfile } from "@/lib/types";

/** The buyer details printed on invoices (legal name, address, tax number). */
export function BillingProfileForm({ wsId, readOnly = false }: { wsId: string; readOnly?: boolean }) {
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const profile = useQuery({ queryKey: ["billing-profile", wsId], queryFn: () => api.billingProfile(wsId) });
  const [form, setForm] = useState<BillingProfile>({ legal_name: "", address: "", tax_id: "" });
  const [problem, setProblem] = useState("");
  useEffect(() => {
    if (profile.data) setForm(profile.data);
  }, [profile.data]);
  const save = useMutation({
    mutationFn: () => api.saveBillingProfile(wsId, form),
    onSuccess: (data) => {
      setProblem("");
      qc.setQueryData(["billing-profile", wsId], data);
      toast(t("billing.profileSaved"));
    },
    onError: (e) => setProblem(apiErrorText(e, t)),
  });
  const set = (key: keyof BillingProfile) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));
  return (
    <form className="panel card" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <div className="head"><h2><span className="chip"><Icon name="download" size="s" /></span>{t("billing.profileTitle")}</h2></div>
      {profile.isLoading ? <SkeletonBlocks rows={2} /> : profile.error ? <ErrorBox error={profile.error} onRetry={() => void profile.refetch()} /> : (
        <>
          <div className="hint">{t("billing.profileText")}</div>
          <FloatField label={t("billing.profileName")}>
            <input dir="auto" maxLength={200} value={form.legal_name} readOnly={readOnly} onChange={set("legal_name")} />
          </FloatField>
          <FloatField label={t("billing.profileAddress")}>
            <input dir="auto" maxLength={500} value={form.address} readOnly={readOnly} onChange={set("address")} />
          </FloatField>
          <FloatField label={t("billing.profileTaxId")}>
            <input className="ltr" maxLength={60} value={form.tax_id} readOnly={readOnly} onChange={set("tax_id")} />
          </FloatField>
          {problem && <span className="err" role="alert">{problem}</span>}
          {!readOnly && <button type="submit" className="btn" disabled={save.isPending}>{t("billing.profileSave")}</button>}
        </>
      )}
    </form>
  );
}
