"use client";

// The card's discount codes: make one, see how often it was used, switch it off or delete it. The server checks every code again
// when an order is placed, so a code that is off, past its last day or used up simply stops working.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ErrorBox, SkeletonBlocks, useToast } from "@/components/app/ui";
import { commerceApi, commerceKeys, type DiscountCode } from "@/lib/api-commerce";
import { codeState, discountBody, emptyDiscountForm, typedCode, type DiscountField, type DiscountForm } from "@/lib/commerce/discount-form";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";

export function DiscountCodesPanel({ cardId }: { cardId: string }) {
  const { t, number } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: commerceKeys.discountCodes(cardId), queryFn: () => commerceApi.discountCodes(cardId) });
  const [form, setForm] = useState<DiscountForm>(emptyDiscountForm);
  const [bad, setBad] = useState<DiscountField | null>(null);
  const [serverError, setServerError] = useState("");
  const set = (patch: Partial<DiscountForm>) => { setForm({ ...form, ...patch }); setBad(null); setServerError(""); };
  const list = q.data ?? [];
  const put = (next: DiscountCode[]) => qc.setQueryData(commerceKeys.discountCodes(cardId), next);

  const create = useMutation({
    mutationFn: (body: Parameters<typeof commerceApi.createDiscountCode>[1]) => commerceApi.createDiscountCode(cardId, body),
    onSuccess: (made) => { put([made, ...list]); setForm(emptyDiscountForm); },
    onError: (e) => setServerError(apiErrorText(e, t, "commerce.dcSaveFailed")),
  });
  const toggle = useMutation({
    mutationFn: (c: DiscountCode) => commerceApi.updateDiscountCode(cardId, c.id, { on: !c.on }),
    onSuccess: (next) => put(list.map((x) => (x.id === next.id ? next : x))),
    onError: (e) => toast(apiErrorText(e, t, "commerce.dcSaveFailed")),
  });
  const remove = useMutation({
    mutationFn: (c: DiscountCode) => commerceApi.deleteDiscountCode(cardId, c.id).then(() => c),
    onSuccess: (c) => put(list.filter((x) => x.id !== c.id)),
    onError: (e) => toast(apiErrorText(e, t, "commerce.dcSaveFailed")),
  });

  if (q.isLoading) return <SkeletonBlocks rows={2} />;
  if (q.error) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <section className="panel card" style={{ marginBlockStart: 16 }} data-discount-codes>
      <h2 style={{ marginBlockStart: 0 }}>{t("commerce.dcTitle")}</h2>
      <p className="hint">{t("commerce.dcSub")}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const r = discountBody(form);
          if (!r.ok) return setBad(r.field);
          create.mutate(r.body);
        }}
      >
        <div className="two">
          <label>
            <span>{t("commerce.dcCode")}</span>
            <input className="ltr" value={form.code} maxLength={20} autoCapitalize="characters" aria-invalid={bad === "code"} onChange={(e) => set({ code: typedCode(e.target.value) })} />
            <span className={bad === "code" ? "err" : "hint"}>{t("commerce.dcCodeHint")}</span>
          </label>
          <label>
            <span>{t("commerce.dcKind")}</span>
            <select value={form.kind} onChange={(e) => set({ kind: e.target.value === "fixed" ? "fixed" : "percent" })}>
              <option value="percent">{t("commerce.dcPercent")}</option>
              <option value="fixed">{t("commerce.dcFixed")}</option>
            </select>
          </label>
        </div>
        <div className="two">
          <label>
            <span>{form.kind === "percent" ? t("commerce.dcValuePercent") : t("commerce.dcValueFixed")}</span>
            <input className="ltr" inputMode="decimal" value={form.value} aria-invalid={bad === "value"} onChange={(e) => set({ value: e.target.value })} />
            {bad === "value" && <span className="err" role="alert">{t(form.kind === "percent" ? "commerce.dcBadPercent" : "commerce.storeBadAmount")}</span>}
          </label>
          <label>
            <span>{t("commerce.dcMin")}</span>
            <input className="ltr" inputMode="decimal" value={form.min_order} aria-invalid={bad === "min_order"} onChange={(e) => set({ min_order: e.target.value })} />
            {bad === "min_order" && <span className="err" role="alert">{t("commerce.storeBadAmount")}</span>}
          </label>
        </div>
        <div className="two">
          <label>
            <span>{t("commerce.dcExpires")}</span>
            <input className="ltr" type="date" min={today} value={form.expires_on} aria-invalid={bad === "expires_on"} onChange={(e) => set({ expires_on: e.target.value })} />
          </label>
          <label>
            <span>{t("commerce.dcMaxUses")}</span>
            <input className="ltr" inputMode="numeric" value={form.max_uses} aria-invalid={bad === "max_uses"} onChange={(e) => set({ max_uses: e.target.value })} />
            {bad === "max_uses" && <span className="err" role="alert">{t("commerce.dcBadUses")}</span>}
          </label>
        </div>
        {serverError && <p className="err" role="alert">{serverError}</p>}
        <div className="row">
          <button type="submit" className="btn" disabled={create.isPending}>{t("commerce.dcAdd")}</button>
        </div>
      </form>

      {list.length === 0 ? (
        <p className="hint" style={{ marginBlockStart: 12 }}>{t("commerce.dcNone")}</p>
      ) : (
        <ul style={{ listStyle: "none", margin: "12px 0 0", padding: 0, display: "grid", gap: 8 }}>
          {list.map((c) => {
            const state = codeState(c, today);
            return (
              <li key={c.id} className="row" style={{ gap: 8, justifyContent: "space-between", flexWrap: "wrap" }} data-discount-row={c.code}>
                <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                  <b className="ltr">{c.code}</b>{" "}
                  <span>{c.kind === "percent" ? t("commerce.dcOffPercent", { n: number(Number(c.value)) }) : t("commerce.dcOffFixed", { amount: number(Number(c.value)) })}</span>
                  {Number(c.min_order) > 0 && <span className="hint"> · {t("commerce.dcFrom", { min: number(Number(c.min_order)) })}</span>}
                  {c.expires_on && <span className="hint"> · {t("commerce.dcUntil", { date: c.expires_on })}</span>}
                  <br />
                  <span className="hint">{c.max_uses === null ? t("commerce.dcUsed", { n: number(c.used) }) : t("commerce.dcUsedOf", { n: number(c.used), max: number(c.max_uses) })}</span>
                  {state !== "on" && <span className="hint"> · {t(state === "off" ? "commerce.dcStateOff" : state === "expired" ? "commerce.dcStateExpired" : "commerce.dcStateUsedUp")}</span>}
                </span>
                <span className="row" style={{ gap: 6 }}>
                  <button type="button" className="btn ghost" disabled={toggle.isPending} onClick={() => toggle.mutate(c)}>{c.on ? t("commerce.dcSwitchOff") : t("commerce.dcSwitchOn")}</button>
                  <button type="button" className="btn ghost" disabled={remove.isPending} onClick={() => { if (window.confirm(t("commerce.dcDeleteConfirm", { code: c.code }))) remove.mutate(c); }}>{t("commerce.dcDelete")}</button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
